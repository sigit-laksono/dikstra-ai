import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import {
  ChatComposer,
  ChatComposerDrawer,
  ChatComposerInput,
  type ChatComposerInputHandle,
  type ChatComposerTrigger,
} from "@astryxdesign/core/Chat";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import type { DropdownMenuOption } from "@astryxdesign/core/DropdownMenu";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Popover } from "@astryxdesign/core/Popover";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Selector } from "@astryxdesign/core/Selector";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { TypeaheadItem } from "@astryxdesign/core/Typeahead";
import type { SearchableItem, SearchSource } from "@astryxdesign/core/Typeahead";
import {
  abortSession,
  createSession,
  fetchAgents,
  fetchContext,
  fetchModels,
  fetchWorkspaceFiles,
  sendPrompt,
  setSessionAgent,
  setSessionModel,
} from "./api.ts";
import type {
  AgentOption,
  ContextUsage,
  ModelProvider,
  ModelRef,
  PromptFile,
  Workspace,
  WorkspaceFile,
} from "./api.ts";
import {
  ContextRingIcon,
  FolderIcon,
  PlusIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
} from "./icons.tsx";
import type { AttachMeta, QueuedItem } from "./Thread.tsx";

// Key localStorage sama persis dengan UI lama supaya pilihan model di
// origin yang sama terbawa antar-UI. Pilihan agent sengaja tidak persisten
// (milestone 15): sesi baru selalu mulai dari Read Only.
const LS_MODEL = "dikstra.model";
const LS_VARIANT = "dikstra.variant";

// Label mode fase 1 (ADR-015): nama ramah di atas agent bawaan OpenCode.
// ID internal tetap "plan"/"build" di API dan database; agent primary lain
// dari config pengguna tetap tampil dengan nama SDK-nya.
const MODE_LABELS: Record<string, string> = {
  plan: "Read Only",
  build: "Full Access",
};
const MODE_DESCRIPTIONS: Record<string, string> = {
  plan: "Explore and plan without editing project files.",
  build: "Edit files and run commands without asking.",
};
function modeLabel(agent: AgentOption): string {
  return MODE_LABELS[agent.id] ?? agent.name;
}
function modeRank(id: string): number {
  return id === "plan" ? 0 : id === "build" ? 1 : 2;
}

const MAX_ATTACH_BYTES = 15 * 1024 * 1024;
const MAX_ATTACHMENTS = 10;

type Attachment = { id: number; name: string; mime: string; size: number; uri: string };

type FileSearchItem = SearchableItem<WorkspaceFile>;

export type ComposerProps = {
  sessionID: string | null;
  /** Agent/model dari ringkasan sesi aktif (bentuk mentah server) untuk sinkronisasi picker. */
  sessionAgent: unknown;
  sessionModel: unknown;
  workspaces: Workspace[];
  selectedWorkspace: Workspace | null;
  onSelectWorkspace: (path: string) => void;
  onOpenAddWorkspaceForm: () => void;
  onSessionCreated: (sessionID: string, directory: string) => void;
  /** Status sibuk run dari thread (satu langganan SSE per app di sana). */
  isBusy: boolean;
  /** Handle input diteruskan ke luar supaya EmptyState bisa memfokuskannya. */
  inputHandleRef?: RefObject<ChatComposerInputHandle | null>;
  /** Bubble user optimistic di thread; dipanggil setelah sesi dipastikan. Mengembalikan key entry. */
  onOptimisticUserMessage?: (
    text: string,
    attachments: AttachMeta[],
    sessionID: string,
  ) => string | null;
  onConfirmOptimisticUserMessage?: (key: string, messageID: string | null) => void;
  onRemoveOptimisticUserMessage?: (key: string) => void;
  /** Item antrean sesi aktif (chip "Antre" di atas composer). */
  queuedItems?: QueuedItem[];
  onCancelQueuedItem?: (id: string) => void;
  /** Pesan yang baru masuk antrean via kirim saat busy — tampilkan chip-nya. */
  onEnqueueQueuedItem?: (item: QueuedItem) => void;
  /** Masih ada revert staged: kirim prompt baru menguncinya dulu (perilaku lama). */
  hasStagedRevert?: boolean;
  onCommitStagedRevertBeforeSend?: () => Promise<void>;
  /** Perintah draft dari App/thread: prompt revert kembali ke composer / dikosongkan saat clear. */
  draftCommand?: { seq: number; type: "setIfEmpty" | "clearIfEquals"; text: string } | null;
};

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function titleCase(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function parseModelValue(value: string): ModelRef | null {
  const slash = value.indexOf("/");
  if (slash <= 0 || slash === value.length - 1) return null;
  return { providerID: value.slice(0, slash), id: value.slice(slash + 1) };
}

function fmtSize(bytes: number): string {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, "")} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, "")} MB`;
}

function fmtTokens(n: number): string {
  const v = Math.max(0, Math.round(n || 0));
  if (v < 1000) return String(v);
  if (v < 1000000) {
    const k = v / 1000;
    return `${Number.isInteger(k) ? String(k) : k.toFixed(1).replace(/\.0$/, "")}K`;
  }
  const m = v / 1000000;
  return `${Number.isInteger(m) ? String(m) : m.toFixed(1).replace(/\.0$/, "")}M`;
}

function fmtContextPercent(p: number | null): string {
  if (p === null || !Number.isFinite(p)) return "—";
  if (p > 0 && p < 1) return "<1%";
  return `${Math.round(p)}%`;
}

type ContextRow = { label: string; tokens: number; note?: string };

/** Turunan breakdown context, sama seperti UI lama: system/tools/messages/lampiran + selisih pengukuran. */
function contextDerived(c: ContextUsage | null) {
  if (!c) return null;
  const limit = Number(c.window?.limit) || 0;
  const measured = Number(c.window?.measured) || 0;
  const estimated = Number(c.estimatedTotal) || 0;
  const used = measured || estimated;
  if (!used) return null;
  const system = Number(c.systemTokens) || 0;
  const tools = Number(c.toolTokens) || 0;
  const mediaTokens = (c.buckets ?? []).reduce(
    (acc, b) => acc + (b?.id === "media" ? Number(b.tokens) || 0 : 0),
    0,
  );
  const messages = Math.max(0, estimated - system - tools - mediaTokens);
  const residual = Math.max(0, used - estimated);
  const percent = limit > 0 ? (used / limit) * 100 : null;
  const rows: ContextRow[] = [
    { label: "System prompt", tokens: system },
    { label: "Tool definitions", tokens: tools },
    { label: "Messages", tokens: messages },
  ];
  if (mediaTokens > 0) rows.push({ label: "Lampiran", tokens: mediaTokens });
  if (residual >= 1000) {
    rows.push({
      label: "Selisih pengukuran",
      tokens: residual,
      note: "Selisih antara total terukur provider dan estimasi breakdown SDK",
    });
  }
  const notes: string[] = [];
  if (c.source) notes.push(`Breakdown: ${c.source === "live" ? "live" : "estimasi SDK"}`);
  if (residual >= 1000) {
    notes.push(
      mediaTokens > 0 && residual >= 10000
        ? "Selisih besar kemungkinan dari lampiran yang dihitung provider sebagai data URI."
        : "Total dari pengukuran provider; rincian dari breakdown SDK.",
    );
  }
  if (c.compacted) {
    notes.push(`Sesi sudah dikompaksi${c.compactionCount ? ` ×${c.compactionCount}` : ""}`);
  }
  return { limit, measured, estimated, used, percent, rows, notes };
}

export type CollectedMention = {
  path: string;
  start: number;
  end: number;
  text: string;
};

/**
 * Kumpulkan mention file dari teks draft dalam **urutan teks** (milestone 10
 * task 2): tiap path dicari dari awal teks, kandidat diurutkan berdasarkan
 * indeksnya, lalu span diklaim berurutan tanpa tumpang-tindih (pada indeks
 * yang sama, mention yang lebih panjang menang — mis. `@a/b.txt` atas `@a`).
 * Path yang teksnya sudah tidak ada dilewati; path yang sama dua kali di
 * teks menghasilkan satu mention (kemunculan pertama), seperti perilaku
 * lama yang mengandalkan Set mentionPaths.
 */
export function collectMentions(text: string, paths: Iterable<string>): CollectedMention[] {
  const seen = new Set<string>();
  const candidates: CollectedMention[] = [];
  for (const path of paths) {
    if (seen.has(path)) continue;
    seen.add(path);
    const mentionText = `@${path}`;
    const idx = text.indexOf(mentionText);
    if (idx < 0) continue;
    candidates.push({ path, start: idx, end: idx + mentionText.length, text: mentionText });
  }
  candidates.sort((a, b) => a.start - b.start || b.end - a.end);
  const claimed: CollectedMention[] = [];
  let claimedEnd = -1;
  for (const c of candidates) {
    if (c.start < claimedEnd) continue;
    claimed.push(c);
    claimedEnd = c.end;
  }
  return claimed;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function Composer(props: ComposerProps) {
  const {
    sessionID,
    sessionAgent,
    sessionModel,
    workspaces,
    selectedWorkspace,
    onSelectWorkspace,
    onOpenAddWorkspaceForm,
    onSessionCreated,
    isBusy,
    inputHandleRef: externalInputHandleRef,
    onOptimisticUserMessage,
    onConfirmOptimisticUserMessage,
    onRemoveOptimisticUserMessage,
    queuedItems = [],
    onCancelQueuedItem,
    onEnqueueQueuedItem,
    hasStagedRevert = false,
    onCommitStagedRevertBeforeSend,
    draftCommand,
  } = props;

  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [composerError, setComposerError] = useState<string | null>(null);

  const [agentsList, setAgentsList] = useState<AgentOption[]>([
    { id: "plan", name: "Plan" },
    { id: "build", name: "Build" },
  ]);
  const [providers, setProviders] = useState<ModelProvider[]>([]);
  // Default sesi baru selalu Read Only (ADR-015); sesi aktif menimpanya
  // lewat sinkronisasi sessionAgent di bawah.
  const [selectedAgent, setSelectedAgent] = useState<string>("plan");
  const [selectedModel, setSelectedModel] = useState<ModelRef | null>(() => {
    const saved = localStorage.getItem(LS_MODEL);
    return saved ? parseModelValue(saved) : null;
  });
  const [selectedVariant, setSelectedVariant] = useState<string | null>(
    () => localStorage.getItem(LS_VARIANT),
  );

  const [contextUsage, setContextUsage] = useState<ContextUsage | null>(null);

  const sessionIDRef = useRef<string | null>(sessionID);
  sessionIDRef.current = sessionID;
  const workspaceDirRef = useRef<string | null>(selectedWorkspace?.path ?? null);
  workspaceDirRef.current = selectedWorkspace?.path ?? null;
  const busyRef = useRef(false);
  busyRef.current = isBusy;
  const sendingRef = useRef(false);
  const draftRef = useRef("");
  draftRef.current = draft;
  const attachmentsRef = useRef<Attachment[]>([]);
  attachmentsRef.current = attachments;
  const attachSeqRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const localInputHandleRef = useRef<ChatComposerInputHandle | null>(null);
  const inputHandleRef = externalInputHandleRef ?? localInputHandleRef;
  const mentionPathsRef = useRef<Set<string>>(new Set());
  const fileCacheRef = useRef<Map<string, WorkspaceFile>>(new Map());
  const contextSeqRef = useRef(0);
  const syncedSessionRef = useRef<string | null>(null);
  const loadedRef = useRef({ agents: false, models: false });
  const refreshContext = useCallback(async () => {
    const sid = sessionIDRef.current;
    if (!sid) {
      contextSeqRef.current++;
      setContextUsage(null);
      return;
    }
    const seq = ++contextSeqRef.current;
    try {
      const data = await fetchContext(sid);
      if (seq === contextSeqRef.current && sid === sessionIDRef.current) {
        setContextUsage(data);
      }
    } catch {
      if (seq === contextSeqRef.current && sid === sessionIDRef.current) {
        setContextUsage(null);
      }
    }
  }, []);

  /* ---------- helpers picker ---------- */

  const findModelEntry = useCallback(
    (ref: ModelRef | null, list: ModelProvider[] = providers) => {
      if (!ref) return null;
      return (
        list
          .find((p) => p.providerID === ref.providerID)
          ?.models.find((m) => m.id === ref.id) ?? null
      );
    },
    [providers],
  );

  const modelRefFor = useCallback(
    (model: ModelRef | null, variant: string | null): ModelRef | undefined => {
      if (!model) return undefined;
      const ref: ModelRef = { providerID: model.providerID, id: model.id };
      if (variant) ref.variant = variant;
      return ref;
    },
    [],
  );

  const currentModelRef = useCallback(
    () => modelRefFor(selectedModel, selectedVariant),
    [modelRefFor, selectedModel, selectedVariant],
  );

  const applyToSession = useCallback(
    async (run: () => Promise<unknown>, label: string) => {
      const sid = sessionIDRef.current;
      if (!sid || busyRef.current) return false;
      try {
        await run();
        setComposerError(null);
        void refreshContext();
        return true;
      } catch (err) {
        setComposerError(`Gagal mengganti ${label}: ${errorMessage(err)}`);
        return false;
      }
    },
    [refreshContext],
  );

  const selectAgent = useCallback(
    (id: string) => {
      if (!agentsList.some((a) => a.id === id)) return;
      const prevSelectedAgent = selectedAgent;
      setSelectedAgent(id);
      const sid = sessionIDRef.current;
      if (sid && !busyRef.current) {
        void applyToSession(() => setSessionAgent(sid, id), "mode agent").then((ok) => {
          if (!ok) {
            // Gagal di server: picker kembali ke pilihan lama (pesan error
            // sudah ditampilkan applyToSession).
            setSelectedAgent(prevSelectedAgent);
          }
        });
      }
    },
    [agentsList, applyToSession, selectedAgent],
  );

  const selectModel = useCallback(
    (model: ModelRef, list: ModelProvider[] = providers) => {
      const prevSelectedModel = selectedModel;
      const prevSelectedVariant = selectedVariant;
      setSelectedModel(model);
      localStorage.setItem(LS_MODEL, `${model.providerID}/${model.id}`);
      const variants =
        list
          .find((p) => p.providerID === model.providerID)
          ?.models.find((m) => m.id === model.id)?.variants ?? [];
      let variant = selectedVariant;
      if (variant && !variants.includes(variant)) {
        variant = null;
        setSelectedVariant(null);
        localStorage.removeItem(LS_VARIANT);
      }
      const sid = sessionIDRef.current;
      if (sid && !busyRef.current) {
        const ref = modelRefFor(model, variant);
        if (ref) {
          void applyToSession(() => setSessionModel(sid, ref), "model").then((ok) => {
            if (!ok) {
              setSelectedModel(prevSelectedModel);
              if (prevSelectedModel) {
                localStorage.setItem(LS_MODEL, `${prevSelectedModel.providerID}/${prevSelectedModel.id}`);
              } else {
                localStorage.removeItem(LS_MODEL);
              }
              setSelectedVariant(prevSelectedVariant);
              if (prevSelectedVariant) localStorage.setItem(LS_VARIANT, prevSelectedVariant);
              else localStorage.removeItem(LS_VARIANT);
            }
          });
        }
      }
    },
    [applyToSession, modelRefFor, providers, selectedModel, selectedVariant],
  );

  const selectVariant = useCallback(
    (variant: string | null) => {
      const prevSelectedVariant = selectedVariant;
      setSelectedVariant(variant);
      if (variant) localStorage.setItem(LS_VARIANT, variant);
      else localStorage.removeItem(LS_VARIANT);
      const sid = sessionIDRef.current;
      if (sid && !busyRef.current && selectedModel) {
        const ref = modelRefFor(selectedModel, variant);
        if (ref) {
          void applyToSession(() => setSessionModel(sid, ref), "tingkat thinking").then((ok) => {
            if (!ok) {
              setSelectedVariant(prevSelectedVariant);
              if (prevSelectedVariant) localStorage.setItem(LS_VARIANT, prevSelectedVariant);
              else localStorage.removeItem(LS_VARIANT);
            }
          });
        }
      }
    },
    [applyToSession, modelRefFor, selectedModel, selectedVariant],
  );

  /* ---------- muat katalog agent/model ---------- */

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [agentsResult, modelsResult] = await Promise.allSettled([
        fetchAgents(),
        fetchModels(),
      ]);
      if (cancelled) return;

      if (agentsResult.status === "fulfilled") {
        const data = agentsResult.value;
        loadedRef.current.agents = true;
        if (Array.isArray(data) && data.length) {
          setAgentsList(data);
          // Default sesi baru selalu Read Only bila tersedia (ADR-015) —
          // pilihan lama tidak diwariskan dari localStorage. Sesi aktif
          // menimpanya lewat efek sinkronisasi sessionAgent.
          setSelectedAgent((prev) =>
            data.some((a) => a.id === "plan")
              ? "plan"
              : data.some((a) => a.id === prev)
                ? prev
                : (data[0]?.id ?? "plan"),
          );
        } else {
          setSelectedAgent((prev) =>
            [{ id: "plan", name: "Plan" }, { id: "build", name: "Build" }].some(
              (a) => a.id === prev,
            )
              ? prev
              : "plan",
          );
        }
      }

      if (modelsResult.status === "fulfilled") {
        const data = modelsResult.value;
        loadedRef.current.models = true;
        setProviders(data);
        const exists = (ref: ModelRef | null) =>
          !!ref &&
          data.some(
            (p) =>
              p.providerID === ref.providerID &&
              p.models.some((m) => m.id === ref.id),
          );
        let chosen: ModelRef | null = null;
        setSelectedModel((prev) => {
          if (exists(prev)) {
            chosen = prev;
            return prev;
          }
          const savedRaw = localStorage.getItem(LS_MODEL);
          const saved = savedRaw ? parseModelValue(savedRaw) : null;
          if (exists(saved)) {
            chosen = saved;
            return saved;
          }
          const first = data[0]?.models?.[0];
          chosen = first
            ? { providerID: data[0].providerID, id: first.id }
            : null;
          return chosen;
        });
        const savedVariant = localStorage.getItem(LS_VARIANT);
        const variantsFor = (ref: ModelRef | null) =>
          ref
            ? (data
                .find((p) => p.providerID === ref.providerID)
                ?.models.find((m) => m.id === ref.id)?.variants ?? [])
            : [];
        setSelectedVariant(
          savedVariant && variantsFor(chosen).includes(savedVariant)
            ? savedVariant
            : null,
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* ---------- sinkronkan picker dari sesi aktif (perilaku lama) ---------- */

  useEffect(() => {
    if (!sessionID) return;
    if (!loadedRef.current.agents || !loadedRef.current.models) return;
    if (syncedSessionRef.current === sessionID) return;
    syncedSessionRef.current = sessionID;

    if (
      typeof sessionAgent === "string" &&
      agentsList.some((a) => a.id === sessionAgent)
    ) {
      setSelectedAgent(sessionAgent);
    }
    if (
      sessionModel !== null &&
      typeof sessionModel === "object" &&
      "providerID" in sessionModel &&
      "id" in sessionModel
    ) {
      const ref = sessionModel as { providerID: unknown; id: unknown; variant?: unknown };
      if (typeof ref.providerID === "string" && typeof ref.id === "string") {
        const model: ModelRef = { providerID: ref.providerID, id: ref.id };
        setSelectedModel(model);
        let variant =
          typeof ref.variant === "string" && ref.variant ? ref.variant : null;
        const variants =
          providers
            .find((p) => p.providerID === model.providerID)
            ?.models.find((m) => m.id === model.id)?.variants ?? [];
        if (variant && providers.length && !variants.includes(variant)) {
          variant = null;
        }
        setSelectedVariant(variant);
      }
    }
  }, [sessionID, sessionAgent, sessionModel, agentsList, providers]);

  /* ---------- pergantian sesi: bersihkan lampiran/mention + context (teks draft dipertahankan seperti lama) ---------- */

  const prevSessionRef = useRef<string | null>(sessionID);
  useEffect(() => {
    if (prevSessionRef.current === sessionID) return;
    prevSessionRef.current = sessionID;
    syncedSessionRef.current = null;
    setAttachments([]);
    attachmentsRef.current = [];
    mentionPathsRef.current = new Set();
    setContextUsage(null);
    // Chat baru (sessionID → null) selalu mulai dari Read Only (ADR-015).
    // Memilih Full Access di layar kosong ini tetap dihormati untuk sesi
    // yang dibuat darinya; reset berikutnya terjadi di Chat baru lagi.
    if (!sessionID && agentsList.some((a) => a.id === "plan")) {
      setSelectedAgent("plan");
    }
    if (sessionID) void refreshContext();
  }, [sessionID, refreshContext, agentsList]);

  /* ---------- draft dari revert: prompt kembali saat stage, kosong saat clear ---------- */

  const draftCommandSeqRef = useRef(0);
  useEffect(() => {
    if (!draftCommand || draftCommand.seq === draftCommandSeqRef.current) return;
    draftCommandSeqRef.current = draftCommand.seq;
    if (draftCommand.type === "setIfEmpty") {
      if (!draftRef.current.trim()) setDraft(draftCommand.text);
      inputHandleRef.current?.focus();
    } else if (draftRef.current.trim() === draftCommand.text.trim()) {
      setDraft("");
    }
  }, [draftCommand, inputHandleRef]);

  /* ---------- refresh context saat run selesai (busy→idle), seperti transisi SSE lama ---------- */

  const prevBusyRef = useRef(isBusy);
  useEffect(() => {
    const wasBusy = prevBusyRef.current;
    prevBusyRef.current = isBusy;
    if (wasBusy && !isBusy) void refreshContext();
  }, [isBusy, refreshContext]);

  /* ---------- lampiran ---------- */

  const addFiles = useCallback(async (files: File[] | FileList | null | undefined) => {
    if (!files?.length) return;
    const next = [...attachmentsRef.current];
    for (const file of Array.from(files)) {
      if (!file) continue;
      if (next.length >= MAX_ATTACHMENTS) {
        setComposerError("Maksimal 10 lampiran per pesan.");
        break;
      }
      if (file.size > MAX_ATTACH_BYTES) {
        setComposerError(
          `File ${file.name} terlalu besar — maksimal ${fmtSize(MAX_ATTACH_BYTES)} per file.`,
        );
        continue;
      }
      try {
        const uri = await readAsDataUrl(file);
        next.push({
          id: ++attachSeqRef.current,
          name: file.name,
          mime: file.type || "",
          size: file.size,
          uri,
        });
      } catch {
        setComposerError(`Gagal membaca file ${file.name}`);
      }
    }
    attachmentsRef.current = next;
    setAttachments(next);
  }, []);

  const removeAttachment = useCallback((id: number) => {
    const next = attachmentsRef.current.filter((a) => a.id !== id);
    attachmentsRef.current = next;
    setAttachments(next);
  }, []);

  /* ---------- @mention file workspace ---------- */

  const fileSearchSourceRef = useRef<SearchSource<FileSearchItem> | null>(null);
  if (!fileSearchSourceRef.current) {
    let controller: AbortController | null = null;
    const load = async (q: string): Promise<FileSearchItem[]> => {
      controller?.abort();
      controller = new AbortController();
      try {
        const files = await fetchWorkspaceFiles({
          q,
          sessionID: sessionIDRef.current,
          dir: workspaceDirRef.current,
          signal: controller.signal,
        });
        return files.slice(0, 10).map((f) => {
          fileCacheRef.current.set(f.path, f);
          return { id: f.path, label: f.path, auxiliaryData: f };
        });
      } catch {
        return [];
      }
    };
    fileSearchSourceRef.current = {
      search: (query) => load(query),
      bootstrap: () => load(""),
      cancel: () => controller?.abort(),
    };
  }

  const mentionTrigger = useMemo<ChatComposerTrigger>(
    () => ({
      character: "@",
      searchSource: fileSearchSourceRef.current!,
      menuLabel: "File workspace",
      emptySearchText: "Tidak ada file yang cocok",
      renderItem: (item) => (
        <TypeaheadItem item={item} description="file" />
      ),
      onSelect: (item) => {
        const file = (item.auxiliaryData as WorkspaceFile | undefined) ?? null;
        const path = file?.path ?? item.id;
        if (file) fileCacheRef.current.set(file.path, file);
        mentionPathsRef.current.add(path);
        return { value: `@${path}`, label: path, variant: "blue" as const };
      },
      deserialize: (serialized) => {
        if (!serialized.startsWith("@")) return null;
        const path = serialized.slice(1);
        if (!mentionPathsRef.current.has(path) || !fileCacheRef.current.has(path)) {
          return null;
        }
        return { value: serialized, label: path, variant: "blue" as const };
      },
    }),
    [],
  );

  /* ---------- kirim ---------- */

  const ensureSession = useCallback(async (): Promise<string> => {
    const existing = sessionIDRef.current;
    if (existing) return existing;
    const created = await createSession({
      model: currentModelRef() ?? undefined,
      agent: selectedAgent,
      directory: selectedWorkspace?.path ?? undefined,
    });
    onSessionCreated(created.sessionID, created.directory);
    sessionIDRef.current = created.sessionID;
    return created.sessionID;
  }, [currentModelRef, onSessionCreated, selectedAgent, selectedWorkspace]);

  const buildPromptFiles = useCallback(
    (
      text: string,
      savedAttachments: Attachment[],
    ): { files: PromptFile[]; meta: AttachMeta[] } => {
      const files: PromptFile[] = savedAttachments.map((a) => ({
        uri: a.uri,
        name: a.name,
        source: { type: "inline" as const },
      }));
      const meta: AttachMeta[] = savedAttachments.map((a) => ({
        name: a.name,
        mime: a.mime,
        uri: a.uri,
      }));
      for (const m of collectMentions(text, mentionPathsRef.current)) {
        const file = fileCacheRef.current.get(m.path);
        const name = file?.name ?? m.path.split("/").pop() ?? m.path;
        files.push({
          path: m.path,
          name,
          mention: { start: m.start, end: m.end, text: m.text },
        });
        meta.push({ name, mentionText: m.text });
      }
      return { files, meta };
    },
    [],
  );

  const handleSubmit = useCallback(
    (serialized: string) => {
      if (sendingRef.current) return;
      const text = serialized.trim();
      const savedAttachments = [...attachmentsRef.current];
      if (!text && !savedAttachments.length) return;

      const { files, meta } = buildPromptFiles(text, savedAttachments);
      const savedDraft = serialized;
      const savedMentions = new Set(mentionPathsRef.current);
      const delivery = busyRef.current ? ("queue" as const) : undefined;

      setDraft("");
      attachmentsRef.current = [];
      setAttachments([]);
      mentionPathsRef.current = new Set();
      setComposerError(null);
      sendingRef.current = true;

      void (async () => {
        let optimisticKey: string | null = null;
        try {
          // Kirim prompt baru saat rollback masih staged = mengunci rollback itu (perilaku lama).
          if (hasStagedRevert && onCommitStagedRevertBeforeSend) {
            try {
              await onCommitStagedRevertBeforeSend();
            } catch (err) {
              throw new Error(
                `Gagal mengunci revert sebelum mengirim: ${errorMessage(err)}`,
              );
            }
          }
          const sid = await ensureSession();
          // Bubble user langsung tampil (perilaku lama); saat busy pesan masuk
          // antrean dan chip-nya tampil sampai delivered menjadi bubble biasa.
          if (!delivery) {
            optimisticKey = onOptimisticUserMessage?.(text, meta, sid) ?? null;
          }
          const posted = await sendPrompt({
            sessionID: sid,
            text,
            ...(files.length ? { files } : {}),
            ...(delivery ? { delivery } : {}),
          });
          if (optimisticKey) {
            onConfirmOptimisticUserMessage?.(optimisticKey, posted.messageID);
          }
          if (delivery) {
            const qid = posted.inboxID ?? posted.messageID;
            if (qid) onEnqueueQueuedItem?.({ id: qid, text, files: meta });
          }
        } catch (err) {
          if (optimisticKey) onRemoveOptimisticUserMessage?.(optimisticKey);
          const msg = errorMessage(err);
          setComposerError(
            msg.startsWith("Gagal mengunci revert") ? msg : `Gagal mengirim: ${msg}`,
          );
          // Balikin isi composer biar bisa dikirim ulang — kecuali user sudah ngetik pesan baru.
          if (!draftRef.current) {
            setDraft(savedDraft);
            attachmentsRef.current = savedAttachments;
            setAttachments(savedAttachments);
            mentionPathsRef.current = savedMentions;
          }
        } finally {
          sendingRef.current = false;
        }
      })();
    },
    [
      buildPromptFiles,
      ensureSession,
      hasStagedRevert,
      onCommitStagedRevertBeforeSend,
      onConfirmOptimisticUserMessage,
      onEnqueueQueuedItem,
      onOptimisticUserMessage,
      onRemoveOptimisticUserMessage,
    ],
  );

  const handleStop = useCallback(() => {
    const sid = sessionIDRef.current;
    if (!sid) return;
    void abortSession(sid).catch((err) => {
      setComposerError(`Gagal menghentikan run: ${errorMessage(err)}`);
    });
  }, []);

  /* ---------- label picker ---------- */

  const agentLabel =
    MODE_LABELS[selectedAgent] ??
    agentsList.find((a) => a.id === selectedAgent)?.name ??
    titleCase(selectedAgent);
  const selectedEntry = findModelEntry(selectedModel);
  const selectedVariants = selectedEntry?.variants ?? [];
  const variantLabel = selectedVariant ? titleCase(selectedVariant) : "Default";

  const derived = contextDerived(contextUsage);
  const percentText = derived ? fmtContextPercent(derived.percent) : "—";
  const contextTooltip = derived
    ? derived.percent === null
      ? `Context window: ~${fmtTokens(derived.used)} token terpakai`
      : `Context window: ${fmtContextPercent(derived.percent)} (~${fmtTokens(derived.used)} / ${fmtTokens(derived.limit)})`
    : "Context window";

  const workspaceItems: DropdownMenuOption[] = [
    ...workspaces.map((w) => ({
      id: w.path,
      label: w.name || w.path,
      description: w.path,
      endContent:
        w.exists === false ? <Badge label="missing" variant="warning" /> : undefined,
      onClick: () => onSelectWorkspace(w.path),
    })),
    { type: "divider" as const },
    {
      label: "Tambah workspace…",
      onClick: () => onOpenAddWorkspaceForm(),
    },
  ];

  const placeholder = isBusy
    ? "Agent sedang jalan — pesanmu masuk antrean… (Enter kirim)"
    : "Tulis instruksi… (Enter kirim, Shift+Enter baris baru)";

  return (
    <>
      <VStack gap={2}>
        {!sessionID && (
          <HStack gap={2} vAlign="center" wrap="wrap">
            <DropdownMenu
              button={{
                label: selectedWorkspace?.name ?? "Pilih workspace",
                variant: "secondary",
                size: "sm",
                icon: <Icon icon={FolderIcon} />,
                children: selectedWorkspace?.name ?? "Pilih workspace",
              }}
              placement="above"
              menuWidth={340}
              items={workspaceItems}
            />
            <Text type="supporting" color="secondary">
              chat baru akan dibuat di folder ini
              {selectedWorkspace ? ` — ${selectedWorkspace.path}` : ""}
            </Text>
          </HStack>
        )}
        {queuedItems.length > 0 && (
          <HStack gap={1.5} vAlign="center" wrap="wrap">
            <Badge label="Antre" variant="warning" />
            {queuedItems.map((item) => {
              const label =
                item.text ||
                (item.files.length
                  ? `(lampiran: ${item.files
                      .map((f) => f.mentionText || f.name || "file")
                      .join(", ")})`
                  : "(pesan tertunda)");
              return (
                <Token
                  key={item.id}
                  label={label}
                  size="sm"
                  description={`${label} — klik × untuk membatalkan pesan tertunda`}
                  onRemove={() => onCancelQueuedItem?.(item.id)}
                />
              );
            })}
          </HStack>
        )}
        <ChatComposer
          value={draft}
          onChange={setDraft}
          onSubmit={handleSubmit}
          onStop={handleStop}
          isStopShown={isBusy}
          placeholder={placeholder}
          status={
            composerError ? { type: "error", message: composerError } : undefined
          }
          drawer={
            attachments.length > 0 ? (
              <ChatComposerDrawer count={attachments.length} label="Lampiran">
                {attachments.map((a) => (
                  <Token
                    key={a.id}
                    label={a.name}
                    size="sm"
                    description={`${a.name} (${fmtSize(a.size)})`}
                    onRemove={() => removeAttachment(a.id)}
                  />
                ))}
              </ChatComposerDrawer>
            ) : undefined
          }
          headerActions={
            <IconButton
              label="Lampirkan file"
              tooltip="Lampirkan file (bisa juga drag & drop ke composer atau paste)"
              icon={<Icon icon={PlusIcon} />}
              variant="ghost"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            />
          }
          headerContext={
            <Popover
              label="Context window"
              placement="above"
              alignment="end"
              width={320}
              isEnabled={!!sessionID}
              onOpenChange={(isOpen) => {
                if (isOpen) void refreshContext();
              }}
              content={
                derived ? (
                  <VStack gap={3}>
                    <HStack justify="between" vAlign="center">
                      <Text weight="semibold">
                        {derived.percent === null
                          ? "Konteks terpakai"
                          : `${fmtContextPercent(derived.percent)} konteks terpakai`}
                      </Text>
                      <Text type="supporting" color="secondary">
                        {derived.limit > 0
                          ? `~${fmtTokens(derived.used)} / ${fmtTokens(derived.limit)}`
                          : `~${fmtTokens(derived.used)}`}
                      </Text>
                    </HStack>
                    <ProgressBar
                      label="Context window"
                      value={derived.percent ?? 0}
                      isLabelHidden
                      variant={
                        derived.percent !== null && derived.percent >= 85
                          ? "error"
                          : derived.percent !== null && derived.percent >= 70
                            ? "warning"
                            : "accent"
                      }
                    />
                    <VStack gap={1.5}>
                      {derived.rows.map((row) => (
                        <HStack key={row.label} justify="between" vAlign="center">
                          <Text type="supporting">{row.label}</Text>
                          <Text type="supporting" color="secondary">
                            ~{fmtTokens(row.tokens)}
                          </Text>
                        </HStack>
                      ))}
                    </VStack>
                    {derived.notes.length > 0 && (
                      <Text type="supporting" color="secondary">
                        {derived.notes.join(" · ")}
                      </Text>
                    )}
                  </VStack>
                ) : (
                  <Text type="supporting" color="secondary">
                    {sessionID
                      ? "Data context belum tersedia."
                      : "Kirim satu pesan dulu untuk melihat context window."}
                  </Text>
                )
              }
            >
              <Button
                label={percentText}
                variant="ghost"
                size="sm"
                icon={<ContextRingIcon percent={derived?.percent ?? null} />}
                isDisabled={!sessionID}
                tooltip={contextTooltip}
              />
            </Popover>
          }
          input={
            <ChatComposerInput
              handleRef={inputHandleRef}
              value={draft}
              onChange={setDraft}
              placeholder={placeholder}
              label="Pesan baru"
              triggers={[mentionTrigger]}
              pasteAsToken={false}
              hasHistory={false}
              onFiles={(files) => {
                void addFiles(files);
              }}
            />
          }
          footerActions={
            <HStack gap={1} vAlign="center" wrap="wrap">
              <Selector
                label="Mode"
                isLabelHidden
                variant="ghost"
                size="sm"
                startIcon={
                  selectedAgent === "plan" ? (
                    <Icon icon={ShieldCheckIcon} />
                  ) : selectedAgent === "build" ? (
                    <Icon icon={ShieldAlertIcon} />
                  ) : undefined
                }
                placeholder={agentLabel}
                options={[...agentsList]
                  .sort((a, b) => modeRank(a.id) - modeRank(b.id))
                  .map((a) => ({
                    value: a.id,
                    label: modeLabel(a),
                    ...(MODE_DESCRIPTIONS[a.id]
                      ? { description: MODE_DESCRIPTIONS[a.id] }
                      : {}),
                    ...(a.id === "plan"
                      ? { icon: <Icon icon={ShieldCheckIcon} /> }
                      : a.id === "build"
                        ? { icon: <Icon icon={ShieldAlertIcon} /> }
                        : {}),
                  }))}
                value={selectedAgent}
                onChange={(value) => {
                  if (value) selectAgent(value);
                }}
                isDisabled={isBusy}
              />
              <Selector
                label="Model"
                isLabelHidden
                variant="ghost"
                size="sm"
                placeholder="Model…"
                hasSearch
                searchPlaceholder="Cari model…"
                emptySearchText="Tidak ada model yang cocok"
                options={providers.map((p) => ({
                  type: "section" as const,
                  title: p.name,
                  options: p.models.map((m) => ({
                    value: `${p.providerID}/${m.id}`,
                    label: m.name,
                  })),
                }))}
                value={
                  selectedModel
                    ? `${selectedModel.providerID}/${selectedModel.id}`
                    : null
                }
                onChange={(value) => {
                  if (!value) return;
                  const ref = parseModelValue(value);
                  if (ref) selectModel(ref);
                }}
                isDisabled={isBusy}
              />
              <Selector
                label="Tingkat thinking"
                isLabelHidden
                variant="ghost"
                size="sm"
                placeholder={variantLabel}
                options={[
                  { value: "__default__", label: "Default" },
                  ...selectedVariants.map((v) => ({
                    value: v,
                    label: titleCase(v),
                  })),
                ]}
                value={selectedVariant ?? "__default__"}
                onChange={(value) => {
                  if (value === null) return;
                  selectVariant(value === "__default__" ? null : value);
                }}
                isDisabled={isBusy}
              />
            </HStack>
          }
        />
      </VStack>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          void addFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );
}
