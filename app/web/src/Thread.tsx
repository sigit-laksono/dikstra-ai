import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChatMessage,
  ChatMessageBubble,
  ChatMessageList,
  ChatSystemMessage,
  ChatToolCalls,
} from "@astryxdesign/core/Chat";
import type { ChatToolCallItem, UseChatStreamScrollReturn } from "@astryxdesign/core/Chat";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { Lightbox } from "@astryxdesign/core/Lightbox";
import { Markdown } from "@astryxdesign/core/Markdown";
import { HStack, Stack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Thumbnail } from "@astryxdesign/core/Thumbnail";
import { Token } from "@astryxdesign/core/Token";
import { useContainerReveal } from "@astryxdesign/core/hooks";
import {
  cancelInbox,
  clearRevert as clearRevertApi,
  commitRevert as commitRevertApi,
  fetchInbox,
  fetchMessages,
  fetchPermissions,
  fetchSessionActive,
  replyPermission,
  stageRevert as stageRevertApi,
} from "./api.ts";
import type {
  DiffFile,
  InboxItem,
  MessageFile,
  PermissionRequest,
  SessionMessage,
  StagedRevert,
} from "./api.ts";

// State thread dinormalisasi per pesan dan per blok (teks/reasoning/tool),
// diindeks ID dari event SDK — delta SSE hanya menyentuh blok terkait dan
// render di-throttle per frame (requestAnimationFrame), seperti UI lama.

export type AttachMeta = {
  name: string;
  mime?: string;
  uri?: string;
  mentionText?: string;
};

export type ThreadEntry =
  | {
      kind: "user";
      key: string;
      id: string | null;
      text: string;
      attachments: AttachMeta[];
      createdAt: number | null;
      optimistic: boolean;
      sessionIDAtSend: string | null;
    }
  | {
      kind: "text";
      key: string;
      messageID: string;
      ordinal: number;
      text: string;
      streaming: boolean;
    }
  | {
      kind: "reasoning";
      key: string;
      messageID: string;
      ordinal: number;
      text: string;
      streaming: boolean;
      startedAt: number | null;
      endedAt: number | null;
    }
  | {
      kind: "tool";
      key: string;
      messageID: string | null;
      callID: string;
      name: string;
      status: "pending" | "running" | "complete" | "error";
      rawInput: string;
      input: unknown;
      output: string;
      errorText: string;
      metadata: unknown;
      startedAt: number | null;
      endedAt: number | null;
      additions?: number;
      deletions?: number;
    }
  | { kind: "error"; key: string; message: string }
  | {
      kind: "permission";
      key: string;
      requestID: string;
      action: string;
      resources: string[];
      message: string | null;
      decision: string | null;
      submittingDecision: string | null;
      error: string | null;
    };

type SdkEvent = {
  type?: string;
  created?: number;
  data?: Record<string, unknown>;
};

const DETAIL_LIMIT = 30000;

function fmtDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return "";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1).replace(/\.0$/, "")} dtk`;
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)} mnt ${total % 60} dtk`;
}

function prettyValue(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
}

function contentToText(content: unknown): string {
  if (content === null || content === undefined) return "";
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return prettyValue(content);
  return content
    .map((c) => {
      if (typeof c === "string") return c;
      if (!c || typeof c !== "object") return String(c ?? "");
      const o = c as Record<string, unknown>;
      if (o.type === "text") return typeof o.text === "string" ? o.text : "";
      if (o.type === "file") {
        const name = typeof o.name === "string" ? o.name : "file";
        const mime = typeof o.mime === "string" ? ` (${o.mime})` : "";
        return `[file: ${name}${mime}]`;
      }
      return prettyValue(c);
    })
    .filter(Boolean)
    .join("\n");
}

function errorToText(error: unknown): string {
  if (!error) return "";
  if (typeof error === "string") return error;
  if (typeof error === "object") {
    const e = error as Record<string, unknown>;
    const lines: string[] = [];
    if (typeof e.message === "string") lines.push(e.message);
    if (e.status !== undefined) lines.push(`status: ${String(e.status)}`);
    const body = (e.response as Record<string, unknown> | undefined)?.body;
    if (body) lines.push("", String(body));
    return lines.length ? lines.join("\n") : prettyValue(error);
  }
  return String(error);
}

function truncate140(s: string): string {
  return s.length > 140 ? `${s.slice(0, 140)}…` : s;
}

/** Ringkasan satu baris target tool call, sama seperti summarizeInput lama. */
function summarizeInput(input: unknown): string {
  if (!input) return "";
  if (typeof input === "string") return truncate140(input);
  if (typeof input !== "object") return "";
  const o = input as Record<string, unknown>;
  for (const key of ["command", "filePath", "path", "pattern", "query", "url", "description"]) {
    const v = o[key];
    if (typeof v === "string" && v) return truncate140(v);
  }
  const first = Object.values(o).find((v) => typeof v === "string" && v) as string | undefined;
  return first ? truncate140(first) : "";
}

function truncateText(text: string): string {
  return text.length > DETAIL_LIMIT ? `${text.slice(0, DETAIL_LIMIT)}\n… (dipotong)` : text;
}

/** Lampiran dari pesan user di history: msg.files[] + msg.agents[]. */
function userMsgAttachMeta(
  files: MessageFile[] | undefined,
  agents: SessionMessage["agents"],
): AttachMeta[] {
  const metas: AttachMeta[] = [];
  for (const f of files ?? []) {
    const fromUri = f.source?.uri || f.uri || "";
    const name = f.name || fromUri.split(/[\\/]/).filter(Boolean).pop() || "file";
    metas.push({
      name,
      mime: f.mime || "",
      uri: f.data && f.mime ? `data:${f.mime};base64,${f.data}` : undefined,
      mentionText: f.mention?.text,
    });
  }
  for (const a of agents ?? []) {
    metas.push({ name: a.name ?? "agent", mentionText: a.mention?.text || `@${a.name ?? "agent"}` });
  }
  return metas;
}

function permissionEntry(p: PermissionRequest): ThreadEntry {
  return {
    kind: "permission",
    key: `perm:${p.id}`,
    requestID: p.id,
    action: typeof p.action === "string" ? p.action : "",
    resources: Array.isArray(p.resources) ? p.resources : [],
    message: typeof p.message === "string" ? p.message : null,
    decision: null,
    submittingDecision: null,
    error: null,
  };
}

/** Item antrean yang tampil sebagai chip "Antre" di atas composer. */
export type QueuedItem = { id: string; text: string; files: AttachMeta[] };

function inboxFilesToMeta(files: InboxItem["payload"] extends { files?: infer F } ? F : never): AttachMeta[] {
  if (!Array.isArray(files)) return [];
  const metas: AttachMeta[] = [];
  for (const f of files as Array<Record<string, unknown>>) {
    const name = typeof f.name === "string" && f.name ? f.name : "file";
    const mime = typeof f.mime === "string" ? f.mime : "";
    const dataUri =
      typeof f.data === "string" && mime ? `data:${mime};base64,${f.data}` : undefined;
    const uri =
      dataUri ??
      (typeof f.uri === "string" && f.uri.startsWith("data:") ? f.uri : undefined);
    const mention = f.mention as { text?: unknown } | undefined;
    metas.push({
      name,
      mime,
      uri,
      mentionText: typeof mention?.text === "string" ? mention.text : undefined,
    });
  }
  return metas;
}

/** Normalisasi daftar GET /api/inbox seperti applyInboxList lama (hanya item user). */
function normalizeInboxItems(list: InboxItem[]): QueuedItem[] {
  return (Array.isArray(list) ? list : [])
    .filter((x) => x && typeof x.id === "string" && x.id && (!x.type || x.type === "user"))
    .map((x) => ({
      id: x.id,
      text: x.payload?.text ?? "",
      files: inboxFilesToMeta(x.payload?.files),
    }));
}

/** Normalisasi objek revert dari ringkasan sesi / respons stage / event SSE. */
function normalizeStagedRevert(raw: unknown): StagedRevert | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.messageID !== "string" || !r.messageID) return null;
  return {
    messageID: r.messageID,
    snapshot: typeof r.snapshot === "string" ? r.snapshot : undefined,
    files: Array.isArray(r.files) ? (r.files as DiffFile[]) : [],
  };
}

/** Render ulang riwayat dari GET /api/messages + kartu permission pending (jalur yang sama dengan streaming live). */
export function entriesFromHistory(
  messages: SessionMessage[],
  permissions: PermissionRequest[],
  stagedMessageID: string | null,
): ThreadEntry[] {
  const entries: ThreadEntry[] = [];
  for (const msg of messages) {
    // Selama revert masih staged, tampilan kepotong di pesan target — server
    // baru memotong permanen saat commit (perilaku lama).
    if (stagedMessageID && msg.id === stagedMessageID) break;
    if (msg.type === "user") {
      entries.push({
        kind: "user",
        key: `msg:${msg.id}`,
        id: msg.id,
        text: msg.text ?? "",
        attachments: userMsgAttachMeta(msg.files, msg.agents),
        createdAt: typeof msg.time?.created === "number" ? msg.time.created : null,
        optimistic: false,
        sessionIDAtSend: null,
      });
    } else if (msg.type === "assistant") {
      let ordinal = 0;
      let reasoningOrdinal = 0;
      for (const part of msg.content ?? []) {
        if (part.type === "text") {
          entries.push({
            kind: "text",
            key: `${msg.id}:${ordinal}`,
            messageID: msg.id,
            ordinal,
            text: part.text ?? "",
            streaming: false,
          });
          ordinal++;
        } else if (part.type === "reasoning") {
          if (part.text && part.text.trim()) {
            entries.push({
              kind: "reasoning",
              key: `R:${msg.id}:${reasoningOrdinal}`,
              messageID: msg.id,
              ordinal: reasoningOrdinal,
              text: part.text,
              streaming: false,
              startedAt: part.time?.created ?? null,
              endedAt: part.time?.completed ?? null,
            });
          }
          reasoningOrdinal++;
        } else if (part.type === "tool" && part.id) {
          const st = part.state ?? {};
          const entry: ThreadEntry = {
            kind: "tool",
            key: `tool:${part.id}`,
            messageID: msg.id,
            callID: part.id,
            name: part.name ?? "",
            status:
              st.status === "completed"
                ? "complete"
                : st.status === "error"
                  ? "error"
                  : "running",
            rawInput: typeof st.input === "string" ? st.input : "",
            input: typeof st.input === "string" ? null : (st.input ?? null),
            output: st.content !== undefined ? contentToText(st.content) : "",
            errorText: st.error !== undefined ? errorToText(st.error) : "",
            metadata:
              st.metadata !== undefined
                ? st.metadata
                : st.data !== undefined && st.data !== null
                  ? st.data
                  : null,
            startedAt: part.time?.ran ?? part.time?.created ?? null,
            endedAt: part.time?.completed ?? null,
            additions: typeof st.additions === "number" ? st.additions : undefined,
            deletions: typeof st.deletions === "number" ? st.deletions : undefined,
          };
          entries.push(entry);
        }
      }
      // Error run yang tersimpan di riwayat ikut tampil di posisi yang sama
      // dengan entry live-nya (milestone 11 task 1): key stabil error:<msg.id>
      // supaya replay live setelah reload tidak menggandakannya.
      if (msg.error) {
        entries.push({
          kind: "error",
          key: `error:${msg.id}`,
          message: errorToText(msg.error) || "Run gagal.",
        });
      }
    }
    // Tipe lain (idle, agent-switched, model-switched, …) tidak dirender sebagai pesan.
  }
  for (const p of permissions) entries.push(permissionEntry(p));
  return entries;
}

export type ThreadBannerStatus = "success" | "warning" | "error";

type ThreadCallbacks = {
  onBusyChange?: (busy: boolean) => void;
  onSessionListEvent?: (type: string, sessionID: string | null, statusType?: string) => void;
  /** SSE tersambung lagi sesudah putus: App memulihkan indikator per sesi (milestone 13). */
  onReconnect?: () => void;
  /** Revert staged berubah (stage/commit/clear, lokal maupun event): muat ulang daftar sesi + diff. */
  onRevertChanged?: () => void;
  /** Pesan banner (App) untuk hasil aksi revert/inbox yang gagal atau selesai. */
  onBanner?: (message: string, status: ThreadBannerStatus) => void;
  /** Prompt pesan target revert dikembalikan ke composer (App meneruskannya ke sana). */
  onStagePrompt?: (promptText: string) => void;
  /** Revert dibatalkan; prompt staged yang masih sama di composer ikut dikosongkan. */
  onRevertClearedPrompt?: (promptText: string) => void;
};

export function useThread(sessionID: string | null, callbacks: ThreadCallbacks) {
  const [entries, setRenderEntries] = useState<ThreadEntry[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [isConnected, setIsConnected] = useState(true);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  // Status retry provider sesaat (milestone 11 task 2): bukan entry permanen,
  // hanya baris status di dekat daftar pesan selama provider menunggu percobaan ulang.
  const [retryStatus, setRetryStatus] = useState<{ attempt: number; message: string } | null>(null);
  const [inboxItems, setInboxItems] = useState<QueuedItem[]>([]);
  const [stagedRevert, setStagedRevert] = useState<StagedRevert | null>(null);

  const entriesRef = useRef<ThreadEntry[]>([]);
  const indexRef = useRef<Map<string, number>>(new Map());
  const sessionRef = useRef<string | null>(sessionID);
  const busyRef = useRef(false);
  const loadingRef = useRef(false);
  const dirtyRef = useRef(false);
  const pendingEventsRef = useRef<SdkEvent[]>([]);
  const wasDisconnectedRef = useRef(false);
  const loadSeqRef = useRef(0);
  const flushFrameRef = useRef<number | null>(null);
  const errorSeqRef = useRef(0);
  // ID pesan assistant pada run yang sedang berjalan, dari event teks/reasoning
  // (milestone 11 task 1). Payload session.execution.failed runtime hanya
  // {sessionID, error} — tanpa messageID — jadi key stabil entry error live
  // diturunkan dari sini agar cocok dengan key error:<msg.id> dari riwayat.
  const currentAssistantRef = useRef<string | null>(null);
  const optimisticSeqRef = useRef(0);
  const callbacksRef = useRef(callbacks);
  // Ref "terbaru" diperbarui lewat effect, bukan saat render (pola yang
  // sama untuk ref callback lain di hook ini).
  useEffect(() => {
    callbacksRef.current = callbacks;
  });
  const inboxRef = useRef<QueuedItem[]>([]);
  const stagedRef = useRef<StagedRevert | null>(null);
  // Teks prompt pesan target revert (diisi hanya saat stage dari UI ini), untuk
  // mengembalikan prompt ke composer & mengosongkannya lagi saat clear — seperti stagedPromptText lama.
  const stagedPromptTextRef = useRef("");

  const rebuildIndex = useCallback(() => {
    const map = new Map<string, number>();
    entriesRef.current.forEach((e, i) => map.set(e.key, i));
    indexRef.current = map;
  }, []);

  const scheduleFlush = useCallback(() => {
    if (flushFrameRef.current !== null) return;
    flushFrameRef.current = requestAnimationFrame(() => {
      flushFrameRef.current = null;
      setRenderEntries([...entriesRef.current]);
    });
  }, []);

  const setStaged = useCallback((revert: StagedRevert | null) => {
    stagedRef.current = revert;
    setStagedRevert(revert);
  }, []);

  const applyInbox = useCallback((next: QueuedItem[]) => {
    inboxRef.current = next;
    setInboxItems(next);
  }, []);

  const upsertInboxItem = useCallback(
    (item: QueuedItem) => {
      if (!item.id) return;
      const idx = inboxRef.current.findIndex((x) => x.id === item.id);
      const next = [...inboxRef.current];
      if (idx >= 0) {
        const cur = next[idx];
        next[idx] = {
          id: item.id,
          text: item.text || cur.text,
          files: item.files.length ? item.files : cur.files,
        };
      } else {
        next.push(item);
      }
      applyInbox(next);
    },
    [applyInbox],
  );

  const removeInboxItem = useCallback(
    (id: string) => {
      if (!inboxRef.current.some((x) => x.id === id)) return;
      applyInbox(inboxRef.current.filter((x) => x.id !== id));
    },
    [applyInbox],
  );

  const refreshInbox = useCallback(async () => {
    const sid = sessionRef.current;
    if (!sid) {
      applyInbox([]);
      return;
    }
    try {
      const list = await fetchInbox(sid);
      if (sid === sessionRef.current) applyInbox(normalizeInboxItems(list));
    } catch {
      // Pertahankan daftar terakhir; event berikutnya menyinkronkan ulang.
    }
  }, [applyInbox]);
  const refreshInboxRef = useRef(refreshInbox);
  useEffect(() => {
    refreshInboxRef.current = refreshInbox;
  });

  const setBusy = useCallback((value: boolean) => {
    const wasBusy = busyRef.current;
    if (wasBusy === value) return;
    busyRef.current = value;
    setIsBusy(value);
    callbacksRef.current.onBusyChange?.(value);
    // Run selesai (sukses/gagal/interupsi): daftar antrean mengikuti server,
    // seperti refreshInbox() pada setBusy(false) lama.
    if (wasBusy && !value) void refreshInboxRef.current();
  }, []);

  /**
   * Pulihkan status busy dari server (milestone 9 task 2). Dipanggil di
   * akhir reloadHistory — yang mencakup pemicu ganti sesi dan reconnect SSE.
   * Hasil basi (seq sudah tertimpa muat yang lebih baru, atau sesi sudah
   * berganti) dibuang agar tidak menimpa state sesi yang sedang tampil.
   */
  const refreshBusyState = useCallback(
    async (sid: string, seq: number) => {
      try {
        const active = await fetchSessionActive(sid);
        if (seq !== loadSeqRef.current || sid !== sessionRef.current) return;
        setBusy(active);
      } catch {
        // Pemeriksaan server gagal: pertahankan state dari stream; transisi
        // berikutnya (event/reload/reconnect) akan memeriksa ulang.
      }
    },
    [setBusy],
  );

  const upsert = useCallback(
    (entry: ThreadEntry) => {
      const idx = indexRef.current.get(entry.key);
      if (idx === undefined) {
        indexRef.current.set(entry.key, entriesRef.current.length);
        entriesRef.current = [...entriesRef.current, entry];
      } else {
        const next = [...entriesRef.current];
        next[idx] = entry;
        entriesRef.current = next;
      }
      scheduleFlush();
    },
    [scheduleFlush],
  );

  const patch = useCallback(
    <K extends ThreadEntry["kind"]>(
      key: string,
      fn: (entry: Extract<ThreadEntry, { kind: K }>) => Extract<ThreadEntry, { kind: K }> | null,
    ) => {
      const idx = indexRef.current.get(key);
      if (idx === undefined) return;
      const current = entriesRef.current[idx] as Extract<ThreadEntry, { kind: K }>;
      const nextEntry = fn(current);
      const next = [...entriesRef.current];
      if (nextEntry === null) {
        next.splice(idx, 1);
        entriesRef.current = next;
        rebuildIndex();
      } else {
        next[idx] = nextEntry;
        entriesRef.current = next;
      }
      scheduleFlush();
    },
    [rebuildIndex, scheduleFlush],
  );

  const replaceEntries = useCallback(
    (next: ThreadEntry[]) => {
      // Bubble optimistic yang belum terkonfirmasi (atau belum ada di history baru)
      // dipertahankan di akhir supaya tidak hilang saat history di-reload.
      const historyIds = new Set<string>();
      const historyKeys = new Set<string>();
      for (const e of next) {
        historyKeys.add(e.key);
        if (e.kind === "user" && e.id) historyIds.add(e.id);
      }
      const carried = entriesRef.current.filter(
        (e) =>
          e.kind === "user" &&
          e.optimistic &&
          !historyKeys.has(e.key) &&
          !(e.id && historyIds.has(e.id)) &&
          (!e.sessionIDAtSend || e.sessionIDAtSend === sessionRef.current),
      );
      entriesRef.current = [...next, ...carried];
      rebuildIndex();
      scheduleFlush();
    },
    [rebuildIndex, scheduleFlush],
  );

  const applyEntryEventRef = useRef<(ev: SdkEvent) => void>(() => {});

  // Single-flight untuk reloadHistory (milestone 9 task 3): satu muat
  // berjalan pada satu waktu; permintaan lain selama itu hanya menandai
  // sesi yang perlu dimuat sekali lagi sesudahnya (trailing) alih-alih
  // menembak fetch paralel yang saling menimpah.
  const reloadInFlightRef = useRef<{ sid: string } | null>(null);
  const reloadTrailingSidRef = useRef<string | null>(null);

  const reloadHistory = useCallback(
    async (sid: string) => {
      if (reloadInFlightRef.current) {
        reloadTrailingSidRef.current = sid;
        return;
      }
      reloadInFlightRef.current = { sid };
      let currentSid = sid;
      let lastSeq = loadSeqRef.current;
      loadingRef.current = true;
      setIsLoadingHistory(true);
      try {
        for (;;) {
          reloadTrailingSidRef.current = null;
          const seq = ++loadSeqRef.current;
          lastSeq = seq;
          const applySnapshot = (
            results: [
              PromiseSettledResult<SessionMessage[]>,
              PromiseSettledResult<PermissionRequest[]>,
              PromiseSettledResult<InboxItem[]>,
            ],
          ) => {
            const [messagesRes, permsRes, inboxRes] = results;
            const messages =
              messagesRes.status === "fulfilled" && Array.isArray(messagesRes.value)
                ? messagesRes.value
                : [];
            const permissions =
              permsRes.status === "fulfilled" && Array.isArray(permsRes.value)
                ? permsRes.value
                : [];
            if (inboxRes.status === "fulfilled" && Array.isArray(inboxRes.value)) {
              applyInbox(normalizeInboxItems(inboxRes.value));
            }
            replaceEntries(
              entriesFromHistory(messages, permissions, stagedRef.current?.messageID ?? null),
            );
          };
          let stale = false;
          for (let attempt = 0; attempt < 4; attempt++) {
            dirtyRef.current = false;
            const results = await Promise.allSettled([
              fetchMessages(currentSid),
              fetchPermissions(currentSid),
              fetchInbox(currentSid),
            ]);
            if (seq !== loadSeqRef.current || currentSid !== sessionRef.current) {
              stale = true;
              break;
            }
            // Event blok tiba selama fetch: coba lagi supaya snapshot server
            // yang final menang. Percobaan habis dalam keadaan kotor pun
            // snapshot terakhir tetap diterapkan (bukan dibuang) — event
            // yang ditahan diputar ulang sesudahnya dan guard per blok
            // mencegah dobel. Tanpa ini, run panjang yang aktif tidak akan
            // pernah menampilkan riwayat.
            if (!dirtyRef.current || attempt === 3) {
              applySnapshot(results);
              break;
            }
          }
          if (!stale) {
            // Putar ulang event yang ditahan selama loading (guard per blok mencegah dobel).
            const pending = pendingEventsRef.current;
            pendingEventsRef.current = [];
            for (const ev of pending) applyEntryEventRef.current(ev);
            // Busy dipulihkan dari server setelah riwayat diterapkan (termasuk
            // untuk reload yang dipicu reconnect SSE).
            void refreshBusyState(currentSid, seq);
          }
          // Keputusan trailing sinkron tanpa await di antaranya, jadi tidak
          // ada permintaan reload yang bisa hilang di celah ini.
          const trailing = reloadTrailingSidRef.current;
          if (trailing && trailing === sessionRef.current) {
            currentSid = trailing;
            continue;
          }
          break;
        }
      } finally {
        reloadInFlightRef.current = null;
        if (lastSeq === loadSeqRef.current) {
          loadingRef.current = false;
          setIsLoadingHistory(false);
        }
      }
    },
    // applyEntryEvent didefinisikan di bawah via ref pola yang sama seperti callbacks.
    [applyInbox, refreshBusyState, replaceEntries],
  );
  const reloadHistoryRef = useRef(reloadHistory);
  useEffect(() => {
    reloadHistoryRef.current = reloadHistory;
  });

  /* ---------- penerapan satu event SDK ke state per blok ---------- */

  const applyEntryEvent = useCallback(
    (ev: SdkEvent) => {
      const type = ev.type ?? "";
      const data = ev.data ?? {};
      const sid = typeof data.sessionID === "string" ? data.sessionID : sessionRef.current;
      const created = typeof ev.created === "number" ? ev.created : Date.now();
      if (
        (type.startsWith("session.text.") || type.startsWith("session.reasoning.")) &&
        typeof data.assistantMessageID === "string" &&
        data.assistantMessageID &&
        data.assistantMessageID !== "?"
      ) {
        currentAssistantRef.current = data.assistantMessageID;
      }
      // Provider sudah merespons lagi (konten/tool jalan): status retry bersih.
      // Reasoning ikut dibersihkan karena delta-nya juga tanda generasi lanjut.
      if (
        type.startsWith("session.text.") ||
        type.startsWith("session.tool.") ||
        type.startsWith("session.reasoning.")
      ) {
        setRetryStatus(null);
      }

      switch (type) {
        case "session.text.started": {
          const key = `${String(data.assistantMessageID ?? "?")}:${Number(data.ordinal ?? 0)}`;
          const idx = indexRef.current.get(key);
          if (idx === undefined) {
            upsert({
              kind: "text",
              key,
              messageID: String(data.assistantMessageID ?? "?"),
              ordinal: Number(data.ordinal ?? 0),
              text: "",
              streaming: true,
            });
          } else {
            patch<"text">(key, (e) => (e.streaming ? e : { ...e, streaming: true }));
          }
          break;
        }
        case "session.text.delta": {
          const key = `${String(data.assistantMessageID ?? "?")}:${Number(data.ordinal ?? 0)}`;
          const idx = indexRef.current.get(key);
          if (idx === undefined) {
            upsert({
              kind: "text",
              key,
              messageID: String(data.assistantMessageID ?? "?"),
              ordinal: Number(data.ordinal ?? 0),
              text: typeof data.delta === "string" ? data.delta : "",
              streaming: true,
            });
          } else {
            patch<"text">(key, (e) =>
              e.streaming
                ? { ...e, text: e.text + (typeof data.delta === "string" ? data.delta : "") }
                : e,
            );
          }
          break;
        }
        case "session.text.ended": {
          const key = `${String(data.assistantMessageID ?? "?")}:${Number(data.ordinal ?? 0)}`;
          const idx = indexRef.current.get(key);
          if (idx === undefined) {
            upsert({
              kind: "text",
              key,
              messageID: String(data.assistantMessageID ?? "?"),
              ordinal: Number(data.ordinal ?? 0),
              text: typeof data.text === "string" ? data.text : "",
              streaming: false,
            });
          } else {
            patch<"text">(key, (e) => ({
              ...e,
              text: typeof data.text === "string" ? data.text : e.text,
              streaming: false,
            }));
          }
          break;
        }
        case "session.reasoning.started": {
          const key = `R:${String(data.assistantMessageID ?? "?")}:${Number(data.ordinal ?? 0)}`;
          if (!indexRef.current.has(key)) {
            upsert({
              kind: "reasoning",
              key,
              messageID: String(data.assistantMessageID ?? "?"),
              ordinal: Number(data.ordinal ?? 0),
              text: "",
              streaming: true,
              startedAt: created,
              endedAt: null,
            });
          }
          break;
        }
        case "session.reasoning.delta": {
          const key = `R:${String(data.assistantMessageID ?? "?")}:${Number(data.ordinal ?? 0)}`;
          const idx = indexRef.current.get(key);
          if (idx === undefined) {
            upsert({
              kind: "reasoning",
              key,
              messageID: String(data.assistantMessageID ?? "?"),
              ordinal: Number(data.ordinal ?? 0),
              text: typeof data.delta === "string" ? data.delta : "",
              streaming: true,
              startedAt: created,
              endedAt: null,
            });
          } else {
            patch<"reasoning">(key, (e) =>
              e.streaming
                ? { ...e, text: e.text + (typeof data.delta === "string" ? data.delta : "") }
                : e,
            );
          }
          break;
        }
        case "session.reasoning.ended": {
          const key = `R:${String(data.assistantMessageID ?? "?")}:${Number(data.ordinal ?? 0)}`;
          const idx = indexRef.current.get(key);
          if (idx === undefined) {
            if (typeof data.text === "string" && data.text.trim()) {
              upsert({
                kind: "reasoning",
                key,
                messageID: String(data.assistantMessageID ?? "?"),
                ordinal: Number(data.ordinal ?? 0),
                text: data.text,
                streaming: false,
                startedAt: created,
                endedAt: created,
              });
            }
          } else {
            patch<"reasoning">(key, (e) => {
              const text = typeof data.text === "string" ? data.text : e.text;
              if (!text.trim()) return null;
              return { ...e, text, streaming: false, endedAt: created };
            });
          }
          break;
        }
        case "session.tool.input.started": {
          const callID = String(data.id ?? "");
          if (!callID) break;
          const key = `tool:${callID}`;
          if (!indexRef.current.has(key)) {
            upsert({
              kind: "tool",
              key,
              messageID: null,
              callID,
              name: typeof data.name === "string" ? data.name : "",
              status: "running",
              rawInput: "",
              input: null,
              output: "",
              errorText: "",
              metadata: null,
              startedAt: Date.now(),
              endedAt: null,
            });
          } else if (typeof data.name === "string") {
            patch<"tool">(key, (e) => (e.name ? e : { ...e, name: data.name as string }));
          }
          break;
        }
        case "session.tool.input.delta": {
          const callID = String(data.id ?? "");
          if (!callID) break;
          const key = `tool:${callID}`;
          if (!indexRef.current.has(key)) {
            upsert({
              kind: "tool",
              key,
              messageID: null,
              callID,
              name: typeof data.name === "string" ? data.name : "",
              status: "running",
              rawInput: typeof data.delta === "string" ? data.delta : "",
              input: null,
              output: "",
              errorText: "",
              metadata: null,
              startedAt: Date.now(),
              endedAt: null,
            });
          } else {
            patch<"tool">(key, (e) =>
              e.input !== null && e.input !== undefined
                ? e
                : { ...e, rawInput: e.rawInput + (typeof data.delta === "string" ? data.delta : "") },
            );
          }
          break;
        }
        case "session.tool.input.ended": {
          const callID = String(data.id ?? "");
          if (!callID) break;
          patch<"tool">(`tool:${callID}`, (e) => ({
            ...e,
            rawInput: typeof data.text === "string" ? data.text : e.rawInput,
          }));
          break;
        }
        case "session.tool.called": {
          const callID = String(data.id ?? "");
          if (!callID) break;
          const key = `tool:${callID}`;
          if (!indexRef.current.has(key)) {
            upsert({
              kind: "tool",
              key,
              messageID: null,
              callID,
              name: "",
              status: "running",
              rawInput: typeof data.input === "string" ? data.input : "",
              input: typeof data.input === "string" ? null : (data.input ?? null),
              output: "",
              errorText: "",
              metadata: null,
              startedAt: Date.now(),
              endedAt: null,
            });
          } else {
            patch<"tool">(key, (e) =>
              typeof data.input === "string"
                ? { ...e, rawInput: data.input, input: null }
                : { ...e, input: data.input ?? e.input, rawInput: "" },
            );
          }
          break;
        }
        case "session.tool.progress": {
          const callID = String(data.id ?? "");
          if (!callID || data.metadata === undefined) break;
          patch<"tool">(`tool:${callID}`, (e) => ({ ...e, metadata: data.metadata }));
          break;
        }
        case "session.tool.durable": {
          const callID = String(data.id ?? "");
          if (!callID || data.data === undefined) break;
          patch<"tool">(`tool:${callID}`, (e) => ({ ...e, metadata: data.data }));
          break;
        }
        case "session.tool.success": {
          const callID = String(data.id ?? "");
          if (!callID) break;
          const key = `tool:${callID}`;
          if (!indexRef.current.has(key)) {
            upsert({
              kind: "tool",
              key,
              messageID: null,
              callID,
              name: "",
              status: "complete",
              rawInput: "",
              input: null,
              output: data.content !== undefined ? contentToText(data.content) : "",
              errorText: "",
              metadata: data.metadata ?? null,
              startedAt: created,
              endedAt: created,
            });
          } else {
            patch<"tool">(key, (e) => ({
              ...e,
              status: "complete",
              endedAt: created,
              output: data.content !== undefined ? contentToText(data.content) : e.output,
              metadata: data.metadata !== undefined ? data.metadata : e.metadata,
            }));
          }
          break;
        }
        case "session.tool.failed": {
          const callID = String(data.id ?? "");
          if (!callID) break;
          const key = `tool:${callID}`;
          if (!indexRef.current.has(key)) {
            upsert({
              kind: "tool",
              key,
              messageID: null,
              callID,
              name: "",
              status: "error",
              rawInput: "",
              input: null,
              output: data.content !== undefined ? contentToText(data.content) : "",
              errorText: errorToText(data.error),
              metadata: data.metadata ?? null,
              startedAt: created,
              endedAt: created,
            });
          } else {
            patch<"tool">(key, (e) => ({
              ...e,
              status: "error",
              endedAt: created,
              errorText: data.error !== undefined ? errorToText(data.error) : e.errorText,
              output: data.content !== undefined ? contentToText(data.content) : e.output,
              metadata: data.metadata !== undefined ? data.metadata : e.metadata,
            }));
          }
          break;
        }
        case "permission.asked": {
          const requestID = String(data.id ?? "");
          if (!requestID) break;
          const key = `perm:${requestID}`;
          if (!indexRef.current.has(key)) {
            upsert({
              kind: "permission",
              key,
              requestID,
              action: typeof data.action === "string" ? data.action : "",
              resources: Array.isArray(data.resources) ? (data.resources as string[]) : [],
              message: typeof data.message === "string" ? data.message : null,
              decision: null,
              submittingDecision: null,
              error: null,
            });
          }
          break;
        }
        case "permission.replied": {
          const requestID = String(data.requestID ?? "");
          if (!requestID) break;
          patch<"permission">(`perm:${requestID}`, (e) => ({
            ...e,
            decision: typeof data.reply === "string" ? data.reply : "once",
            submittingDecision: null,
            error: null,
          }));
          break;
        }
        case "session.execution.failed": {
          const message =
            errorToText(data.error) || "Run gagal.";
          // Key stabil bila run ini sudah terlihat part-nya (error:<assistantID>,
          // sama dengan key dari riwayat); bila gagal sebelum part pertama,
          // fallback sekuens. Guard teks identik mencegah dobel saat replay
          // pasca-snapshot pada jalur fallback itu. Ref dibersihkan di sini
          // (bukan di handleEvent) supaya replay event yang ditahan tetap
          // bisa menurunkan ID-nya dari event teks yang diputar lebih dulu.
          const assistantID = currentAssistantRef.current;
          currentAssistantRef.current = null;
          if (assistantID) {
            upsert({ kind: "error", key: `error:${assistantID}`, message });
          } else if (
            !entriesRef.current.some((e) => e.kind === "error" && e.message === message)
          ) {
            upsert({
              kind: "error",
              key: `error:${++errorSeqRef.current}:${sid ?? "nosession"}`,
              message,
            });
          }
          break;
        }
        default:
          break;
      }
    },
    [patch, upsert],
  );
  useEffect(() => {
    applyEntryEventRef.current = applyEntryEvent;
  });

  /* ---------- routing event SSE (sekali per app) ---------- */

  const handleEvent = useCallback(
    (ev: SdkEvent) => {
      const type = ev.type ?? "";
      const data = (ev.data ?? {}) as Record<string, unknown>;
      const sid = typeof data.sessionID === "string" ? data.sessionID : null;

      // Perubahan daftar sesi selalu diteruskan walau bukan sesi aktif.
      if (
        type === "session.archived" ||
        type === "session.unarchived" ||
        type === "session.deleted" ||
        type === "session.created" ||
        type === "session.renamed"
      ) {
        callbacksRef.current.onSessionListEvent?.(type, sid);
        return;
      }

      if (sid && sid !== sessionRef.current) {
        // Event sesi lain tidak boleh menyentuh state sesi aktif — termasuk
        // saat belum ada sesi aktif (layar "Chat baru"). Khusus event
        // eksekusi diteruskan ke App untuk daftar sesi (tanpa menyentuh
        // busy/blok sesi aktif); sisanya dibuang. Milestone 13: permission
        // dan status sesi lain ikut diteruskan agar App bisa menandai sesi
        // background yang sedang berjalan / menunggu izin di sidebar —
        // tetap tanpa menyentuh blok/busy sesi aktif.
        if (type === "session.status") {
          const st = (data.status as { type?: unknown } | undefined)?.type;
          callbacksRef.current.onSessionListEvent?.(
            type,
            sid,
            typeof st === "string" ? st : undefined,
          );
        } else if (
          type === "session.execution.started" ||
          type === "session.execution.succeeded" ||
          type === "session.execution.failed" ||
          type === "session.execution.interrupted" ||
          type === "session.idle" ||
          type === "session.retry.scheduled" ||
          type === "permission.asked" ||
          type === "permission.replied"
        ) {
          callbacksRef.current.onSessionListEvent?.(type, sid);
        }
        return;
      }

      // Inbox & revert: state sinkron server yang ditangani segera (tidak
      // ditahan selama muat riwayat) — sama seperti handler lama.
      const curSession = sessionRef.current;
      switch (type) {
        case "session.inbox.enqueued": {
          const item = data.item as
            | { type?: unknown; payload?: { text?: unknown; files?: unknown } }
            | undefined;
          if (data.inboxID && item?.type === "user") {
            upsertInboxItem({
              id: String(data.inboxID),
              text: typeof item.payload?.text === "string" ? item.payload.text : "",
              files: inboxFilesToMeta(item.payload?.files as never),
            });
          }
          return;
        }
        case "session.inbox.delivered": {
          // Chip hilang; bubble user biasa dimuat dari riwayat server supaya
          // ID & urutannya persis (termasuk untuk pesan yang sempat reload).
          if (typeof data.inboxID === "string") removeInboxItem(data.inboxID);
          if (curSession) void reloadHistoryRef.current(curSession);
          return;
        }
        case "session.inbox.cancelled": {
          if (typeof data.inboxID === "string") removeInboxItem(data.inboxID);
          return;
        }
        case "session.revert.staged": {
          const rev = normalizeStagedRevert(data.revert);
          if (rev) {
            setStaged(rev);
            if (curSession) void reloadHistoryRef.current(curSession);
            callbacksRef.current.onRevertChanged?.();
          }
          return;
        }
        case "session.revert.cleared":
        case "session.revert.committed": {
          setStaged(null);
          stagedPromptTextRef.current = "";
          if (curSession) void reloadHistoryRef.current(curSession);
          callbacksRef.current.onRevertChanged?.();
          return;
        }
        default:
          break;
      }

      switch (type) {
        case "session.execution.started":
          // Run baru: ID assistant sebelumnya tidak boleh dipakai untuk key
          // error run ini (milestone 11 task 1). Case failed sengaja tidak
          // membersihkan ref di sini — pembersihannya di applyEntryEvent.
          currentAssistantRef.current = null;
          setRetryStatus(null);
          setBusy(true);
          break;
        case "session.execution.succeeded":
        case "session.execution.interrupted":
          currentAssistantRef.current = null;
          setRetryStatus(null);
          setBusy(false);
          callbacksRef.current.onSessionListEvent?.(type, sid);
          break;
        case "session.execution.failed":
          setRetryStatus(null);
          setBusy(false);
          callbacksRef.current.onSessionListEvent?.(type, sid);
          break;
        case "session.status": {
          const status = (data.status ?? {}) as {
            type?: unknown;
            attempt?: unknown;
            message?: unknown;
          };
          if (status.type === "busy") {
            setRetryStatus(null);
            setBusy(true);
          } else if (status.type === "retry") {
            // Varian status retry (tipe SDK SessionStatus): defensif — situs
            // emisinya tidak ditemukan di dist core/server terpasang, tapi
            // bentuknya terdokumentasi dan event ini memang sudah ter-route.
            setRetryStatus({
              attempt: typeof status.attempt === "number" ? status.attempt : 0,
              message: typeof status.message === "string" ? status.message : "",
            });
            setBusy(true);
          } else if (status.type === "idle") {
            currentAssistantRef.current = null;
            setRetryStatus(null);
            setBusy(false);
          }
          break;
        }
        case "session.retry.scheduled": {
          // Bentuk terbukti dari situs emisi runner retry di @opencode/core:
          // data {sessionID, assistantMessageID, attempt, at, error}.
          setRetryStatus({
            attempt: typeof data.attempt === "number" ? data.attempt : 0,
            message: errorToText(data.error),
          });
          setBusy(true);
          break;
        }
        case "session.idle":
          currentAssistantRef.current = null;
          setRetryStatus(null);
          setBusy(false);
          break;
        default:
          break;
      }

      // Selama history dimuat, event blok ditahan & diputar ulang sesudahnya
      // (dirtyRef memicu fetch ulang sampai snapshot server bersih).
      if (loadingRef.current) {
        dirtyRef.current = true;
        pendingEventsRef.current = [...pendingEventsRef.current, ev];
        return;
      }
      applyEntryEventRef.current(ev);
    },
    [removeInboxItem, setBusy, setStaged, upsertInboxItem],
  );

  useEffect(() => {
    const es = new EventSource("/api/events");
    es.onopen = () => {
      setIsConnected(true);
      if (wasDisconnectedRef.current) {
        wasDisconnectedRef.current = false;
        const cur = sessionRef.current;
        if (cur) void reloadHistoryRef.current(cur);
        callbacksRef.current.onReconnect?.();
      }
    };
    es.onerror = () => {
      wasDisconnectedRef.current = true;
      setIsConnected(false);
    };
    es.onmessage = (msg) => {
      let ev: SdkEvent;
      try {
        ev = JSON.parse(msg.data) as SdkEvent;
      } catch {
        return;
      }
      handleEvent(ev);
    };
    return () => es.close();
  }, [handleEvent]);

  /* ---------- ganti sesi: reset + muat riwayat ---------- */

  const prevSessionRef = useRef<string | null>(sessionID);
  useEffect(() => {
    sessionRef.current = sessionID;
    if (prevSessionRef.current === sessionID) return;
    prevSessionRef.current = sessionID;
    loadSeqRef.current++;
    currentAssistantRef.current = null;
    setRetryStatus(null);
    pendingEventsRef.current = [];
    dirtyRef.current = false;
    setStaged(null);
    stagedPromptTextRef.current = "";
    applyInbox([]);
    // Bubble optimistic milik sesi tujuan (chat baru yang barusan dibuat) dipertahankan.
    entriesRef.current = entriesRef.current.filter(
      (e) => e.kind === "user" && e.optimistic && e.sessionIDAtSend === sessionID,
    );
    rebuildIndex();
    setRenderEntries([...entriesRef.current]);
    if (sessionID) {
      // Busy tidak dipaksa false: reloadHistory memulihkannya dari server
      // di akhir muat riwayat (task 2), jadi sesi yang sedang berjalan
      // langsung tampil busy sejak dibuka kembali.
      void reloadHistoryRef.current(sessionID);
    } else {
      setBusy(false);
      setIsLoadingHistory(false);
    }
  }, [applyInbox, sessionID, rebuildIndex, setBusy, setStaged]);

  /* ---------- optimistic user bubble dari composer ---------- */

  const addOptimisticUser = useCallback(
    (text: string, attachments: AttachMeta[], targetSessionID: string | null): string => {
      const key = `optimistic:${++optimisticSeqRef.current}`;
      upsert({
        kind: "user",
        key,
        id: null,
        text,
        attachments,
        createdAt: Date.now(),
        optimistic: true,
        sessionIDAtSend: targetSessionID,
      });
      return key;
    },
    [upsert],
  );

  const confirmOptimisticUser = useCallback(
    (key: string, messageID: string | null) => {
      if (!messageID) return;
      const idTaken = entriesRef.current.some(
        (e) => e.kind === "user" && e.key !== key && e.id === messageID,
      );
      if (idTaken) {
        patch<"user">(key, () => null);
        return;
      }
      patch<"user">(key, (e) => ({ ...e, id: messageID }));
    },
    [patch],
  );

  const removeEntry = useCallback(
    (key: string) => {
      patch<"user">(key, () => null);
    },
    [patch],
  );

  const replyToPermission = useCallback(
    (requestID: string, decision: "once" | "always" | "reject") => {
      const sid = sessionRef.current;
      const key = `perm:${requestID}`;
      patch<"permission">(key, (e) =>
        e.decision || e.submittingDecision
          ? e
          : { ...e, submittingDecision: decision, error: null },
      );
      if (!sid) return;
      void replyPermission(sid, requestID, decision).catch((err: unknown) => {
        patch<"permission">(key, (e) => ({
          ...e,
          submittingDecision: null,
          error: err instanceof Error ? err.message : String(err),
        }));
      });
    },
    [patch],
  );

  /* ---------- antrean inbox (milestone 5) ---------- */

  /** Pesan antrean baru dari composer: tampilkan chip seketika, lalu sinkronkan ke daftar server. */
  const enqueueQueuedItem = useCallback(
    (item: QueuedItem) => {
      upsertInboxItem(item);
      void refreshInboxRef.current();
    },
    [upsertInboxItem],
  );

  const cancelInboxItem = useCallback(
    async (id: string) => {
      const sid = sessionRef.current;
      if (!sid || !id) return;
      try {
        await cancelInbox(sid, id);
        removeInboxItem(id);
      } catch (err) {
        callbacksRef.current.onBanner?.(
          `Gagal membatalkan pesan tertunda: ${err instanceof Error ? err.message : String(err)}`,
          "error",
        );
      }
    },
    [removeInboxItem],
  );

  /* ---------- revert (milestone 5) ---------- */

  /**
   * Sinkronkan staged revert dari ringkasan sesi server (sumber kebenaran saat
   * sesi dibuka/reload). Dipanggil App dari data sesi; perubahan target memuat
   * ulang riwayat supaya potongan tampil benar.
   */
  const syncStagedFromSession = useCallback(
    (sessionIDArg: string | null, revert: unknown) => {
      if (sessionIDArg !== sessionRef.current) return;
      const rev = normalizeStagedRevert(revert);
      const cur = stagedRef.current;
      if ((cur?.messageID ?? null) === (rev?.messageID ?? null)) {
        if (rev) setStaged(rev);
        return;
      }
      setStaged(rev);
      if (sessionRef.current) void reloadHistoryRef.current(sessionRef.current);
    },
    [setStaged],
  );

  /** Stage itu langsung menerapkan rollback (file + percakapan) — belum final sampai di-commit. */
  const stageRevert = useCallback(
    async (messageID: string, promptText: string) => {
      const sid = sessionRef.current;
      if (!sid || !messageID) return;
      if (busyRef.current) {
        callbacksRef.current.onBanner?.(
          "Tunggu run selesai atau tekan Stop sebelum revert.",
          "warning",
        );
        return;
      }
      if (stagedRef.current) {
        callbacksRef.current.onBanner?.(
          "Selesaikan dulu revert yang sudah disiapkan (Commit/Batalkan).",
          "warning",
        );
        return;
      }
      try {
        const data = await stageRevertApi(sid, messageID);
        const rev = normalizeStagedRevert({
          messageID: data?.messageID ?? messageID,
          snapshot: data?.snapshot,
          files: data?.files ?? [],
        });
        setStaged(rev);
        stagedPromptTextRef.current = promptText ?? "";
        if (promptText) callbacksRef.current.onStagePrompt?.(promptText);
        void reloadHistoryRef.current(sid);
        callbacksRef.current.onRevertChanged?.();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const gitNote = /git/i.test(msg)
          ? " Snapshot OpenCode hanya berfungsi di folder Git repository — inisialisasi git di folder workspace lalu coba lagi."
          : "";
        callbacksRef.current.onBanner?.(`Gagal menyiapkan revert: ${msg}${gitNote}`, "error");
      }
    },
    [setStaged],
  );

  /** Inti commit tanpa banner — juga dipakai composer sebelum mengirim saat masih staged. Melempar bila gagal. */
  const commitStagedRevertCore = useCallback(async () => {
    const sid = sessionRef.current;
    if (!sid || !stagedRef.current) return;
    await commitRevertApi(sid);
    setStaged(null);
    stagedPromptTextRef.current = "";
    void reloadHistoryRef.current(sid);
    callbacksRef.current.onRevertChanged?.();
  }, [setStaged]);

  const commitRevert = useCallback(async () => {
    if (!stagedRef.current) return;
    try {
      await commitStagedRevertCore();
      callbacksRef.current.onBanner?.("Revert diterapkan.", "success");
    } catch (err) {
      callbacksRef.current.onBanner?.(
        `Gagal menerapkan revert: ${err instanceof Error ? err.message : String(err)}`,
        "error",
      );
    }
  }, [commitStagedRevertCore]);

  const clearRevert = useCallback(async () => {
    const sid = sessionRef.current;
    if (!sid || !stagedRef.current) return;
    const promptText = stagedPromptTextRef.current;
    try {
      await clearRevertApi(sid);
      setStaged(null);
      stagedPromptTextRef.current = "";
      if (promptText) callbacksRef.current.onRevertClearedPrompt?.(promptText);
      callbacksRef.current.onBanner?.(
        "Revert dibatalkan — keadaan sebelum revert dipulihkan.",
        "success",
      );
      void reloadHistoryRef.current(sid);
      callbacksRef.current.onRevertChanged?.();
    } catch (err) {
      callbacksRef.current.onBanner?.(
        `Gagal membatalkan revert: ${err instanceof Error ? err.message : String(err)}`,
        "error",
      );
    }
  }, [setStaged]);

  const userMessageIDs = useMemo(
    () =>
      entries
        .filter(
          (e): e is Extract<ThreadEntry, { kind: "user" }> =>
            e.kind === "user" && !!e.id,
        )
        .map((e) => e.id as string),
    [entries],
  );

  return {
    entries,
    isBusy,
    retryStatus,
    isConnected,
    isLoadingHistory,
    inboxItems,
    stagedRevert,
    userMessageIDs,
    addOptimisticUser,
    confirmOptimisticUser,
    removeEntry,
    replyToPermission,
    enqueueQueuedItem,
    cancelInboxItem,
    refreshInbox,
    syncStagedFromSession,
    stageRevert,
    commitRevert,
    commitStagedRevertCore,
    clearRevert,
  };
}

export type ThreadApi = ReturnType<typeof useThread>;

/* ---------- tampilan blok (memo per blok supaya delta hanya me-render blok terkait) ---------- */

function formatClock(ms: number): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(ms));
  } catch {
    return "";
  }
}

const UserBlockView = memo(function UserBlockView({
  entry,
  isRevertDisabled,
  onStageRevert,
}: {
  entry: Extract<ThreadEntry, { kind: "user" }>;
  isRevertDisabled: boolean;
  onStageRevert: (messageID: string, promptText: string) => Promise<void>;
}) {
  // Tombol revert muncul saat hover/fokus baris bubble (pola reveal resmi),
  // sama seperti affordance lama.
  const { getContainerProps, getContentRevealProps } = useContainerReveal();
  const [isStaging, setIsStaging] = useState(false);
  // Lampiran gambar bisa dibuka fullscreen (Lightbox) untuk dilihat ulang;
  // kalau satu pesan punya beberapa gambar, Lightbox menjadi gallery.
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const images = entry.attachments.filter(
    (m): m is AttachMeta & { uri: string } =>
      !!m.uri && !!m.mime?.startsWith("image/"),
  );
  return (
    <Stack {...getContainerProps({})}>
      <ChatMessage sender="user">
        <ChatMessageBubble
          metadata={
            entry.createdAt ? (
              <Text type="supporting" color="secondary">
                {formatClock(entry.createdAt)}
              </Text>
            ) : undefined
          }
        >
          <VStack gap={2}>
            {entry.attachments.length > 0 && (
              <HStack gap={1.5} wrap="wrap">
                {entry.attachments.map((meta, i) => {
                  if (!meta.uri || !meta.mime?.startsWith("image/")) {
                    return (
                      <Token
                        key={`${meta.name}:${i}`}
                        label={meta.mentionText || `[file: ${meta.name || "file"}]`}
                        size="sm"
                      />
                    );
                  }
                  const imageIndex = images.findIndex((img) => img === meta);
                  return (
                    <Thumbnail
                      key={`${meta.name}:${i}`}
                      src={meta.uri}
                      alt={meta.name || "lampiran"}
                      label={meta.name}
                      onClick={() => setLightboxIndex(imageIndex)}
                    />
                  );
                })}
              </HStack>
            )}
            {entry.text && <Markdown density="compact">{entry.text}</Markdown>}
          </VStack>
        </ChatMessageBubble>
      </ChatMessage>
      {entry.id && (
        <HStack justify="end">
          <span {...getContentRevealProps()}>
            <Button
              label="↩ Revert ke sebelum pesan ini"
              variant="ghost"
              size="sm"
              tooltip="Rollback file dan percakapan ke sebelum pesan ini"
              isDisabled={isRevertDisabled}
              isLoading={isStaging}
              onClick={async () => {
                if (!entry.id) return;
                setIsStaging(true);
                try {
                  await onStageRevert(entry.id, entry.text);
                } finally {
                  setIsStaging(false);
                }
              }}
            />
          </span>
        </HStack>
      )}
      {images.length > 0 && (
        <Lightbox
          isOpen={lightboxIndex !== null}
          onOpenChange={(open) => {
            if (!open) setLightboxIndex(null);
          }}
          media={images.map((m) => ({
            src: m.uri,
            alt: m.name || "lampiran",
            caption: m.name || undefined,
          }))}
          index={lightboxIndex ?? 0}
          onIndexChange={setLightboxIndex}
          hasZoom
        />
      )}
    </Stack>
  );
});

const TextBlockView = memo(function TextBlockView({
  entry,
  markdownMode = "rendered",
}: {
  entry: Extract<ThreadEntry, { kind: "text" }>;
  markdownMode?: "rendered" | "source";
}) {
  if (!entry.text && !entry.streaming) return null;
  return (
    <ChatMessage sender="assistant">
      <ChatMessageBubble variant="ghost">
        {entry.text ? (
          markdownMode === "source" ? (
            <CodeBlock
              code={entry.text}
              language="plaintext"
              size="sm"
              hasCopyButton={false}
              hasLanguageLabel={false}
              isWrapped
            />
          ) : (
            <Markdown density="compact" isStreaming={entry.streaming}>
              {entry.text}
            </Markdown>
          )
        ) : null}
      </ChatMessageBubble>
    </ChatMessage>
  );
});

function ReasoningBlockView({
  entry,
  showThinking = true,
}: {
  entry: Extract<ThreadEntry, { kind: "reasoning" }>;
  showThinking?: boolean;
}) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const isOpen = userOpen ?? (showThinking ? entry.streaming : false);
  const dur = fmtDuration(
    entry.endedAt !== null && entry.startedAt !== null ? entry.endedAt - entry.startedAt : null,
  );
  const label = entry.streaming
    ? "Thinking…"
    : dur
      ? `Thinking • ${dur}`
      : "Thinking selesai";
  if (!entry.text && !entry.streaming) return null;
  return (
    <Collapsible
      trigger={<Text type="supporting">{label}</Text>}
      isOpen={isOpen}
      onOpenChange={setUserOpen}
    >
      <CodeBlock
        code={truncateText(entry.text)}
        language="plaintext"
        size="sm"
        hasCopyButton={false}
        hasLanguageLabel={false}
      />
    </Collapsible>
  );
}

function toolDetailSections(
  entry: Extract<ThreadEntry, { kind: "tool" }>,
): Array<{ label: string; text: string; language: string }> {
  const inputObj = entry.input !== null && entry.input !== undefined ? entry.input : null;
  const inputText = inputObj !== null ? prettyValue(inputObj) : entry.rawInput;
  const metaText = entry.metadata !== null && entry.metadata !== undefined ? prettyValue(entry.metadata) : "";
  const sections: Array<{ label: string; text: string; language: string }> = [];
  if (inputText) {
    sections.push({
      label: "Input",
      text: truncateText(inputText),
      language: inputObj !== null ? "json" : "plaintext",
    });
  }
  if (entry.output) sections.push({ label: "Output", text: truncateText(entry.output), language: "plaintext" });
  if (entry.errorText) {
    sections.push({ label: "Error", text: truncateText(entry.errorText), language: "plaintext" });
  }
  if (metaText && metaText !== "{}") {
    sections.push({ label: "Metadata", text: truncateText(metaText), language: "json" });
  }
  return sections;
}

function ToolDetail({ entry }: { entry: Extract<ThreadEntry, { kind: "tool" }> }) {
  const sections = toolDetailSections(entry);
  if (!sections.length) return null;
  return (
    <VStack gap={2}>
      {sections.map((s) => (
        <VStack key={s.label} gap={1}>
          <Text type="label" color="secondary">
            {s.label}
          </Text>
          <CodeBlock
            code={s.text}
            language={s.language}
            size="sm"
            hasCopyButton={false}
            hasLanguageLabel={false}
            isWrapped
          />
        </VStack>
      ))}
    </VStack>
  );
}

function ToolGroupView({ tools }: { tools: Array<Extract<ThreadEntry, { kind: "tool" }>> }) {
  const calls: ChatToolCallItem[] = tools.map((t) => {
    const target =
      summarizeInput(t.input) ||
      truncate140(t.rawInput.replace(/\s*\n\s*/g, " ").trim());
    const hasDetail = toolDetailSections(t).length > 0;
    return {
      key: t.callID,
      name: t.name || "tool",
      target: target || undefined,
      status: t.status === "complete" ? "complete" : t.status === "error" ? "error" : "running",
      duration:
        t.endedAt !== null && t.startedAt !== null
          ? fmtDuration(t.endedAt - t.startedAt) || undefined
          : undefined,
      additions: t.additions,
      deletions: t.deletions,
      errorMessage: t.status === "error" && t.errorText ? truncateText(t.errorText) : undefined,
      resultDetail: hasDetail ? <ToolDetail entry={t} /> : undefined,
    } satisfies ChatToolCallItem;
  });
  // Satu call dirender inline oleh komponennya sendiri; resultDetail kosong
  // (tanpa input/output/error/metadata) tidak diberi node detail.
  return <ChatToolCalls calls={calls} />;
}

const PermissionCardView = memo(function PermissionCardView({
  entry,
  onReply,
}: {
  entry: Extract<ThreadEntry, { kind: "permission" }>;
  onReply: (requestID: string, decision: "once" | "always" | "reject") => void;
}) {
  const resolved = entry.decision !== null;
  const title = resolved
    ? entry.decision === "reject"
      ? "Ditolak"
      : `Disetujui (${entry.decision})`
    : "Butuh persetujuan";
  const detailLines = [entry.action, ...entry.resources, ...(entry.message ? ["", entry.message] : [])]
    .filter((l, i) => l !== "" || i > 0)
    .join("\n");
  const busyDeciding = entry.submittingDecision !== null;
  return (
    <Card variant={resolved ? "muted" : "default"}>
      <VStack gap={3}>
        <Heading level={3}>{title}</Heading>
        {detailLines.trim() && (
          <CodeBlock
            code={detailLines}
            language="plaintext"
            size="sm"
            hasCopyButton={false}
            hasLanguageLabel={false}
            isWrapped
          />
        )}
        {entry.error && (
          <Text type="supporting" color="secondary">
            Gagal mengirim keputusan: {entry.error}
          </Text>
        )}
        <HStack gap={2} wrap="wrap">
          <Button
            label="Setujui sekali"
            variant="primary"
            size="sm"
            isDisabled={resolved || busyDeciding}
            isLoading={entry.submittingDecision === "once"}
            onClick={() => onReply(entry.requestID, "once")}
          />
          <Button
            label="Selalu"
            variant="secondary"
            size="sm"
            isDisabled={resolved || busyDeciding}
            isLoading={entry.submittingDecision === "always"}
            onClick={() => onReply(entry.requestID, "always")}
          />
          <Button
            label="Tolak"
            variant="destructive"
            size="sm"
            isDisabled={resolved || busyDeciding}
            isLoading={entry.submittingDecision === "reject"}
            onClick={() => onReply(entry.requestID, "reject")}
          />
        </HStack>
      </VStack>
    </Card>
  );
});

function ErrorRowView({ entry }: { entry: Extract<ThreadEntry, { kind: "error" }> }) {
  return <ChatSystemMessage>{`Terjadi kesalahan: ${entry.message}`}</ChatSystemMessage>;
}

/* ---------- permukaan thread ---------- */

export function ThreadView({
  sessionID,
  thread,
  streamScroll,
  onFocusComposer,
  showThinking = true,
  markdownMode = "rendered",
}: {
  sessionID: string | null;
  thread: ThreadApi;
  streamScroll: UseChatStreamScrollReturn;
  onFocusComposer?: () => void;
  /** Preferensi Pengaturan (milestone 16): reasoning terbuka otomatis saat streaming. Blok tetap bisa dibuka manual. */
  showThinking?: boolean;
  /** Preferensi Pengaturan (milestone 16): teks assistant dirender sebagai markdown atau ditampilkan mentah. */
  markdownMode?: "rendered" | "source";
}) {
  const listElementRef = useRef<HTMLDivElement | null>(null);
  const scrollIfLockedRef = useRef(streamScroll.scrollIfLocked);
  const scrollToBottomRef = useRef(streamScroll.scrollToBottom);
  useEffect(() => {
    scrollIfLockedRef.current = streamScroll.scrollIfLocked;
    scrollToBottomRef.current = streamScroll.scrollToBottom;
  });

  // Ikuti pertumbuhan konten saat stream berjalan (lock dari hook resmi).
  useEffect(() => {
    const el = listElementRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => scrollIfLockedRef.current());
    ro.observe(el);
    return () => ro.disconnect();
  }, [sessionID, thread.entries.length]);

  // Riwayat selesai dimuat: lompat ke pesan terbaru.
  const { isLoadingHistory } = thread;
  useEffect(() => {
    if (sessionID && !isLoadingHistory) {
      scrollToBottomRef.current({ behavior: "instant" });
    }
  }, [sessionID, isLoadingHistory]);

  const focusButton = onFocusComposer ? (
    <Button label="Tulis pesan" variant="primary" size="sm" onClick={onFocusComposer} />
  ) : undefined;

  if (!sessionID) {
    return (
      <EmptyState
        icon={
          <img
            src="/logo-cipta.svg"
            alt=""
            width={72}
            height={75}
          />
        }
        title="Mulai percakapan"
        description="Agent berjalan di workspace lokal. Setiap langkah tool akan terlihat di sini — tulis pesan untuk memulai."
        actions={focusButton}
      />
    );
  }

  // Kelompokkan tool call berurutan ke satu ChatToolCalls.
  const rows: Array<
    | { type: "entry"; entry: ThreadEntry }
    | { type: "tools"; tools: Array<Extract<ThreadEntry, { kind: "tool" }>> }
  > = [];
  for (const entry of thread.entries) {
    if (entry.kind === "tool") {
      const last = rows[rows.length - 1];
      if (last?.type === "tools") last.tools.push(entry);
      else rows.push({ type: "tools", tools: [entry] });
    } else {
      rows.push({ type: "entry", entry });
    }
  }

  return (
    <VStack gap={3}>
      <ChatMessageList
        ref={listElementRef}
        align="top"
        isStreaming={thread.isBusy}
        emptyState={
          thread.isLoadingHistory ? (
            <Text type="supporting" color="secondary">
              Memuat percakapan…
            </Text>
          ) : (
            <EmptyState
              title="Belum ada pesan"
              description="Kirim pesan pertama untuk memulai percakapan di sesi ini."
              actions={focusButton}
            />
          )
        }
      >
        {rows.map((row) =>
          row.type === "tools" ? (
            <ToolGroupView key={row.tools[0].key} tools={row.tools} />
          ) : row.entry.kind === "user" ? (
            <UserBlockView
              key={row.entry.key}
              entry={row.entry}
              isRevertDisabled={thread.isBusy || thread.stagedRevert !== null}
              onStageRevert={thread.stageRevert}
            />
          ) : row.entry.kind === "text" ? (
            <TextBlockView key={row.entry.key} entry={row.entry} markdownMode={markdownMode} />
          ) : row.entry.kind === "reasoning" ? (
            <ReasoningBlockView key={row.entry.key} entry={row.entry} showThinking={showThinking} />
          ) : row.entry.kind === "permission" ? (
            <PermissionCardView
              key={row.entry.key}
              entry={row.entry}
              onReply={thread.replyToPermission}
            />
          ) : row.entry.kind === "error" ? (
            <ErrorRowView key={row.entry.key} entry={row.entry} />
          ) : null,
        )}
      </ChatMessageList>
      {thread.retryStatus ? (
        <Text type="supporting" color="secondary">
          Mencoba ulang ke-{thread.retryStatus.attempt}
          {thread.retryStatus.message ? `: ${thread.retryStatus.message}` : ""}
        </Text>
      ) : null}
    </VStack>
  );
}
