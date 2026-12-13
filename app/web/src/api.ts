// Klien tipis untuk endpoint shell yang sudah ada di backend (app/server.ts).
// Bentuk respons mengikuti persis payload server saat ini — backend tidak berubah.

export type Workspace = {
  path: string;
  name: string;
  isDefault: boolean;
  exists: boolean;
};

/** Satu file pada diff sesi (GET /api/diff) / daftar file revert staged. */
export type DiffFile = {
  file: string;
  status?: string;
  additions?: number;
  deletions?: number;
  patch?: string;
  more?: boolean;
  [key: string]: unknown;
};

/** Rollback yang sudah di-stage server (field `revert` pada ringkasan sesi). */
export type StagedRevert = {
  messageID: string;
  snapshot?: string;
  files: DiffFile[];
};

export type SessionSummary = {
  id: string;
  title: string | null;
  created: number;
  updated: number;
  agent: unknown;
  model: unknown;
  revert: StagedRevert | null;
  directory: string;
};

async function errorMessage(res: Response): Promise<string> {
  const data: unknown = await res.json().catch(() => null);
  if (
    data !== null &&
    typeof data === "object" &&
    "error" in data &&
    typeof (data as { error: unknown }).error === "string"
  ) {
    return (data as { error: string }).error;
  }
  return res.statusText || `HTTP ${res.status}`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) throw new Error(await errorMessage(res));
  return (await res.json()) as T;
}

function postJson(path: string, body: unknown): Promise<unknown> {
  return request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function fetchWorkspaces(): Promise<Workspace[]> {
  return request<Workspace[]>("/api/workspaces");
}

/** Tambah workspace dari path manual. Error server dilempar apa adanya. */
export function addWorkspace(path: string): Promise<Workspace> {
  return postJson("/api/workspaces", { path }) as Promise<Workspace>;
}

/** Hapus workspace dari daftar (sesi di dalamnya tidak ikut terhapus). Server menolak workspace default dengan 422. */
export function removeWorkspace(path: string): Promise<unknown> {
  return postJson("/api/workspaces/remove", { path });
}

/** Buka dialog folder OS (Windows). Mengembalikan null bila user membatalkan. */
export async function pickWorkspaceFolder(): Promise<Workspace | null> {
  const data = await request<{ workspace: Workspace | null; cancelled: boolean }>(
    "/api/workspaces/pick",
    { method: "POST" },
  );
  return data.cancelled || !data.workspace ? null : data.workspace;
}

export function fetchSessions(archived: boolean): Promise<SessionSummary[]> {
  return request<SessionSummary[]>(archived ? "/api/sessions?archived=1" : "/api/sessions");
}

export function setSessionArchived(sessionID: string, archived: boolean): Promise<unknown> {
  return postJson("/api/session/archive", { sessionID, archived });
}

export function deleteSession(sessionID: string): Promise<unknown> {
  return postJson("/api/session/delete", { sessionID });
}

/* ---------- composer (milestone 3) ---------- */

export type ModelRef = { providerID: string; id: string; variant?: string };

export type AgentOption = { id: string; name: string };

export type ModelCatalogEntry = { id: string; name: string; variants: string[] };

export type ModelProvider = {
  providerID: string;
  name: string;
  models: ModelCatalogEntry[];
};

export type WorkspaceFile = { path: string; name: string; size: number };

export type MentionRef = { start: number; end: number; text: string };

export type PromptFile =
  | { uri: string; name: string; source: { type: "inline" } }
  | { path: string; name: string; mention: MentionRef };

export type CreatedSession = {
  sessionID: string;
  model: ModelRef | null;
  agent: string | null;
  directory: string;
};

export type ContextPart = { label: string; source: string | null; tokens: number; chars: number };

export type ContextUsage = {
  sessionID: string;
  source: string | null;
  estimatedTotal: number;
  window: {
    measured: number;
    limit: number;
    limitSource: string | null;
    compactionTrigger: number;
    reserve: number;
    lastOutput: number;
    lastReasoning: number;
    model: unknown;
  };
  systemTokens: number;
  toolTokens: number;
  prompt: { system: ContextPart[]; tools: ContextPart[] };
  buckets: Array<{
    id: string;
    tokens: number;
    count: number;
    items: Array<{ id: string | null; label: string; tokens: number; chars: number }>;
  }>;
  cache: unknown;
  media: unknown;
  compacted: boolean;
  compactionCount: number;
};

export function fetchAgents(): Promise<AgentOption[]> {
  return request<AgentOption[]>("/api/agents");
}

export function fetchModels(): Promise<ModelProvider[]> {
  return request<ModelProvider[]>("/api/models");
}

/** Daftar file workspace untuk picker @mention. Ikuti session aktif, atau workspace terpilih untuk chat baru. */
export function fetchWorkspaceFiles(params: {
  q: string;
  sessionID?: string | null;
  dir?: string | null;
  signal?: AbortSignal;
}): Promise<WorkspaceFile[]> {
  const qs = new URLSearchParams({ q: params.q });
  if (params.sessionID) qs.set("sessionID", params.sessionID);
  else if (params.dir) qs.set("dir", params.dir);
  return request<WorkspaceFile[]>(`/api/files?${qs.toString()}`, { signal: params.signal });
}

export function fetchContext(sessionID: string): Promise<ContextUsage> {
  return request<ContextUsage>(`/api/context?sessionID=${encodeURIComponent(sessionID)}`);
}

export function createSession(body: {
  model?: ModelRef;
  agent?: string;
  directory?: string;
}): Promise<CreatedSession> {
  return postJson("/api/session", body) as Promise<CreatedSession>;
}

export function sendPrompt(body: {
  sessionID: string;
  text: string;
  files?: PromptFile[];
  delivery?: "queue" | "steer";
}): Promise<{ ok: boolean; messageID: string | null; inboxID: string | null }> {
  return postJson("/api/prompt", body) as Promise<{
    ok: boolean;
    messageID: string | null;
    inboxID: string | null;
  }>;
}

export function abortSession(sessionID: string): Promise<unknown> {
  return postJson("/api/abort", { sessionID });
}

export function setSessionAgent(sessionID: string, agent: string): Promise<unknown> {
  return postJson("/api/agent", { sessionID, agent });
}

export function setSessionModel(sessionID: string, model: ModelRef): Promise<unknown> {
  return postJson("/api/model", { sessionID, model });
}

/* ---------- thread (milestone 4) ---------- */

/** State satu part tool dari SDK (msg.content[].state untuk part.type === "tool"). */
export type ToolPartState = {
  status?: string;
  input?: unknown;
  content?: unknown;
  metadata?: unknown;
  data?: unknown;
  error?: unknown;
  additions?: number;
  deletions?: number;
  [key: string]: unknown;
};

/** Satu part dari content pesan assistant di GET /api/messages. */
export type MessagePart = {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  executed?: boolean;
  time?: { created?: number; ran?: number; completed?: number };
  state?: ToolPartState;
  [key: string]: unknown;
};

/** File yang menempel pada pesan user di riwayat (data base64 untuk lampiran inline). */
export type MessageFile = {
  name?: string;
  mime?: string;
  data?: string;
  uri?: string;
  source?: { type?: string; uri?: string };
  mention?: { start?: number; end?: number; text?: string };
  [key: string]: unknown;
};

/** Bentuk mentah satu pesan dari GET /api/messages (SDK opencode). */
export type SessionMessage = {
  id: string;
  type: string;
  time?: { created?: number; completed?: number };
  text?: string;
  files?: MessageFile[];
  agents?: Array<{ name?: string; mention?: { text?: string } }>;
  content?: MessagePart[];
  outcome?: unknown;
  error?: unknown;
  [key: string]: unknown;
};

/** Request permission yang masih pending dari GET /api/permissions. */
export type PermissionRequest = {
  id: string;
  sessionID?: string;
  action?: string;
  resources?: string[];
  message?: string;
  [key: string]: unknown;
};

/** File pada payload item inbox: bentuk server (data base64) maupun bentuk kirim klien (data URI / mention). */
export type InboxFile = {
  name?: string;
  mime?: string;
  data?: string;
  uri?: string;
  mention?: { text?: string };
  [key: string]: unknown;
};

/** Item antrean inbox dari GET /api/inbox. */
export type InboxItem = {
  id: string;
  sessionID?: string;
  time?: { created?: number };
  type?: string;
  delivery?: string;
  payload?: { text?: string; files?: InboxFile[] };
  [key: string]: unknown;
};

export function fetchMessages(sessionID: string): Promise<SessionMessage[]> {
  return request<SessionMessage[]>(
    `/api/messages?sessionID=${encodeURIComponent(sessionID)}`,
  );
}

export function fetchPermissions(sessionID: string): Promise<PermissionRequest[]> {
  return request<PermissionRequest[]>(
    `/api/permissions?sessionID=${encodeURIComponent(sessionID)}`,
  );
}

export function fetchInbox(sessionID: string): Promise<InboxItem[]> {
  return request<InboxItem[]>(
    `/api/inbox?sessionID=${encodeURIComponent(sessionID)}`,
  );
}

/** Apakah sesi sedang menjalankan agent menurut server (milestone 9 task 2). */
export function fetchSessionActive(sessionID: string): Promise<boolean> {
  return request<{ active: boolean }>(
    `/api/session/active?sessionID=${encodeURIComponent(sessionID)}`,
  ).then((d) => d.active);
}

export function cancelInbox(sessionID: string, inboxID: string): Promise<unknown> {
  return postJson("/api/inbox/cancel", { sessionID, inboxID });
}

/* ---------- diff + revert (milestone 5) ---------- */

/** Diff sesi dari GET /api/diff. Tanpa from/to server hanya mencakup turn terakhir. */
export function fetchDiff(
  sessionID: string,
  opts?: { from?: string; to?: string },
): Promise<DiffFile[]> {
  const qs = new URLSearchParams({ sessionID });
  if (opts?.from) qs.set("from", opts.from);
  if (opts?.to) qs.set("to", opts.to);
  return request<DiffFile[]>(`/api/diff?${qs.toString()}`);
}

export function stageRevert(
  sessionID: string,
  messageID: string,
): Promise<{ messageID?: string; snapshot?: string; files?: DiffFile[] }> {
  return postJson("/api/revert/stage", {
    sessionID,
    messageID,
    files: true,
  }) as Promise<{ messageID?: string; snapshot?: string; files?: DiffFile[] }>;
}

export function clearRevert(sessionID: string): Promise<unknown> {
  return postJson("/api/revert/clear", { sessionID });
}

export function commitRevert(sessionID: string): Promise<unknown> {
  return postJson("/api/revert/commit", { sessionID });
}

export function replyPermission(
  sessionID: string,
  requestID: string,
  decision: "once" | "always" | "reject",
): Promise<unknown> {
  return postJson("/api/permission", { sessionID, requestID, decision });
}

/* ---------- pengaturan (milestone 16, ADR-016) ---------- */

export type AppSettings = { modelDefault: ModelRef | null; askShellEnabled: boolean };

export type ConnectedIntegration = { id: string; name: string; connections: number };

export type SavedPermission = {
  id: string;
  action: string;
  resource: string;
  projectID: string | null;
  created: number | null;
};

export type ShellOption = { path: string; name: string; acceptable: boolean };

export type DikstraServerInfo = { version: string | null; hostname: string | null };

export function fetchSettings(): Promise<AppSettings> {
  return request<AppSettings>("/api/settings");
}

/** Simpan (atau null untuk kosongkan) model default global di store server Dikstra. */
export function saveModelDefault(
  model: ModelRef | null,
): Promise<{ ok: boolean; modelDefault: ModelRef | null }> {
  return postJson("/api/settings/model", { model }) as Promise<{
    ok: boolean;
    modelDefault: ModelRef | null;
  }>;
}

export function fetchConnectedIntegrations(): Promise<ConnectedIntegration[]> {
  return request<ConnectedIntegration[]>("/api/settings/integrations");
}

/** Usage limits best-effort dari SDK (null bila provider aktif tidak menyediakannya). */
export function fetchUsageLimits(): Promise<unknown> {
  return request<{ limits: unknown }>("/api/settings/usage-limits").then((d) => d.limits);
}

export function fetchServerInfo(): Promise<DikstraServerInfo> {
  return request<DikstraServerInfo>("/api/settings/server-info");
}

export function fetchShells(): Promise<{ shells: ShellOption[]; current: string | null }> {
  return request<{ shells: ShellOption[]; current: string | null }>("/api/settings/shells");
}

/** Tulis shell default lewat config.update SDK; null mengembalikan ke default server. */
export function saveShell(shell: string | null): Promise<unknown> {
  return postJson("/api/settings/shell", { shell });
}

export function fetchSavedPermissions(): Promise<SavedPermission[]> {
  return request<SavedPermission[]>("/api/settings/permissions/saved");
}

export function removeSavedPermission(id: string): Promise<unknown> {
  return postJson("/api/settings/permissions/saved/remove", { id });
}

export function reloadConfig(): Promise<unknown> {
  return postJson("/api/settings/reload", {});
}

/* ---------- providers & models SDK (milestone 18, ADR-018) ---------- */

export type ProviderConnection =
  | { type: "env"; name: string; status: string | null; message: string | null }
  | {
      type: "credential";
      id: string;
      label: string;
      method: string;
      status: string | null;
      message: string | null;
      active: boolean;
    };

export type ConnectedProvider = { id: string; name: string; connections: ProviderConnection[] };

export type ProviderCatalogMethod = {
  type: string;
  id?: string;
  label?: string;
  form?: unknown;
};

export type ProviderCatalogEntry = { id: string; name: string; methods: ProviderCatalogMethod[] };

export type SettingsModelInfo = {
  id: string;
  providerID: string;
  name: string;
  enabled: boolean;
  status: string | null;
  family: string | null;
  type: string | null;
  variants: string[];
};

export type SettingsModelsResponse = {
  models: SettingsModelInfo[];
  providers: Array<{ id: string; name: string }>;
  defaultModel: ModelRef | null;
  titleModel: string | null;
};

export function fetchConnectedProviders(): Promise<ConnectedProvider[]> {
  return request<{ connected: ConnectedProvider[] }>("/api/settings/providers").then(
    (d) => d.connected,
  );
}

export function fetchProviderCatalog(q = ""): Promise<ProviderCatalogEntry[]> {
  const qs = q.trim() ? `?q=${encodeURIComponent(q)}` : "";
  return request<{ providers: ProviderCatalogEntry[] }>(
    `/api/settings/providers/catalog${qs}`,
  ).then((d) => d.providers);
}

export function connectProviderKey(
  integrationID: string,
  key: string,
  answer?: Record<string, string | number | boolean | string[]>,
): Promise<unknown> {
  return postJson("/api/settings/providers/connect-key", {
    integrationID,
    key,
    ...(answer && Object.keys(answer).length > 0 ? { answer } : {}),
  });
}

export function activateCredential(credentialID: string): Promise<unknown> {
  return postJson("/api/settings/providers/credential-activate", { credentialID });
}

export function removeCredential(credentialID: string): Promise<unknown> {
  return postJson("/api/settings/providers/credential-remove", { credentialID });
}

export function fetchSettingsModels(): Promise<SettingsModelsResponse> {
  return request<SettingsModelsResponse>("/api/settings/models");
}

export function saveTitleModel(model: string | null): Promise<{ ok: boolean; titleModel: string | null }> {
  return postJson("/api/settings/title-model", { model }) as Promise<{
    ok: boolean;
    titleModel: string | null;
  }>;
}

export function setModelDisabled(
  providerID: string,
  modelID: string,
  disabled: boolean,
): Promise<unknown> {
  return postJson("/api/settings/model-disabled", { providerID, modelID, disabled });
}
