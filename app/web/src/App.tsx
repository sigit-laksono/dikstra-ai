import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { AppShell } from "@astryxdesign/core/AppShell";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import {
  ChatLayoutScrollButton,
  useChatStreamScroll,
  type ChatComposerInputHandle,
} from "@astryxdesign/core/Chat";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { useContainerReveal, useMediaQuery } from "@astryxdesign/core/hooks";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import {
  SideNav,
  SideNavHeading,
  SideNavItem,
  SideNavSection,
} from "@astryxdesign/core/SideNav";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, Stack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Theme, defineTheme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { TopNav } from "@astryxdesign/core/TopNav";
import Composer from "./Composer.tsx";
import SettingsPage from "./SettingsPage.tsx";
import { ThreadView, useThread } from "./Thread.tsx";
import {
  addWorkspace,
  deleteSession,
  fetchDiff,
  fetchPermissions,
  fetchSessionActive,
  fetchSessions,
  fetchWorkspaces,
  pickWorkspaceFolder,
  removeWorkspace,
  setSessionArchived,
} from "./api.ts";
import type { DiffFile, SessionSummary, Workspace } from "./api.ts";
import {
  ArchiveIcon,
  DiffIcon,
  FolderIcon,
  GearIcon,
  MoonIcon,
  PanelLeftIcon,
  PlusIcon,
  RestoreIcon,
  SunIcon,
  TrashIcon,
} from "./icons.tsx";

// Key localStorage sama persis dengan UI lama supaya sesi/workspace terakhir
// pengguna terbawa saat berganti UI (server yang sama, origin yang sama).
const LS_SESSION = "dikstra.session";
const LS_WORKSPACE = "dikstra.workspace";
const LS_SIDEBAR_HIDDEN = "dikstra.sidebar-hidden";
const LS_THINKING = "dikstra.thinking";
const LS_MARKDOWN = "dikstra.markdown";

// Heading sidebar diperbesar khusus di subtree ini: token text-large
// bawaan (17px) terasa kecil di samping logo. Nested Theme menimpa
// token hanya untuk heading, tidak mengubah skala teks lain
// (Collapsible, EmptyState, dll. tetap memakai token bawaan).
const headingTheme = defineTheme({
  name: "dikstra-heading",
  extends: neutralTheme,
  tokens: {
    "--text-large-size": "1.375rem",
    "--text-large-leading": "1.75rem",
  },
});

type BannerState = { status: "success" | "warning" | "error"; message: string };

function diffTotals(files: DiffFile[]) {
  let additions = 0;
  let deletions = 0;
  for (const f of files) {
    additions += Number(f?.additions) || 0;
    deletions += Number(f?.deletions) || 0;
  }
  return { additions, deletions };
}

function DiffFileRow({ file }: { file: DiffFile }) {
  const [isOpen, setIsOpen] = useState(false);
  const status = file.status || "modified";
  const letter = status === "added" ? "A" : status === "deleted" ? "D" : "M";
  const variant =
    status === "added" ? "success" : status === "deleted" ? "error" : "warning";
  const rawPatch = file.patch ?? "";
  const patch =
    rawPatch.length > 50000 ? `${rawPatch.slice(0, 50000)}\n… (dipotong)` : rawPatch;
  return (
    <Collapsible
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      trigger={
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Badge label={letter} variant={variant} />
          <Text type="supporting">{file.file || "?"}</Text>
          <Text type="supporting" color="secondary">
            {`+${Number(file.additions) || 0} −${Number(file.deletions) || 0}${
              file.more ? " (patch dipotong)" : ""
            }`}
          </Text>
        </HStack>
      }
    >
      <CodeBlock
        code={patch || "(patch kosong)"}
        language="diff"
        size="sm"
        hasCopyButton={false}
        hasLanguageLabel={false}
        isWrapped
      />
    </Collapsible>
  );
}

type SessionGroup = {
  key: string;
  ws: Workspace | null;
  name: string;
  items: SessionSummary[];
};

function normalizeDirKey(p: string | null | undefined): string {
  return typeof p === "string"
    ? p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()
    : "";
}

function sessionTitle(s: SessionSummary): string {
  return s.title?.trim() || "Tanpa judul";
}

function basenameOf(dir: string): string {
  return dir.split(/[\\/]/).filter(Boolean).pop() || "Default workspace";
}

function relativeTime(ms: number): string {
  const diff = Date.now() - ms;
  const min = Math.floor(diff / 60000);
  if (min < 1) return "baru saja";
  if (min < 60) return `${min} mnt lalu`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} jam lalu`;
  return `${Math.floor(h / 24)} hari lalu`;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function SessionNavItem({
  session,
  isArchived,
  isSelected,
  isBusy,
  isRunning,
  hasPendingPermission,
  onOpen,
  onToggleArchived,
  onRequestDelete,
}: {
  session: SessionSummary;
  isArchived: boolean;
  isSelected: boolean;
  isBusy: boolean;
  isRunning: boolean;
  hasPendingPermission: boolean;
  onOpen: (session: SessionSummary) => void;
  onToggleArchived: (session: SessionSummary, archived: boolean) => void;
  onRequestDelete: (session: SessionSummary) => void;
}) {
  // Aksi baris tetap terpasang & bisa di-Tab, muncul saat hover/fokus baris
  // (pola resmi Astryx untuk nav item).
  const { getContainerProps, getContentRevealProps } = useContainerReveal();
  const title = sessionTitle(session);

  return (
    <Stack {...getContainerProps({})}>
      <SideNavItem
        label={title}
        size="sm"
        isSelected={isSelected}
        onClick={() => onOpen(session)}
        endContent={
          <HStack gap={1} vAlign="center">
            {isRunning ? <Spinner size="sm" aria-label="Sedang berjalan" /> : null}
            {hasPendingPermission ? <Badge label="izin" variant="warning" /> : null}
            <Text type="supporting" color="secondary">
              {isArchived ? "diarsipkan" : relativeTime(session.updated)}
            </Text>
          </HStack>
        }
        actions={
          <span {...getContentRevealProps()}>
            <HStack gap={0.5}>
              <IconButton
                label={
                  isArchived
                    ? `Pulihkan sesi "${title}"`
                    : `Arsipkan sesi "${title}"`
                }
                tooltip={isArchived ? "Pulihkan sesi" : "Arsipkan sesi"}
                icon={<Icon icon={isArchived ? RestoreIcon : ArchiveIcon} />}
                variant="ghost"
                size="sm"
                isLoading={isBusy}
                onClick={() => onToggleArchived(session, !isArchived)}
              />
              <IconButton
                label={`Hapus sesi "${title}"`}
                tooltip="Hapus sesi"
                icon={<Icon icon={TrashIcon} />}
                variant="ghost"
                size="sm"
                isLoading={isBusy}
                onClick={() => onRequestDelete(session)}
              />
            </HStack>
          </span>
        }
      />
    </Stack>
  );
}

function WorkspaceGroupItem({
  group,
  isSelected,
  isCollapsed,
  onCollapsedChange,
  onClick,
  onRequestRemove,
  children,
}: {
  group: SessionGroup;
  isSelected: boolean;
  isCollapsed: boolean;
  onCollapsedChange: (isCollapsed: boolean) => void;
  onClick: () => void;
  onRequestRemove: (ws: Workspace) => void;
  children?: ReactNode;
}) {
  const { getContainerProps, getContentRevealProps } = useContainerReveal();
  const ws = group.ws;
  const name = group.name;
  return (
    <Stack {...getContainerProps({})}>
      <SideNavItem
        label={name}
        icon={FolderIcon}
        isSelected={isSelected}
        onClick={onClick}
        endContent={
          ws && ws.exists === false ? <Badge label="missing" variant="warning" /> : undefined
        }
        actions={
          ws && !ws.isDefault ? (
            <span {...getContentRevealProps()}>
              <IconButton
                label={`Hapus workspace "${name}"`}
                tooltip="Hapus workspace"
                icon={<Icon icon={TrashIcon} />}
                variant="ghost"
                size="sm"
                onClick={() => onRequestRemove(ws)}
              />
            </span>
          ) : undefined
        }
        collapsible={
          group.items.length > 0
            ? { isCollapsed, onCollapsedChange }
            : false
        }
      >
        {children}
      </SideNavItem>
    </Stack>
  );
}

export default function App({
  themeMode,
  onToggleThemeMode,
}: {
  themeMode: "light" | "dark";
  onToggleThemeMode: () => void;
}) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [archivedSessions, setArchivedSessions] = useState<SessionSummary[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [selectedWorkspace, setSelectedWorkspace] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(new Set());
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [busySessionId, setBusySessionId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SessionSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [pendingRemoveWs, setPendingRemoveWs] = useState<Workspace | null>(null);
  const [isRemovingWs, setIsRemovingWs] = useState(false);
  const [composerBusy, setComposerBusy] = useState(false);
  const [changesOpen, setChangesOpen] = useState(false);
  // Halaman Pengaturan penuh ala Preferences (milestone 17, ADR-017)
  // menggantikan shell utama saat dibuka. Preferensi tampilan thread
  // (milestone 16) tetap dibaca dari localStorage dan diterapkan ke
  // ThreadView; permukaan pengaturnya menyusul di halamannya sendiri.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showThinking] = useState(() => localStorage.getItem(LS_THINKING) !== "0");
  const [markdownMode] = useState<"rendered" | "source">(() =>
    localStorage.getItem(LS_MARKDOWN) === "source" ? "source" : "rendered",
  );
  // Sidebar di layar lebar bisa disembunyikan penuh; pilihan terakhir
  // dipulihkan dari localStorage. Di bawah breakpoint md AppShell,
  // sidebar selalu tampil sebagai isi drawer mobile.
  const [sidebarHidden, setSidebarHidden] = useState(
    () => localStorage.getItem(LS_SIDEBAR_HIDDEN) === "1",
  );
  useEffect(() => {
    localStorage.setItem(LS_SIDEBAR_HIDDEN, sidebarHidden ? "1" : "0");
  }, [sidebarHidden]);
  // Breakpoint md default AppShell adalah 768px (lebar yang sama sudah
  // termasuk layout lebar), jadi desktop berarti min-width 768px.
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const [diffFiles, setDiffFiles] = useState<DiffFile[]>([]);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [revertAction, setRevertAction] = useState<"commit" | "clear" | null>(null);
  const [draftCommand, setDraftCommand] = useState<{
    seq: number;
    type: "setIfEmpty" | "clearIfEquals";
    text: string;
  } | null>(null);
  const draftCommandSeqRef = useRef(0);
  const pushDraftCommand = useCallback(
    (type: "setIfEmpty" | "clearIfEquals", text: string) => {
      setDraftCommand({ seq: ++draftCommandSeqRef.current, type, text });
    },
    [],
  );

  // Scroll thread digerakkan useChatStreamScroll atas LayoutContent (container scroll-nya).
  const threadScrollRef = useRef<HTMLDivElement | null>(null);
  // Container scroll hanya ter-mount di layout sesi aktif; layout hero
  // chat baru tidak memasangnya. Hook diaktifkan mengikuti sesi supaya
  // effect listener-nya berjalan ulang saat container muncul, bukan
  // sekali di mount awal ketika ref masih kosong (kalau tidak, lock
  // tidak pernah terbuka dan thread selalu terseret ke bawah).
  const streamScroll = useChatStreamScroll({
    scrollRef: threadScrollRef,
    enabled: activeSessionId !== null,
  });
  const composerInputRef = useRef<ChatComposerInputHandle | null>(null);
  const activeSessionIdRef = useRef<string | null>(activeSessionId);
  activeSessionIdRef.current = activeSessionId;
  const sessionsRef = useRef(sessions);
  const archivedSessionsRef = useRef(archivedSessions);
  useEffect(() => {
    sessionsRef.current = sessions;
    archivedSessionsRef.current = archivedSessions;
  }, [sessions, archivedSessions]);

  const [wsFormOpen, setWsFormOpen] = useState(false);
  const [wsPath, setWsPath] = useState("");
  const [wsError, setWsError] = useState<string | null>(null);
  const [wsNote, setWsNote] = useState<string | null>(null);
  const [wsBusy, setWsBusy] = useState<"add" | "pick" | null>(null);

  // Indikator per sesi di sidebar (milestone 13): sesi yang agent-nya sedang
  // berjalan (spinner di belakang nama) dan sesi background yang menunggu
  // permission (badge "izin"). Diisi dari event stream sesi lain, busy sesi
  // aktif, dan pemulihan server pada muat awal/reconnect/ganti sesi.
  const [runningSessionIds, setRunningSessionIds] = useState<ReadonlySet<string>>(new Set());
  const [pendingPermissionSessionIds, setPendingPermissionSessionIds] =
    useState<ReadonlySet<string>>(new Set());

  const markSessionRunning = useCallback((sessionID: string, running: boolean) => {
    setRunningSessionIds((prev) => {
      if (prev.has(sessionID) === running) return prev;
      const next = new Set(prev);
      if (running) next.add(sessionID);
      else next.delete(sessionID);
      return next;
    });
  }, []);
  const markSessionPendingPermission = useCallback((sessionID: string, pending: boolean) => {
    setPendingPermissionSessionIds((prev) => {
      if (prev.has(sessionID) === pending) return prev;
      const next = new Set(prev);
      if (pending) next.add(sessionID);
      else next.delete(sessionID);
      return next;
    });
  }, []);

  // Pulihkan indikator yang hilang saat reload/reconnect dari server: status
  // aktif + permission pending per sesi. Kegagalan satu sesi tidak
  // menggagalkan yang lain dan tidak memunculkan banner — indikator adalah
  // turunan best-effort dari event stream, jalur utamanya tetap event.
  const refreshSessionIndicators = useCallback(
    async (sessionIDs: string[]) => {
      const unique = [...new Set(sessionIDs)];
      const results = await Promise.allSettled(
        unique.map(async (sessionID) => {
          const [activeRes, permRes] = await Promise.allSettled([
            fetchSessionActive(sessionID),
            fetchPermissions(sessionID),
          ]);
          return {
            sessionID,
            active: activeRes.status === "fulfilled" ? activeRes.value : null,
            pending:
              permRes.status === "fulfilled" ? permRes.value.length > 0 : null,
          };
        }),
      );
      for (const r of results) {
        if (r.status !== "fulfilled") continue;
        if (r.value.active !== null) markSessionRunning(r.value.sessionID, r.value.active);
        if (r.value.pending !== null) {
          // Permission sesi yang sedang tampil ditangani kartu approval di
          // thread-nya; badge sidebar hanya untuk sesi background.
          markSessionPendingPermission(
            r.value.sessionID,
            r.value.pending && r.value.sessionID !== activeSessionIdRef.current,
          );
        }
      }
    },
    [markSessionPendingPermission, markSessionRunning],
  );

  const reloadSessionsInFlightRef = useRef<Promise<{
    active: SessionSummary[];
    archived: SessionSummary[];
  }> | null>(null);
  const reloadSessions = useCallback(() => {
    // In-flight dedupe (milestone 12 task 3): pemicu bersamaan — klik Chat
    // baru, event daftar sesi, sesi baru dibuat — berbagi satu gelombang
    // aktif+arsip yang sedang berjalan, bukan menembak gelombang kedua.
    if (reloadSessionsInFlightRef.current) return reloadSessionsInFlightRef.current;
    const promise = (async () => {
      const [active, archived] = await Promise.all([
        fetchSessions(false),
        fetchSessions(true),
      ]);
      setSessions(active);
      setArchivedSessions(archived);
      if (archived.length === 0) setShowArchived(false);
      return { active, archived };
    })();
    reloadSessionsInFlightRef.current = promise;
    const clear = () => {
      if (reloadSessionsInFlightRef.current === promise) {
        reloadSessionsInFlightRef.current = null;
      }
    };
    promise.then(clear, clear);
    return promise;
  }, []);

  // Muat awal: workspace + sesi, lalu pulihkan sesi terakhir dari
  // localStorage (perilaku lama) dan sinkronkan pilihan workspace-nya.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [wsList, active, archived] = await Promise.all([
          fetchWorkspaces(),
          fetchSessions(false),
          fetchSessions(true),
        ]);
        if (cancelled) return;
        setWorkspaces(wsList);
        setSessions(active);
        setArchivedSessions(archived);
        void refreshSessionIndicators([
          ...active.map((s) => s.id),
          ...archived.map((s) => s.id),
        ]);

        const defaultWs = wsList.find((w) => w.isDefault) ?? wsList[0] ?? null;
        const savedWsPath = localStorage.getItem(LS_WORKSPACE);
        const savedWs = savedWsPath
          ? wsList.find((w) => normalizeDirKey(w.path) === normalizeDirKey(savedWsPath))
          : undefined;
        let initialSelected = savedWs?.path ?? defaultWs?.path ?? null;

        const savedSessionId = localStorage.getItem(LS_SESSION);
        // Sesi arsip yang terakhir aktif ikut dipulihkan (milestone 12 task 1),
        // bukan hanya daftar aktif.
        const savedArchived = savedSessionId
          ? archived.find((s) => s.id === savedSessionId)
          : undefined;
        const savedSession = savedSessionId
          ? (active.find((s) => s.id === savedSessionId) ?? savedArchived)
          : undefined;
        if (savedArchived) setShowArchived(true);
        if (savedSession) {
          setActiveSessionId(savedSession.id);
          const sessionWs = wsList.find(
            (w) => normalizeDirKey(w.path) === normalizeDirKey(savedSession.directory),
          );
          if (sessionWs) {
            initialSelected = sessionWs.path;
            localStorage.setItem(LS_WORKSPACE, sessionWs.path);
          }
        }
        setSelectedWorkspace(initialSelected);
      } catch (err) {
        if (!cancelled) {
          setBanner({
            status: "error",
            message: `Gagal memuat workspace/sesi: ${errorMessage(err)}`,
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshSessionIndicators]);

  const defaultWorkspace =
    workspaces.find((w) => w.isDefault) ?? workspaces[0] ?? null;
  const selectedWorkspaceView =
    (selectedWorkspace
      ? workspaces.find(
          (w) => normalizeDirKey(w.path) === normalizeDirKey(selectedWorkspace),
        )
      : undefined) ??
    defaultWorkspace;
  // Sesi arsip yang sedang dibuka juga tampil benar (judul, breadcrumb,
  // grup workspace mengikuti) — milestone 12 task 1.
  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ??
    archivedSessions.find((s) => s.id === activeSessionId) ??
    null;
  const crumb = activeSession ? sessionTitle(activeSession) : "Chat baru";
  // Breadcrumb TopNav: folder tempat sesi aktif tinggal. Judul sesi sendiri
  // sudah tampil sebagai H1 di thread, jadi TopNav tidak mengulanginya mentah.
  const activeWorkspaceName = activeSession
    ? workspaces.find(
        (w) => normalizeDirKey(w.path) === normalizeDirKey(activeSession.directory),
      )?.name || basenameOf(activeSession.directory)
    : null;
  // Sembunyikan sidebar hanya berlaku di desktop; mobile tetap memakai
  // drawer bawaan AppShell.
  const showSidebar = !isDesktop || !sidebarHidden;

  const groups = useMemo<SessionGroup[]>(() => {
    const byKey = new Map<string, SessionGroup>();
    const list: SessionGroup[] = [];
    for (const ws of workspaces) {
      const g: SessionGroup = {
        key: normalizeDirKey(ws.path),
        ws,
        name: ws.name || ws.path,
        items: [],
      };
      list.push(g);
      byKey.set(g.key, g);
    }
    for (const s of sessions) {
      const ws =
        workspaces.find(
          (w) => normalizeDirKey(w.path) === normalizeDirKey(s.directory),
        ) ?? null;
      const key = ws ? normalizeDirKey(ws.path) : normalizeDirKey(s.directory) || "default";
      let g = byKey.get(key);
      if (!g) {
        g = { key, ws: null, name: basenameOf(s.directory), items: [] };
        list.push(g);
        byKey.set(key, g);
      }
      g.items.push(s);
    }
    return list;
  }, [workspaces, sessions]);

  const selectWorkspacePath = (path: string) => {
    setSelectedWorkspace(path);
    localStorage.setItem(LS_WORKSPACE, path);
  };

  const syncSelectedToSession = (session: SessionSummary) => {
    const ws = workspaces.find(
      (w) => normalizeDirKey(w.path) === normalizeDirKey(session.directory),
    );
    if (ws) selectWorkspacePath(ws.path);
  };

  const resetToNewChat = () => {
    setActiveSessionId(null);
    localStorage.removeItem(LS_SESSION);
  };

  const handleNewChat = () => {
    if (composerBusy) {
      setBanner({
        status: "warning",
        message: "Tunggu run selesai atau tekan Stop sebelum memulai chat baru.",
      });
      return;
    }
    resetToNewChat();
    reloadSessions().catch((err: unknown) => {
      setBanner({
        status: "error",
        message: `Gagal memuat ulang daftar sesi: ${errorMessage(err)}`,
      });
    });
  };

  const openSession = (session: SessionSummary) => {
    setActiveSessionId(session.id);
    localStorage.setItem(LS_SESSION, session.id);
    syncSelectedToSession(session);
  };

  // Dipanggil composer saat prompt pertama membuat sesi baru (POST /api/session).
  const handleSessionCreated = (sessionID: string, directory: string) => {
    setActiveSessionId(sessionID);
    localStorage.setItem(LS_SESSION, sessionID);
    const ws = workspaces.find(
      (w) => normalizeDirKey(w.path) === normalizeDirKey(directory),
    );
    if (ws) selectWorkspacePath(ws.path);
    reloadSessions().catch((err: unknown) => {
      setBanner({
        status: "error",
        message: `Gagal memuat ulang daftar sesi: ${errorMessage(err)}`,
      });
    });
  };

  // Event SSE yang mengubah daftar sesi (dibagikan thread hook): refresh daftar,
  // dan bila sesi aktif yang diarsipkan/dihapus dari tempat lain, balik ke chat baru.
  // Milestone 13: event yang sama juga menyinkronkan indikator sidebar per sesi
  // (berjalan / menunggu izin); event indikator murni tidak memicu muat ulang daftar.
  const handleSessionListEvent = useCallback(
    (type: string, sid: string | null, statusType?: string) => {
      if (sid) {
        if (
          type === "session.execution.started" ||
          type === "session.retry.scheduled" ||
          (type === "session.status" && (statusType === "busy" || statusType === "retry"))
        ) {
          markSessionRunning(sid, true);
        } else if (
          type === "session.execution.succeeded" ||
          type === "session.execution.failed" ||
          type === "session.execution.interrupted" ||
          type === "session.idle" ||
          (type === "session.status" && statusType === "idle")
        ) {
          markSessionRunning(sid, false);
        } else if (type === "permission.asked") {
          markSessionPendingPermission(sid, true);
        } else if (type === "permission.replied") {
          markSessionPendingPermission(sid, false);
        } else if (type === "session.deleted") {
          markSessionRunning(sid, false);
          markSessionPendingPermission(sid, false);
        }
      }
      if (
        type === "permission.asked" ||
        type === "permission.replied" ||
        type === "session.status" ||
        type === "session.retry.scheduled"
      ) {
        return;
      }
      if (
        sid &&
        sid === activeSessionIdRef.current &&
        (type === "session.archived" || type === "session.deleted")
      ) {
        resetToNewChat();
      }
      reloadSessions().catch((err: unknown) => {
        setBanner({
          status: "error",
          message: `Gagal memuat ulang daftar sesi: ${errorMessage(err)}`,
        });
      });
    },
    [markSessionPendingPermission, markSessionRunning, reloadSessions],
  );

  // Busy sesi aktif tercermin juga sebagai indikator sidebarnya (milestone 13).
  const handleBusyChange = useCallback(
    (busy: boolean) => {
      setComposerBusy(busy);
      const sid = activeSessionIdRef.current;
      if (sid) markSessionRunning(sid, busy);
    },
    [markSessionRunning],
  );

  // Reconnect SSE: event yang terlewat selama putus dipulihkan dari server.
  const handleReconnect = useCallback(() => {
    void refreshSessionIndicators([
      ...sessionsRef.current.map((s) => s.id),
      ...archivedSessionsRef.current.map((s) => s.id),
    ]);
  }, [refreshSessionIndicators]);

  // Ganti sesi: sinkronkan indikator berjalan sesi tujuan dari server.
  // Badge izin sesi tujuan tidak perlu dibersihkan di sini: pemanggil
  // SessionNavItem menurunkannya sebagai tidak tampil selama sesi itu yang
  // aktif (kartu approvalnya terlihat di thread), dan ia muncul lagi bila
  // user berpindah pergi sebelum menjawab.
  useEffect(() => {
    if (!activeSessionId) return;
    let cancelled = false;
    void fetchSessionActive(activeSessionId)
      .then((active) => {
        if (!cancelled) markSessionRunning(activeSessionId, active);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeSessionId, markSessionRunning]);

  // Satu-satunya langganan SSE per app hidup di hook ini (thread + status busy).
  const thread = useThread(activeSessionId, {
    onBusyChange: handleBusyChange,
    onReconnect: handleReconnect,
    onSessionListEvent: handleSessionListEvent,
    onBanner: (message, status) => setBanner({ status, message }),
    onStagePrompt: (text) => pushDraftCommand("setIfEmpty", text),
    onRevertClearedPrompt: (text) => pushDraftCommand("clearIfEquals", text),
    onRevertChanged: () => {
      reloadSessions().catch((err: unknown) => {
        setBanner({
          status: "error",
          message: `Gagal memuat ulang daftar sesi: ${errorMessage(err)}`,
        });
      });
    },
  });

  // Staged revert selalu disinkronkan dari ringkasan sesi server (sumber
  // kebenaran saat sesi dibuka/reload), bukan hanya dari memori lokal.
  const threadRef = useRef(thread);
  threadRef.current = thread;
  const activeRevertKey = activeSession?.revert
    ? `${activeSession.revert.messageID}:${activeSession.revert.files?.length ?? 0}`
    : null;
  useEffect(() => {
    threadRef.current.syncStagedFromSession(
      activeSessionId,
      activeSession?.revert ?? null,
    );
    // activeSession sengaja tidak di deps: identitas objek berubah tiap muat
    // ulang daftar sesi, kuncinya adalah messageID + jumlah file revert.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSessionId, activeRevertKey]);

  /* ---------- panel Changes (milestone 5) ---------- */

  const diffContextRef = useRef({
    staged: thread.stagedRevert,
    userIDs: thread.userMessageIDs,
  });
  diffContextRef.current = {
    staged: thread.stagedRevert,
    userIDs: thread.userMessageIDs,
  };
  const diffSeqRef = useRef(0);
  const diffInFlightRef = useRef<{ sid: string } | null>(null);
  const diffTrailingRef = useRef(false);
  const lastDiffTriggerRef = useRef<string | null>(null);
  const wasSettledForDiffRef = useRef(false);

  const refreshDiff = useCallback(async () => {
    const sid = activeSessionIdRef.current;
    if (!sid) {
      setDiffFiles([]);
      setDiffError(null);
      return;
    }
    // Single-flight + trailing seperti reloadHistory milestone 9 (milestone 12
    // task 3): panggilan selama satu fetch berjalan hanya menandai "sekali
    // lagi sesudahnya" untuk sesi yang sedang aktif, bukan fetch paralel.
    if (diffInFlightRef.current) {
      diffTrailingRef.current = true;
      return;
    }
    diffInFlightRef.current = { sid };
    let currentSid = sid;
    setDiffLoading(true);
    try {
      for (;;) {
        diffTrailingRef.current = false;
        const seq = ++diffSeqRef.current;
        // Diff plain hanya mencakup turn terakhir; pakai range pesan pertama →
        // terakhir buat total satu sesi. Selama revert staged, batasi sampai
        // pesan user sebelum titik rollback.
        const { staged, userIDs } = diffContextRef.current;
        const from = userIDs[0];
        let files: DiffFile[] = [];
        let empty = false;
        if (staged) {
          const idx = userIDs.indexOf(staged.messageID);
          if (idx === 0) {
            empty = true;
          } else {
            const to = idx > 0 ? userIDs[idx - 1] : userIDs[userIDs.length - 1];
            if (!to) {
              empty = true;
            } else {
              const data = await fetchDiff(currentSid, { from, to });
              files = Array.isArray(data) ? data : [];
            }
          }
        } else {
          // Tanpa `to`, SDK hanya mengembalikan satu turn — total sesi perlu
          // rentang pesan user pertama → terakhir.
          const data = await fetchDiff(currentSid, {
            from,
            to: userIDs[userIDs.length - 1],
          });
          files = Array.isArray(data) ? data : [];
        }
        if (seq === diffSeqRef.current && currentSid === activeSessionIdRef.current) {
          setDiffFiles(empty ? [] : files);
          setDiffError(null);
        }
        const trailingSid = activeSessionIdRef.current;
        if (diffTrailingRef.current && trailingSid) {
          currentSid = trailingSid;
          continue;
        }
        break;
      }
    } catch (err) {
      if (currentSid === activeSessionIdRef.current) {
        setDiffError(errorMessage(err));
      }
    } finally {
      diffInFlightRef.current = null;
      setDiffLoading(false);
    }
  }, []);

  // Ganti sesi: panel ditutup & diff dikosongkan (perilaku lama), tanpa
  // memicu ulang sesi apa pun.
  useEffect(() => {
    setChangesOpen(false);
    setDiffFiles([]);
    setDiffError(null);
    diffSeqRef.current++;
    // Pemicu diff sesi baru menunggu transisi settle-nya sendiri (effect di
    // bawah); wasSettled sengaja tidak direset di sini supaya render pertama
    // sesi baru — saat riwayat lama masih tampil sekilas — tidak menembak
    // fetch dengan rentang pesan sesi sebelumnya.
    lastDiffTriggerRef.current = null;
  }, [activeSessionId]);

  // Satu sumber kebenaran pemicu diff (milestone 12 task 3) — dulu tiga
  // effect terpisah (transisi selesai muat/run, perubahan staged/sesi, daftar
  // pesan user tersedia) yang bisa menembak 2–3 fetch untuk satu momen yang
  // sama. Kini fetch hanya saat keadaan settle tercapai (sesi aktif, tidak
  // busy, riwayat selesai, daftar pesan user tersedia — rentang from/to
  // bergantung padanya): pada transisi masuk settle (riwayat selesai dimuat
  // atau run selesai — momen segar yang sama seperti sebelumnya), atau saat
  // isi keadaan settle berubah dalam sesi yang sama (pesan user baru / staged
  // berubah). Pergantian sesi menekan pemicu sampai transisi settle sesi
  // baru sesudah muatnya, supaya tidak ada fetch rentang sesi lama.
  const stagedMessageID = thread.stagedRevert?.messageID ?? null;
  const userIDsKey = thread.userMessageIDs.join(",");
  useEffect(() => {
    const settled =
      !!activeSessionId &&
      !composerBusy &&
      !thread.isLoadingHistory &&
      userIDsKey.length > 0;
    const becameSettled = settled && !wasSettledForDiffRef.current;
    wasSettledForDiffRef.current = settled;
    if (!settled || !activeSessionId) return;
    const key = `${activeSessionId}|${userIDsKey}|${stagedMessageID ?? ""}`;
    const sameSessionAsLastTrigger =
      lastDiffTriggerRef.current?.startsWith(`${activeSessionId}|`) ?? false;
    if (!becameSettled && lastDiffTriggerRef.current === key) return;
    if (!becameSettled && !sameSessionAsLastTrigger) return;
    lastDiffTriggerRef.current = key;
    void refreshDiff();
  }, [
    activeSessionId,
    composerBusy,
    thread.isLoadingHistory,
    userIDsKey,
    stagedMessageID,
    refreshDiff,
  ]);

  const toggleChanges = () => {
    if (!activeSessionId || composerBusy) return;
    const next = !changesOpen;
    setChangesOpen(next);
    if (next) void refreshDiff();
  };

  const handleCommitRevert = async () => {
    setRevertAction("commit");
    try {
      await thread.commitRevert();
    } finally {
      setRevertAction(null);
    }
  };

  const handleClearRevert = async () => {
    setRevertAction("clear");
    try {
      await thread.clearRevert();
    } finally {
      setRevertAction(null);
    }
  };

  const handleGroupClick = (group: SessionGroup) => {
    if (!group.ws) return;
    if (group.ws.exists === false) {
      setBanner({
        status: "warning",
        message: `Folder workspace tidak ditemukan: ${group.ws.path}`,
      });
      return;
    }
    selectWorkspacePath(group.ws.path);
  };

  const setGroupCollapsed = (key: string, isCollapsed: boolean) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (isCollapsed) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const applyAddedWorkspace = async (ws: Workspace) => {
    setWsFormOpen(false);
    setWsPath("");
    setWsError(null);
    setWsNote(null);
    try {
      setWorkspaces(await fetchWorkspaces());
    } catch {
      setWorkspaces((prev) =>
        prev.some((w) => normalizeDirKey(w.path) === normalizeDirKey(ws.path))
          ? prev
          : [...prev, ws],
      );
    }
    selectWorkspacePath(ws.path);
  };

  const addFromPath = async () => {
    const path = wsPath.trim();
    if (!path) {
      setWsError("Ketik path folder dulu.");
      return;
    }
    setWsBusy("add");
    setWsError(null);
    try {
      const ws = await addWorkspace(path);
      await applyAddedWorkspace(ws);
    } catch (err) {
      // Error dari server ditampilkan apa adanya di bawah input.
      setWsError(errorMessage(err));
    } finally {
      setWsBusy(null);
    }
  };

  const pickFolder = async () => {
    setWsBusy("pick");
    setWsError(null);
    setWsNote("Menunggu pilihan folder di dialog Windows…");
    try {
      const ws = await pickWorkspaceFolder();
      if (!ws) {
        setWsNote("Pemilihan folder dibatalkan.");
        return;
      }
      await applyAddedWorkspace(ws);
    } catch (err) {
      setWsNote(null);
      setWsError(errorMessage(err));
    } finally {
      setWsBusy(null);
    }
  };

  const toggleSessionArchived = async (session: SessionSummary, archived: boolean) => {
    setBusySessionId(session.id);
    try {
      await setSessionArchived(session.id, archived);
      if (archived && session.id === activeSessionId) resetToNewChat();
      await reloadSessions();
    } catch (err) {
      setBanner({
        status: "error",
        message: `Gagal ${archived ? "mengarsipkan" : "memulihkan"} sesi: ${errorMessage(err)}`,
      });
    } finally {
      setBusySessionId(null);
    }
  };

  const handleDeleteConfirmed = async () => {
    const session = pendingDelete;
    if (!session) return;
    setIsDeleting(true);
    try {
      await deleteSession(session.id);
      if (session.id === activeSessionId) resetToNewChat();
      setPendingDelete(null);
      await reloadSessions();
    } catch (err) {
      setPendingDelete(null);
      setBanner({
        status: "error",
        message: `Gagal menghapus sesi: ${errorMessage(err)}`,
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRemoveWsConfirmed = async () => {
    const ws = pendingRemoveWs;
    if (!ws) return;
    setIsRemovingWs(true);
    try {
      await removeWorkspace(ws.path);
      setPendingRemoveWs(null);
      let list: Workspace[];
      try {
        list = await fetchWorkspaces();
      } catch {
        list = workspaces.filter(
          (w) => normalizeDirKey(w.path) !== normalizeDirKey(ws.path),
        );
      }
      setWorkspaces(list);
      // Workspace terpilih untuk chat baru jatuh ke default; sesi aktif di
      // dalamnya sengaja tidak dipaksa pindah (task 2) — hanya daftarnya berubah.
      if (
        selectedWorkspace &&
        normalizeDirKey(selectedWorkspace) === normalizeDirKey(ws.path)
      ) {
        const def = list.find((w) => w.isDefault) ?? list[0] ?? null;
        if (def) {
          selectWorkspacePath(def.path);
        } else {
          setSelectedWorkspace(null);
          localStorage.removeItem(LS_WORKSPACE);
        }
      }
      await reloadSessions();
      setBanner({
        status: "success",
        message: `Workspace "${ws.name}" dihapus dari daftar. Sesi di dalamnya tidak ikut terhapus.`,
      });
    } catch (err) {
      setPendingRemoveWs(null);
      setBanner({
        status: "error",
        message: `Gagal menghapus workspace: ${errorMessage(err)}`,
      });
    } finally {
      setIsRemovingWs(false);
    }
  };

  // Composer selalu di footer Layout yang sama (milestone 10 task 1):
  // satu instance yang tidak pernah unmount saat pindah dari chat baru ke
  // sesi pertama, jadi draft/lampiran/error lokalnya tidak hilang.
  const composerElement = (
    <Composer
      sessionID={activeSessionId}
      sessionAgent={activeSession?.agent ?? null}
      sessionModel={activeSession?.model ?? null}
      workspaces={workspaces}
      selectedWorkspace={selectedWorkspaceView}
      onSelectWorkspace={selectWorkspacePath}
      onOpenAddWorkspaceForm={() => {
        setWsFormOpen(true);
        setWsError(null);
      }}
      onSessionCreated={handleSessionCreated}
      isBusy={composerBusy}
      inputHandleRef={composerInputRef}
      onOptimisticUserMessage={thread.addOptimisticUser}
      onConfirmOptimisticUserMessage={thread.confirmOptimisticUser}
      onRemoveOptimisticUserMessage={thread.removeEntry}
      queuedItems={thread.inboxItems}
      onCancelQueuedItem={(id) => {
        void thread.cancelInboxItem(id);
      }}
      onEnqueueQueuedItem={thread.enqueueQueuedItem}
      hasStagedRevert={thread.stagedRevert !== null}
      onCommitStagedRevertBeforeSend={thread.commitStagedRevertCore}
      draftCommand={draftCommand}
    />
  );

  // Halaman Pengaturan penuh (milestone 17): menggantikan shell utama,
  // bukan panel di atasnya. State sesi/thread di bawah tetap hidup dan
  // pulih apa adanya saat kembali.
  if (settingsOpen) {
    return <SettingsPage onBack={() => setSettingsOpen(false)} />;
  }

  return (
    <>
      <AppShell
        contentPadding={0}
        banner={
          banner ? (
            <Banner
              status={banner.status}
              title={banner.message}
              isDismissable
              dismissLabel="Tutup"
              onDismiss={() => setBanner(null)}
            />
          ) : undefined
        }
        topNav={
          <TopNav
            label="Navigasi utama"
            startContent={
              <HStack gap={1.5} vAlign="center">
                {isDesktop && (
                  <IconButton
                    label={
                      sidebarHidden ? "Tampilkan sidebar" : "Sembunyikan sidebar"
                    }
                    tooltip={
                      sidebarHidden ? "Tampilkan sidebar" : "Sembunyikan sidebar"
                    }
                    icon={<Icon icon={PanelLeftIcon} />}
                    variant="ghost"
                    size="sm"
                    aria-expanded={!sidebarHidden}
                    onClick={() => setSidebarHidden((hidden) => !hidden)}
                  />
                )}
                {activeSession && activeWorkspaceName ? (
                  <HStack gap={1.5} vAlign="center">
                    <Text type="supporting" color="secondary">
                      {activeWorkspaceName}
                    </Text>
                    <Text type="supporting" color="secondary">
                      /
                    </Text>
                    <Text weight="semibold">{crumb}</Text>
                  </HStack>
                ) : (
                  <Text weight="semibold">{crumb}</Text>
                )}
              </HStack>
            }
            endContent={
              <HStack gap={1.5} vAlign="center">
                <IconButton
                  label={
                    themeMode === "light"
                      ? "Ganti ke tema gelap"
                      : "Ganti ke tema terang"
                  }
                  tooltip={
                    themeMode === "light"
                      ? "Ganti ke tema gelap"
                      : "Ganti ke tema terang"
                  }
                  icon={
                    <Icon icon={themeMode === "light" ? MoonIcon : SunIcon} />
                  }
                  variant="ghost"
                  size="sm"
                  onClick={onToggleThemeMode}
                />
                <IconButton
                  label="Perubahan"
                  tooltip={
                    !activeSessionId
                      ? "Pilih atau buat sesi dulu"
                      : composerBusy
                        ? "Tunggu run selesai atau tekan Stop"
                        : "Lihat perubahan file sesi ini"
                  }
                  icon={<Icon icon={DiffIcon} />}
                  variant="ghost"
                  size="sm"
                  isDisabled={!activeSessionId || composerBusy}
                  onClick={toggleChanges}
                />
                {diffFiles.length > 0 && (
                  <Badge
                    label={`${diffFiles.length} · +${diffTotals(diffFiles).additions} −${diffTotals(diffFiles).deletions}`}
                  />
                )}
              </HStack>
            }
          />
        }
        sideNav={
          showSidebar ? (
          <SideNav
            aria-label="Sesi dan workspace"
            header={
              <Theme theme={headingTheme} mode={themeMode}>
                <SideNavHeading
                  heading="Dikstra"
                  subheading="Si Cipta"
                  icon={
                    <img
                      src="/logo-cipta.svg"
                      alt="Logo Dikstra, maskot Si Cipta"
                      width={30}
                      height={31}
                    />
                  }
                />
              </Theme>
            }
            topContent={
              <VStack gap={3}>
                <Button
                  label="Chat baru"
                  variant="primary"
                  icon={<Icon icon={PlusIcon} />}
                  width="100%"
                  onClick={handleNewChat}
                />
                <HStack justify="between" vAlign="center">
                  <Text type="label" color="secondary">
                    Workspaces
                  </Text>
                  <IconButton
                    label="Tambah workspace"
                    tooltip="Tambah workspace"
                    icon={<Icon icon={PlusIcon} />}
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setWsFormOpen((open) => !open);
                      setWsError(null);
                    }}
                  />
                </HStack>
                {wsFormOpen && (
                  <VStack gap={2}>
                    <TextInput
                      label="Path folder workspace"
                      value={wsPath}
                      onChange={(value) => {
                        setWsPath(value);
                        if (wsError) setWsError(null);
                      }}
                      placeholder="C:\Projects\app"
                      description="Folder terpilih jadi tempat chat baru bekerja."
                      status={
                        wsError ? { type: "error", message: wsError } : undefined
                      }
                      isDisabled={wsBusy !== null}
                      hasAutoFocus
                      onEnter={() => {
                        void addFromPath();
                      }}
                    />
                    <HStack gap={1.5} wrap="wrap">
                      <Button
                        label="Pilih folder…"
                        variant="secondary"
                        size="sm"
                        isLoading={wsBusy === "pick"}
                        isDisabled={wsBusy !== null && wsBusy !== "pick"}
                        onClick={() => {
                          void pickFolder();
                        }}
                      />
                      <Button
                        label="Tambah"
                        variant="primary"
                        size="sm"
                        isLoading={wsBusy === "add"}
                        isDisabled={wsBusy !== null && wsBusy !== "add"}
                        onClick={() => {
                          void addFromPath();
                        }}
                      />
                      <Button
                        label="Batal"
                        variant="ghost"
                        size="sm"
                        isDisabled={wsBusy !== null}
                        onClick={() => {
                          setWsFormOpen(false);
                          setWsPath("");
                          setWsError(null);
                          setWsNote(null);
                        }}
                      />
                    </HStack>
                    {wsNote && (
                      <Text type="supporting" color="secondary">
                        {wsNote}
                      </Text>
                    )}
                  </VStack>
                )}
              </VStack>
            }
            footer={
              <VStack gap={1}>
                {archivedSessions.length > 0 ? (
                  <Button
                    label={
                      showArchived
                        ? "Sembunyikan arsip"
                        : `Arsip (${archivedSessions.length})`
                    }
                    variant="ghost"
                    size="sm"
                    width="100%"
                    onClick={() => setShowArchived((show) => !show)}
                  />
                ) : null}
                <SideNavItem
                  label="Setting"
                  icon={GearIcon}
                  onClick={() => setSettingsOpen(true)}
                />
              </VStack>
            }
          >
            {groups.length === 0 && (
              <Text type="supporting" color="secondary">
                Belum ada percakapan.
              </Text>
            )}
            {groups.map((group) => (
              <WorkspaceGroupItem
                key={group.key}
                group={group}
                isSelected={
                  !!group.ws &&
                  !!selectedWorkspace &&
                  normalizeDirKey(group.ws.path) ===
                    normalizeDirKey(selectedWorkspace)
                }
                isCollapsed={collapsedGroups.has(group.key)}
                onCollapsedChange={(isCollapsed) =>
                  setGroupCollapsed(group.key, isCollapsed)
                }
                onClick={() => handleGroupClick(group)}
                onRequestRemove={setPendingRemoveWs}
              >
                {group.items.length > 0
                  ? group.items.map((session) => (
                      <SessionNavItem
                        key={session.id}
                        session={session}
                        isArchived={false}
                        isSelected={session.id === activeSessionId}
                        isBusy={busySessionId === session.id}
                        isRunning={runningSessionIds.has(session.id)}
                        hasPendingPermission={
                          pendingPermissionSessionIds.has(session.id) &&
                          session.id !== activeSessionId
                        }
                        onOpen={openSession}
                        onToggleArchived={(s, archived) => {
                          void toggleSessionArchived(s, archived);
                        }}
                        onRequestDelete={setPendingDelete}
                      />
                    ))
                  : undefined}
              </WorkspaceGroupItem>
            ))}
            {showArchived && archivedSessions.length > 0 && (
              <>
                <Divider />
                <SideNavSection title="Diarsipkan">
                  {archivedSessions.map((session) => (
                    <SessionNavItem
                      key={session.id}
                      session={session}
                      isArchived
                      isSelected={session.id === activeSessionId}
                      isBusy={busySessionId === session.id}
                      isRunning={runningSessionIds.has(session.id)}
                      hasPendingPermission={
                        pendingPermissionSessionIds.has(session.id) &&
                        session.id !== activeSessionId
                      }
                      onOpen={openSession}
                      onToggleArchived={(s, archived) => {
                        void toggleSessionArchived(s, archived);
                      }}
                      onRequestDelete={setPendingDelete}
                    />
                  ))}
                </SideNavSection>
              </>
            )}
          </SideNav>
          ) : undefined
        }
      >
        <Layout
          height="fill"
          contentWidth={768}
          content={
            <LayoutContent
              padding={6}
              ref={activeSessionId ? threadScrollRef : undefined}
              label={activeSessionId ? "Percakapan" : "Percakapan baru"}
            >
              {activeSessionId ? (
                <VStack gap={4}>
                  {activeSession && (
                    <Heading level={1}>{sessionTitle(activeSession)}</Heading>
                  )}
                  <ThreadView
                    sessionID={activeSessionId}
                    thread={thread}
                    streamScroll={streamScroll}
                    onFocusComposer={() => composerInputRef.current?.focus()}
                    showThinking={showThinking}
                    markdownMode={markdownMode}
                  />
                </VStack>
              ) : (
                <VStack height="100%" vAlign="center" gap={5}>
                  <VStack gap={3} hAlign="center">
                    <img
                      src="/logo-cipta.svg"
                      alt="Si Cipta"
                      width={120}
                      height={124}
                    />
                    <Heading level={1}>Halo, mau buat apa hari ini?</Heading>
                  </VStack>
                </VStack>
              )}
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <VStack gap={2}>
                {!thread.isConnected && (
                  <Banner
                    status="warning"
                    title="Terputus. Menyambung ulang…"
                    description="Langkah yang terlewat akan muncul kembali begitu tersambung."
                  />
                )}
                {thread.stagedRevert && (
                  <Banner
                    status="warning"
                    title="Rollback sementara"
                    description={`Sudah diterapkan ke sebelum pesan terpilih — ${thread.stagedRevert.files.length} file dikembalikan (+${diffTotals(thread.stagedRevert.files).additions} −${diffTotals(thread.stagedRevert.files).deletions} dibatalkan). Klik Commit untuk mengunci, atau Batalkan untuk memulihkan semuanya.`}
                    endContent={
                      <HStack gap={1.5}>
                        <Button
                          label="Commit revert"
                          variant="primary"
                          size="sm"
                          isLoading={revertAction === "commit"}
                          isDisabled={revertAction !== null || composerBusy}
                          onClick={() => void handleCommitRevert()}
                        />
                        <Button
                          label="Batalkan"
                          variant="secondary"
                          size="sm"
                          isLoading={revertAction === "clear"}
                          isDisabled={revertAction !== null || composerBusy}
                          onClick={() => void handleClearRevert()}
                        />
                      </HStack>
                    }
                  />
                )}
                {thread.entries.length > 0 && streamScroll.isScrolledUp && (
                  <HStack justify="center">
                    <ChatLayoutScrollButton
                      isVisible
                      label="Pesan terbaru"
                      onClick={() => streamScroll.scrollToBottom()}
                    />
                  </HStack>
                )}
                {composerElement}
              </VStack>
            </LayoutFooter>
          }
        />
      </AppShell>
      <Drawer
        isOpen={changesOpen}
        onOpenChange={setChangesOpen}
        label="Perubahan sesi"
        side="end"
        width={460}
        hasScrim={false}
      >
        <Layout
          header={
            <DrawerHeader
              title="Perubahan sesi"
              subtitle={
                diffFiles.length > 0
                  ? `${diffFiles.length} file · +${diffTotals(diffFiles).additions} −${diffTotals(diffFiles).deletions}`
                  : "Diff file sesi ini"
              }
              onOpenChange={setChangesOpen}
              endContent={
                <Button
                  label="Muat ulang"
                  variant="secondary"
                  size="sm"
                  isLoading={diffLoading}
                  isDisabled={composerBusy || !activeSessionId}
                  onClick={() => {
                    if (!composerBusy) void refreshDiff();
                  }}
                />
              }
            />
          }
          content={
            <LayoutContent label="Perubahan sesi">
              <VStack gap={3}>
                {diffError && (
                  <Banner
                    status="error"
                    title={diffError}
                    description="Panel mempertahankan data terakhir yang berhasil dimuat. Coba Muat ulang."
                  />
                )}
                {diffLoading && diffFiles.length === 0 ? (
                  <Text type="supporting" color="secondary">
                    Memuat perubahan…
                  </Text>
                ) : diffFiles.length === 0 ? (
                  <EmptyState
                    title="Tidak ada perubahan"
                    description="Belum ada perubahan file di sesi ini."
                  />
                ) : (
                  diffFiles.map((f) => <DiffFileRow key={f.file} file={f} />)
                )}
                <Text type="supporting" color="secondary">
                  Diff &amp; revert file hanya berfungsi di folder Git repository.
                </Text>
              </VStack>
            </LayoutContent>
          }
        />
      </Drawer>
      <AlertDialog
        isOpen={pendingDelete !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen && !isDeleting) setPendingDelete(null);
        }}
        title={
          pendingDelete ? `Hapus "${sessionTitle(pendingDelete)}"?` : "Hapus sesi?"
        }
        description="Sesi ini akan dihapus permanen dan tidak bisa dibatalkan."
        actionLabel="Hapus"
        cancelLabel="Batal"
        isActionLoading={isDeleting}
        onAction={() => handleDeleteConfirmed()}
      />
      <AlertDialog
        isOpen={pendingRemoveWs !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen && !isRemovingWs) setPendingRemoveWs(null);
        }}
        title={
          pendingRemoveWs
            ? `Hapus workspace "${pendingRemoveWs.name}"?`
            : "Hapus workspace?"
        }
        description="Workspace ini berhenti tampil di daftar. Sesi di folder ini tidak ikut terhapus dan bisa tampil lagi bila folder ditambahkan kembali; sesi yang sedang dibuka tidak dipindah."
        actionLabel="Hapus dari daftar"
        cancelLabel="Batal"
        isActionLoading={isRemovingWs}
        onAction={() => handleRemoveWsConfirmed()}
      />
    </>
  );
}
