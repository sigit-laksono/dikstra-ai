import { OpenCode } from "@opencode/sdk"
import { execFileSync } from "node:child_process"
import { homedir } from "node:os"
import { parse as parseJsonc, modify as jsoncModify, applyEdits as jsoncApplyEdits } from "jsonc-parser"
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { readdir, stat } from "node:fs/promises"
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path"
import { pathToFileURL } from "node:url"

const WORKSPACE = join(import.meta.dir, "workspace")
mkdirSync(WORKSPACE, { recursive: true })

// Snapshot OpenCode (yang dipakai session diff + revert) hanya dibuat di dalam Git repository.
// Tanpa repo, revert hanya memutar balik percakapan dan tidak bisa memulihkan file.
if (!existsSync(join(WORKSPACE, ".git"))) {
  try {
    execFileSync("git", ["init", "-q", WORKSPACE], { stdio: "pipe" })
    execFileSync("git", ["-C", WORKSPACE, "config", "user.email", "dikstra@localhost"], { stdio: "pipe" })
    execFileSync("git", ["-C", WORKSPACE, "config", "user.name", "Dikstra"], { stdio: "pipe" })
    console.log("workspace: git repository diinisialisasi (untuk snapshot diff/revert)")
  } catch {
    console.warn("workspace: git tidak tersedia — diff/revert tidak bisa memulihkan file")
  }
}

const DATA = join(import.meta.dir, "data")
mkdirSync(DATA, { recursive: true })

const opencode = await OpenCode.create({ database: { path: join(DATA, "opencode.db") } })

// Registry workspace: folder proyek yang boleh dipakai session bekerja.
// Default workspace = app/workspace (selalu ada). Workspace lain ditambahkan
// user lewat UI (path manual / dialog folder Windows) dan disimpan di
// data/workspaces.json. Session dibuat di directory workspace terpilih;
// /api/files dan validasi @mention mengikuti directory session/workspace itu.
const WORKSPACES_FILE = join(DATA, "workspaces.json")
type WorkspaceEntry = { path: string; name: string }
const DEFAULT_WORKSPACE: WorkspaceEntry = { path: WORKSPACE, name: "Default workspace" }

function normalizeDir(p: string): string {
  const abs = resolve(p)
  return abs.length > 3 ? abs.replace(/[\\/]+$/, "") : abs
}

function workspaceKey(p: string): string {
  return normalizeDir(p).replace(/\\/g, "/").toLowerCase()
}

function loadWorkspaces(): WorkspaceEntry[] {
  try {
    const raw = JSON.parse(readFileSync(WORKSPACES_FILE, "utf8"))
    if (!Array.isArray(raw)) return []
    return raw
      .filter((w: any) => w && typeof w.path === "string" && w.path)
      .map((w: any) => {
        const path = normalizeDir(w.path)
        return { path, name: typeof w.name === "string" && w.name ? w.name : basename(path) || path }
      })
  } catch {
    return []
  }
}

function saveWorkspaces(list: WorkspaceEntry[]) {
  try {
    writeFileSync(WORKSPACES_FILE, JSON.stringify(list, null, 2))
  } catch {}
}

function registeredWorkspaces(): WorkspaceEntry[] {
  const seen = new Set<string>([workspaceKey(DEFAULT_WORKSPACE.path)])
  const out: WorkspaceEntry[] = [DEFAULT_WORKSPACE]
  for (const w of loadWorkspaces()) {
    const key = workspaceKey(w.path)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(w)
  }
  return out
}

function findWorkspace(dir: string): WorkspaceEntry | undefined {
  const key = workspaceKey(dir)
  return registeredWorkspaces().find((w) => workspaceKey(w.path) === key)
}

function validateWorkspacePath(p: unknown): { path: string } | { error: string } {
  if (typeof p !== "string" || !p.trim()) return { error: "path folder wajib" }
  const abs = normalizeDir(p.trim())
  let st
  try {
    st = statSync(abs)
  } catch {
    return { error: "folder tidak ditemukan: " + abs }
  }
  if (!st.isDirectory()) return { error: "bukan folder: " + abs }
  return { path: abs }
}

function registerWorkspace(abs: string): WorkspaceEntry {
  const existing = findWorkspace(abs)
  if (existing) return existing
  const entry: WorkspaceEntry = { path: abs, name: basename(abs) || abs }
  saveWorkspaces([...loadWorkspaces(), entry])
  return entry
}

function workspaceView(w: WorkspaceEntry) {
  return {
    path: w.path,
    name: w.name,
    isDefault: workspaceKey(w.path) === workspaceKey(DEFAULT_WORKSPACE.path),
    exists: existsSync(w.path),
  }
}

// Directory aktif sebuah session (location.directory dari SDK), fallback default.
async function sessionDirectory(sessionID: string): Promise<string> {
  try {
    const out: any = await (opencode as any).sessions.get({ sessionID })
    const info = out?.data ?? out
    const dir = info?.location?.directory
    if (typeof dir === "string" && dir) return normalizeDir(dir)
  } catch {}
  return WORKSPACE
}

type ModelRef = { providerID: string; id: string; variant?: string }

function cleanModel(m: any): ModelRef | undefined {
  if (!m || typeof m.providerID !== "string" || typeof m.id !== "string" || !m.providerID || !m.id) return undefined
  const ref: ModelRef = { providerID: m.providerID, id: m.id }
  if (typeof m.variant === "string" && m.variant) ref.variant = m.variant
  return ref
}

function cleanAgent(a: any): string | undefined {
  return typeof a === "string" && /^[\w\-/]+$/.test(a) ? a : undefined
}

// Store setting aplikasi Dikstra sendiri (milestone 16, ADR-016): data/settings.json,
// pola load/save defensif yang sama seperti registry workspace di atas. Fase ini hanya
// model default global yang disimpan di sini; preferensi tampilan tetap di localStorage
// klien, dan config OpenCode tidak ditulis dari server kecuali field shell lewat
// config.update SDK resmi (satu-satunya jalur tulis yang didukung patch SDK).
const SETTINGS_FILE = join(DATA, "settings.json")
type AppSettings = { modelDefault: ModelRef | null }

function loadSettings(): AppSettings {
  try {
    const raw = JSON.parse(readFileSync(SETTINGS_FILE, "utf8"))
    const cleaned = cleanModel(raw?.modelDefault)
    // Variant sengaja dibuang: model default global selalu tanpa variant;
    // thinking level diatur picker per sesi.
    return { modelDefault: cleaned ? { providerID: cleaned.providerID, id: cleaned.id } : null }
  } catch {
    return { modelDefault: null }
  }
}

function saveSettings(settings: AppSettings) {
  try {
    writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2))
  } catch {}
}

/* ---------- writer config global OpenCode (milestone 18, ADR-018) ---------- */

// Cara SDK menaruh model default & disabled model adalah field di config
// global pengguna (~/.config/opencode/opencode.json(c)) — patch API
// config.update tidak mendukung keduanya. Writer ini satu-satunya jalur
// tulis file itu: backup rolling, edit format-preserving via jsonc-parser
// (komentar & formatting dipertahankan — terbukti di spike atas salinan
// config asli), parse-verify sebelum tulis, config rusak ditolak mentah.
const GLOBAL_CONFIG_DIR = process.env.XDG_CONFIG_HOME?.trim()
  ? join(process.env.XDG_CONFIG_HOME.trim(), "opencode")
  : join(homedir(), ".config", "opencode")

function globalConfigPath(): string {
  for (const name of ["opencode.jsonc", "opencode.json"]) {
    const candidate = join(GLOBAL_CONFIG_DIR, name)
    if (existsSync(candidate)) return candidate
  }
  return join(GLOBAL_CONFIG_DIR, "opencode.json")
}

function parseGlobalConfig(text: string): any {
  const errors: unknown[] = []
  const value: any = parseJsonc(text, errors)
  if (errors.length > 0) {
    throw new Error(
      `config global OpenCode tidak valid (${errors.length} error parse) — tidak ada yang ditulis`,
    )
  }
  return value ?? {}
}

function readGlobalConfig(): any {
  const file = globalConfigPath()
  if (!existsSync(file)) return {}
  return parseGlobalConfig(readFileSync(file, "utf8"))
}

function editGlobalConfig(path: string[], value: unknown): any {
  const file = globalConfigPath()
  const existed = existsSync(file)
  const text = existed ? readFileSync(file, "utf8") : "{}\n"
  parseGlobalConfig(text)
  const next = jsoncApplyEdits(
    text,
    jsoncModify(text, path, value, { formattingOptions: { insertSpaces: true, tabSize: 2 } }),
  )
  const parsed = parseGlobalConfig(next)
  mkdirSync(GLOBAL_CONFIG_DIR, { recursive: true })
  if (existed) {
    try {
      writeFileSync(file + ".dikstra-backup", text)
    } catch {}
  }
  writeFileSync(file, next)
  return parsed
}

async function reloadLocationBestEffort() {
  try {
    await (opencode as any).location.reload()
  } catch {}
}

function modelRefFromConfigValue(v: any): ModelRef | null {
  if (typeof v === "string") {
    const slash = v.indexOf("/")
    if (slash <= 0 || slash === v.length - 1) return null
    return { providerID: v.slice(0, slash), id: v.slice(slash + 1) }
  }
  if (v && typeof v === "object" && typeof v.providerID === "string") {
    const id = v.model ?? v.id
    if (typeof id === "string" && id) return { providerID: v.providerID, id }
  }
  return null
}

function rootModelFromGlobalFile(): ModelRef | null {
  try {
    return modelRefFromConfigValue(readGlobalConfig()?.model)
  } catch {
    return null
  }
}

function titleModelFromGlobalFile(): string | null {
  try {
    const ref = modelRefFromConfigValue(readGlobalConfig()?.agents?.title?.model)
    return ref ? `${ref.providerID}/${ref.id}` : null
  } catch {
    return null
  }
}

// Migrasi satu kali (ADR-018): model default lama dari data/settings.json
// ditulis ke root `model` config global bila di sana belum ada. Kegagalan
// migrasi tidak fatal — pickModel() masih menghormati settings.json sesi ini.
function migrateLegacyModelDefault() {
  try {
    if (rootModelFromGlobalFile()) return
    const legacy = loadSettings().modelDefault
    if (!legacy) return
    editGlobalConfig(["model"], `${legacy.providerID}/${legacy.id}`)
    console.log(
      `settings: model default lama (${legacy.providerID}/${legacy.id}) dimigrasi ke root model config global; data/settings.json tidak dibaca lagi`,
    )
  } catch (err) {
    console.warn(
      `settings: migrasi model default ke config global gagal (${err instanceof Error ? err.message : String(err)}) — fallback settings.json tetap dipakai`,
    )
  }
}

async function effectiveDefaultModel(): Promise<ModelRef | null> {
  try {
    const out: any = await (opencode as any).model.default({ location: { directory: WORKSPACE } })
    const d = out?.data ?? null
    if (d && typeof d.providerID === "string" && typeof (d.id ?? d.model) === "string") {
      return { providerID: String(d.providerID), id: String(d.id ?? d.model) }
    }
  } catch {}
  return null
}

// Mode pengiriman pesan saat sesi sedang busy: "steer" disisipkan ke run berjalan
// (dibaca di step berikutnya), "queue" menunggu run selesai.
function cleanDelivery(d: any): "steer" | "queue" | undefined {
  return d === "steer" || d === "queue" ? d : undefined
}

// Lampiran prompt (@mention file & upload) mengikuti bentuk SessionPromptInput SDK:
// files[] berisi { uri, name?, source?, mention? }.
// - Upload dari browser: uri data: dengan source "inline".
// - File workspace (@mention): klien hanya boleh mengirim path relatif di dalam
//   workspace; server yang mengubahnya jadi file:// URI (path absolut ditolak SDK).
const MAX_PROMPT_FILES = 10
const MAX_INLINE_URI_CHARS = 20 * 1024 * 1024 // data URI base64 ±15 MB biner
const MAX_WORKSPACE_FILE_BYTES = 10 * 1024 * 1024

function cleanMention(m: any): { start: number; end: number; text: string } | undefined {
  if (!m || typeof m !== "object") return undefined
  const { start, end, text } = m
  if (!Number.isInteger(start) || !Number.isInteger(end) || typeof text !== "string" || !text) return undefined
  if (start < 0 || end !== start + text.length) return undefined
  return { start, end, text }
}

// relative() mengembalikan path absolut bila target beda drive atau UNC
// (mis. relative("C:\\ws", "D:\\x") === "D:\\x"), jadi cek ".." saja tidak cukup.
// Cek ini leksikal: symlink/junction di dalam rootDir yang menunjuk keluar tetap lolos.
function isInsideDir(rootDir: string, target: string): boolean {
  const inside = relative(rootDir, target)
  return !!inside && !isAbsolute(inside) && inside !== ".." && !inside.startsWith(".." + sep)
}

function cleanPromptFiles(raw: any, rootDir: string = WORKSPACE): { files: any[] } | { error: string } {
  if (raw === undefined || raw === null) return { files: [] }
  if (!Array.isArray(raw)) return { error: "files harus array" }
  if (raw.length > MAX_PROMPT_FILES) return { error: `maksimal ${MAX_PROMPT_FILES} file per pesan` }
  const files: any[] = []
  for (const f of raw) {
    if (!f || typeof f !== "object") return { error: "entri files tidak valid" }
    const name = typeof f.name === "string" && f.name ? f.name.slice(0, 255) : undefined
    let mention: ReturnType<typeof cleanMention>
    if (f.mention !== undefined) {
      mention = cleanMention(f.mention)
      if (!mention) return { error: "mention tidak valid" }
    }
    const uri = typeof f.uri === "string" ? f.uri : ""
    if (uri.startsWith("data:")) {
      if (uri.length > MAX_INLINE_URI_CHARS) return { error: "file lampiran terlalu besar" }
      files.push({ uri, ...(name ? { name } : {}), source: { type: "inline" }, ...(mention ? { mention } : {}) })
      continue
    }
    const rel = typeof f.path === "string" && f.path ? f.path : uri
    if (!rel || rel.includes("://")) return { error: "uri file harus data: (upload) atau path relatif workspace" }
    // Tolak path absolut dari klien sebelum menyentuh filesystem (statSync ke
    // path UNC bisa memicu koneksi SMB keluar).
    const abs = resolve(rootDir, rel)
    if (isAbsolute(rel) || !isInsideDir(rootDir, abs)) {
      return { error: "file di luar workspace tidak boleh dilampirkan: " + rel }
    }
    let st
    try {
      st = statSync(abs)
    } catch {
      return { error: "file workspace tidak ditemukan: " + rel }
    }
    if (!st.isFile()) return { error: "bukan file: " + rel }
    if (st.size > MAX_WORKSPACE_FILE_BYTES) return { error: "file workspace terlalu besar: " + rel }
    const fileUri = pathToFileURL(abs).href
    files.push({ uri: fileUri, name: name ?? basename(abs), source: { type: "uri", uri: fileUri }, ...(mention ? { mention } : {}) })
  }
  return { files }
}

function cleanPromptMentions(raw: any, key: "name" | "id", label: string): { items: any[] } | { error: string } {
  if (raw === undefined || raw === null) return { items: [] }
  if (!Array.isArray(raw)) return { error: `${label} harus array` }
  if (raw.length > 10) return { error: `${label} maksimal 10` }
  const items: any[] = []
  for (const it of raw) {
    if (!it || typeof it !== "object") return { error: `entri ${label} tidak valid` }
    const value = it[key]
    if (typeof value !== "string" || !/^[\w\-/]+$/.test(value)) return { error: `entri ${label} tidak valid` }
    let mention: ReturnType<typeof cleanMention>
    if (it.mention !== undefined) {
      mention = cleanMention(it.mention)
      if (!mention) return { error: "mention tidak valid" }
    }
    items.push({ [key]: value, ...(mention ? { mention } : {}) })
  }
  return { items }
}

// Daftar file workspace buat picker @mention di composer.
// Traversal async (tidak memblokir event loop saat picker mengetik);
// daftar tak-terfilter di-cache per-rootDir dengan TTL pendek dan query
// difilter/diurutkan dari cache itu — file baru dari agent bisa terlambat
// muncul sampai TTL lewat (diterima, TTL hanya 3 detik).
type WorkspaceFileEntry = { path: string; name: string; size: number }
const FILE_LIST_SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  ".venv",
  "venv",
  "dist",
  "target",
  "build",
  ".next",
  "__pycache__",
])
const FILE_LIST_TTL_MS = 3000
const FILE_LIST_MAX = 500
const fileListCache = new Map<string, { expiresAt: number; files: WorkspaceFileEntry[] }>()
const fileListInFlight = new Map<string, Promise<WorkspaceFileEntry[]>>()

async function walkWorkspaceFiles(rootDir: string): Promise<WorkspaceFileEntry[]> {
  const out: WorkspaceFileEntry[] = []
  const walk = async (dir: string, relBase: string, depth: number): Promise<void> => {
    if (depth > 8 || out.length >= FILE_LIST_MAX) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (FILE_LIST_SKIP_DIRS.has(e.name)) continue
      const rel = relBase ? `${relBase}/${e.name}` : e.name
      if (e.isDirectory()) {
        await walk(join(dir, e.name), rel, depth + 1)
      } else if (e.isFile()) {
        let size = 0
        try {
          size = (await stat(join(dir, e.name))).size
        } catch {}
        out.push({ path: rel, name: e.name, size })
      }
      if (out.length >= FILE_LIST_MAX) return
    }
  }
  await walk(rootDir, "", 0)
  return out.sort((a, b) => a.path.localeCompare(b.path))
}

async function listWorkspaceFiles(rootDir: string, query: string): Promise<WorkspaceFileEntry[]> {
  const cached = fileListCache.get(rootDir)
  let all: WorkspaceFileEntry[]
  if (cached && cached.expiresAt > Date.now()) {
    all = cached.files
  } else {
    let pending = fileListInFlight.get(rootDir)
    if (!pending) {
      pending = walkWorkspaceFiles(rootDir)
        .then((files) => {
          fileListCache.set(rootDir, { expiresAt: Date.now() + FILE_LIST_TTL_MS, files })
          return files
        })
        .finally(() => {
          fileListInFlight.delete(rootDir)
        })
      fileListInFlight.set(rootDir, pending)
    }
    all = await pending
  }
  const q = query.toLowerCase()
  return q ? all.filter((f) => f.path.toLowerCase().includes(q)) : [...all]
}

function variantIds(raw: any): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((v) => (typeof v === "string" ? v : v?.id))
      .filter((v): v is string => typeof v === "string" && !!v)
  }
  if (raw && typeof raw === "object") return Object.keys(raw)
  return []
}

async function pickModel(): Promise<ModelRef> {
  // Rantai default cara SDK (ADR-018): root `model` config global ->
  // settings.json lama (hanya bila migrasi startup gagal) -> model pertama
  // dari config. Env DIKSTRA_MODEL sudah dicabut di milestone 16.
  const rootModel = rootModelFromGlobalFile()
  if (rootModel) return rootModel
  const savedDefault = loadSettings().modelDefault
  if (savedDefault) return savedDefault
  try {
    const docs = (await opencode.config.get()) as any[]
    for (const doc of docs) {
      const providers = doc?.info?.providers ?? {}
      for (const [providerID, provider] of Object.entries<any>(providers)) {
        const models = provider?.models ?? {}
        const firstKey = Object.keys(models)[0]
        if (firstKey) return { providerID, id: models[firstKey]?.modelID ?? firstKey }
      }
    }
  } catch (err) {
    throw new Error(
      `Tidak ada model yang bisa dipilih: gagal membaca konfigurasi provider (${err instanceof Error ? err.message : String(err)}). ` +
        "Pilih model default di menu Pengaturan atau konfigurasi provider dan model di ~/.config/opencode/opencode.json."
    )
  }
  throw new Error(
    "Tidak ada model terkonfigurasi: model default menu kosong dan config tidak menyediakan provider/model. " +
      "Pilih model default di menu Pengaturan atau konfigurasi provider dan model di ~/.config/opencode/opencode.json (model pertama dari config dipakai otomatis)."
  )
}

migrateLegacyModelDefault()
const model = await pickModel()
console.log(`model: ${model.providerID}/${model.id}`)

async function listModels() {
  const seen = new Set<string>()
  const providers: Array<{ providerID: string; name: string; models: Array<{ id: string; name: string; variants: string[] }> }> = []
  try {
    const docs = (await opencode.config.get()) as any[]
    for (const doc of docs) {
      const configured = doc?.info?.providers ?? {}
      for (const [providerID, provider] of Object.entries<any>(configured)) {
        if (seen.has(providerID)) continue
        const models = Object.entries<any>(provider?.models ?? {}).map(([key, m]) => ({
          id: m?.modelID ?? key,
          name: m?.name ?? key,
          variants: variantIds(m?.variants),
        }))
        if (!models.length) continue
        seen.add(providerID)
        providers.push({ providerID, name: provider?.name ?? providerID, models })
      }
    }
  } catch {}

  // Variant (tingkat thinking) bersifat per-model di katalog OpenCode; perkaya dari model.list bila tersedia.
  try {
    const out: any = await (opencode as any).model.list({ location: { directory: WORKSPACE } })
    const catalog: any[] = out?.data ?? out ?? []
    const byRef = new Map<string, string[]>()
    for (const m of catalog) {
      const variants = variantIds(m?.variants)
      if (!variants.length || !m?.providerID) continue
      if (m.id) byRef.set(`${m.providerID}/${m.id}`, variants)
      if (m.modelID && m.modelID !== m.id) byRef.set(`${m.providerID}/${m.modelID}`, variants)
    }
    for (const p of providers) {
      for (const m of p.models) {
        const found = byRef.get(`${p.providerID}/${m.id}`)
        if (found) m.variants = [...found, ...m.variants.filter((v) => !found.includes(v))]
      }
    }
    if (!providers.length && catalog.length) {
      const grouped = new Map<string, { providerID: string; name: string; models: Array<{ id: string; name: string; variants: string[] }> }>()
      for (const m of catalog) {
        if (!m?.providerID || !m?.id) continue
        let group = grouped.get(m.providerID)
        if (!group) {
          group = { providerID: m.providerID, name: m.providerID, models: [] }
          grouped.set(m.providerID, group)
        }
        group.models.push({ id: m.id, name: m.name ?? m.id, variants: variantIds(m?.variants) })
      }
      providers.push(...grouped.values())
    }
  } catch {}

  // Model tanpa daftar variant di katalog/config tetap punya tier thinking generik
  // (Default/Low/Medium/High) yang diresolve provider package — sama seperti selector di TUI.
  for (const p of providers) {
    for (const m of p.models) {
      if (!m.variants.length) m.variants = ["low", "medium", "high"]
    }
  }
  return providers
}

// Limit context dari config user. Dipakai sebagai fallback karena
// contextUsage SDK bisa mengembalikan limit 0 untuk model custom provider.
async function configuredModelLimit(providerID: string, id: string): Promise<number> {
  try {
    const docs = (await opencode.config.get()) as any[]
    for (const doc of docs) {
      const providers = doc?.info?.providers ?? {}
      const models = providers?.[providerID]?.models ?? {}
      for (const [key, m] of Object.entries<any>(models)) {
        if (key === id || m?.modelID === id) {
          const limit = Number(m?.limit?.context)
          if (Number.isFinite(limit) && limit > 0) return limit
        }
      }
    }
  } catch {}
  return 0
}

async function listAgents() {
  try {
    const out: any = await (opencode as any).agent.list({ location: { directory: WORKSPACE } })
    const list: any[] = out?.data ?? out ?? []
    const agents = list
      .filter((a) => a && typeof a.id === "string" && !a.hidden && (a.mode === "primary" || a.mode === "all" || !a.mode))
      .map((a) => ({ id: a.id, name: typeof a.name === "string" && a.name ? a.name : a.id }))
    if (agents.length) return agents
  } catch {}
  return [
    { id: "build", name: "Build" },
    { id: "plan", name: "Plan" },
  ]
}

/* ---------- Pengaturan fase 1 (milestone 16, ADR-016) ---------- */

async function currentShell(): Promise<string | null> {
  try {
    const docs: any = await opencode.config.get()
    const list: any[] = Array.isArray(docs) ? docs : []
    const doc = list.find((d) => typeof d?.info?.shell === "string")
    return typeof doc?.info?.shell === "string" ? doc.info.shell : null
  } catch {
    return null
  }
}

async function listShellOptions(): Promise<Array<{ path: string; name: string; acceptable: boolean }>> {
  const out: any = await (opencode as any).config.shells()
  const list: any[] = Array.isArray(out) ? out : (out?.data ?? [])
  return list
    .filter((s) => s && typeof s.path === "string" && s.path)
    .map((s) => ({
      path: String(s.path),
      name: typeof s.name === "string" && s.name ? s.name : String(s.path),
      acceptable: s.acceptable !== false,
    }))
}

async function listConnectedIntegrations(): Promise<Array<{ id: string; name: string; connections: number }>> {
  const out: any = await (opencode as any).integration.list({ location: { directory: WORKSPACE } })
  const list: any[] = out?.data ?? out ?? []
  return list
    .filter((i: any) => i && Array.isArray(i.connections) && i.connections.length > 0)
    .map((i: any) => ({
      id: String(i.id),
      name: typeof i.name === "string" && i.name ? i.name : String(i.id),
      connections: i.connections.length,
    }))
}

async function listSavedPermissions(): Promise<
  Array<{ id: string; action: string; resource: string; projectID: string | null; created: number | null }>
> {
  const out: any = await (opencode as any).permission.saved.list({})
  const list: any[] = Array.isArray(out) ? out : (out?.data ?? [])
  return list
    .filter((p: any) => p && typeof p.id === "string" && p.id)
    .map((p: any) => ({
      id: String(p.id),
      action: typeof p.action === "string" ? p.action : "?",
      resource: typeof p.resource === "string" ? p.resource : "?",
      projectID: typeof p.projectID === "string" ? p.projectID : null,
      created: Number.isFinite(Number(p.time?.created)) ? Number(p.time.created) : null,
    }))
}

function connectionStatus(c: any): { status: string | null; message: string | null } {
  return {
    status: typeof c?.status?.status === "string" ? c.status.status : null,
    message: typeof c?.status?.message === "string" ? c.status.message : null,
  }
}

// Halaman Providers (milestone 18, ADR-018): connection per integration dari
// integration.list, digabung flag aktif dari credential.list. Secret TIDAK
// pernah diteruskan — hanya metadata connection (id/label/method/status).
async function listConnectedProviders() {
  const [intsOut, credsOut] = await Promise.all([
    (opencode as any).integration.list({ location: { directory: WORKSPACE } }),
    (opencode as any).credential.list().catch(() => []),
  ])
  const creds: any[] = Array.isArray(credsOut) ? credsOut : (credsOut?.data ?? [])
  const activeById = new Map<string, boolean>()
  for (const c of creds) {
    if (c && typeof c.id === "string") activeById.set(String(c.id), c.active === true)
  }
  const ints: any[] = intsOut?.data ?? intsOut ?? []
  return ints
    .filter((i: any) => i && Array.isArray(i.connections) && i.connections.length > 0)
    .map((i: any) => ({
      id: String(i.id),
      name: typeof i.name === "string" && i.name ? i.name : String(i.id),
      connections: i.connections.map((c: any) =>
        c?.type === "env"
          ? { type: "env" as const, name: String(c.name ?? ""), ...connectionStatus(c) }
          : {
              type: "credential" as const,
              id: String(c?.id ?? ""),
              label: typeof c?.label === "string" ? c.label : "",
              method: String(c?.method ?? ""),
              active: activeById.get(String(c?.id)) ?? false,
              ...connectionStatus(c),
            },
      ),
    }))
}

// Subset "popular" mengikuti screenshot desktop (kurasi desktop tidak ada di
// SDK); pencarian teks menyasar seluruh katalog integration yang belum terhubung.
const POPULAR_PROVIDER_IDS = ["anthropic", "openai", "github-copilot", "google", "claude-agent"]

async function listProviderCatalog(q: string) {
  const out: any = await (opencode as any).integration.list({ location: { directory: WORKSPACE } })
  const ints: any[] = out?.data ?? out ?? []
  const available = ints
    .filter((i: any) => i && Array.isArray(i.connections) && i.connections.length === 0)
    .map((i: any) => ({
      id: String(i.id),
      name: typeof i.name === "string" && i.name ? i.name : String(i.id),
      methods: (Array.isArray(i.methods) ? i.methods : []).map((m: any) => ({
        type: String(m?.type ?? ""),
        ...(typeof m?.id === "string" ? { id: m.id } : {}),
        ...(typeof m?.label === "string" ? { label: m.label } : {}),
        ...(m?.form ? { form: m.form } : {}),
      })),
    }))
  const query = q.trim().toLowerCase()
  if (!query) return available.filter((i: any) => POPULAR_PROVIDER_IDS.includes(i.id))
  return available
    .filter((i: any) => i.id.toLowerCase().includes(query) || i.name.toLowerCase().includes(query))
    .slice(0, 30)
}

// Halaman Models (milestone 18): model.list SDK apa adanya per location,
// nama provider dari provider.list, default efektif SDK, dan title model
// dari file config global (sumber kebenaran yang baru saja ditulis patch).
async function listSettingsModels() {
  const [modelsOut, providersOut] = await Promise.all([
    (opencode as any).model.list({ location: { directory: WORKSPACE } }),
    (opencode as any).provider.list({ location: { directory: WORKSPACE } }).catch(() => null),
  ])
  const models: any[] = modelsOut?.data ?? modelsOut ?? []
  const providers: any[] = providersOut?.data ?? []
  const mapped = models.map((m: any) => ({
    id: String(m.id),
    providerID: String(m.providerID),
    name: typeof m.name === "string" && m.name ? m.name : String(m.id),
    enabled: m.enabled === true,
    status: typeof m.status === "string" ? m.status : null,
    family: typeof m.family === "string" ? m.family : null,
    type: typeof m.type === "string" ? m.type : null,
    variants: variantIds(m.variants),
  }))
  // Model disabled:true hilang dari model.list SDK; tanpa ini UI tidak bisa
  // menghidupkannya kembali. Tambahkan baris enabled=false dari config file
  // agar toggle tetap terlihat dan bisa dibalik (perilaku halaman Models desktop).
  try {
    const cfgProviders = readGlobalConfig()?.providers ?? {}
    const known = new Set(mapped.map((m) => `${m.providerID}/${m.id}`))
    for (const [providerID, provider] of Object.entries<any>(cfgProviders)) {
      for (const [modelID, modelCfg] of Object.entries<any>(provider?.models ?? {})) {
        if (modelCfg?.disabled !== true || known.has(`${providerID}/${modelID}`)) continue
        mapped.push({
          id: String(modelID),
          providerID: String(providerID),
          name: typeof modelCfg?.name === "string" && modelCfg.name ? modelCfg.name : String(modelID),
          enabled: false,
          status: null,
          family: null,
          type: null,
          variants: [],
        })
      }
    }
  } catch {}
  return {
    models: mapped,
    providers: providers.map((p: any) => ({
      id: String(p.id),
      name: typeof p.name === "string" && p.name ? p.name : String(p.id),
    })),
    defaultModel: await effectiveDefaultModel(),
    titleModel: titleModelFromGlobalFile(),
  }
}

const ASK_SHELL = process.env.DIKSTRA_ASK_SHELL === "1"
const defaultPermissions = ASK_SHELL
  ? [{ action: "shell", resource: "*", effect: "ask" as const }]
  : undefined

const encoder = new TextEncoder()
const clients = new Set<ReadableStreamDefaultController<Uint8Array>>()

function send(controller: ReadableStreamDefaultController<Uint8Array>, payload: string) {
  try {
    controller.enqueue(encoder.encode(payload))
    return true
  } catch {
    return false
  }
}

function broadcast(event: unknown) {
  const payload = `data: ${JSON.stringify(event)}\n\n`
  for (const controller of clients) {
    if (!send(controller, payload)) clients.delete(controller)
  }
}

const pumpAbort = new AbortController()
void (async () => {
  let attempt = 0
  while (!pumpAbort.signal.aborted) {
    let gotEvent = false
    try {
      for await (const event of opencode.events.subscribe({ signal: pumpAbort.signal })) {
        if (!gotEvent) {
          gotEvent = true
          attempt = 0
        }
        broadcast(event)
      }
      if (!gotEvent) throw new Error("event stream ended before any event")
    } catch (err) {
      if (pumpAbort.signal.aborted) break
      attempt += 1
      const delay = Math.min(1000 * 2 ** (attempt - 1), 30000)
      console.error(`event pump stopped (attempt ${attempt}, retry in ${delay}ms):`, err)
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
})()

setInterval(() => {
  for (const controller of clients) {
    if (!send(controller, ": ping\n\n")) clients.delete(controller)
  }
}, 15000).unref?.()

function json(data: unknown, status = 200) {
  return Response.json(data, { status })
}

function fail(err: unknown, status = 500) {
  const message = err instanceof Error ? err.message : String(err)
  console.error(message)
  return json({ error: message }, err instanceof HttpError ? err.status : status)
}

/* ---------- guard akses lokal (milestone 7, ADR-007) ---------- */

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const PORT = Number(process.env.PORT ?? 3000)
const HOST = process.env.DIKSTRA_HOST?.trim() || "127.0.0.1"
const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"])
const isLoopbackHost = (h: string) => LOOPBACK_HOSTNAMES.has(h) || h === "::1"
const isWildcardHost = (h: string) => h === "0.0.0.0" || h === "::" || h === "[::]"

// Hostname yang sah di header Host: loopback, plus alamat spesifik DIKSTRA_HOST
// bila sengaja di-bind ke luar loopback. Hostname lain ditolak (anti DNS-rebinding).
const ALLOWED_HOSTNAMES = new Set(LOOPBACK_HOSTNAMES)
if (!isLoopbackHost(HOST) && !isWildcardHost(HOST)) {
  ALLOWED_HOSTNAMES.add(HOST.includes(":") && !HOST.startsWith("[") ? `[${HOST.toLowerCase()}]` : HOST.toLowerCase())
}

// Origin Vite dev server (app/web, strictPort) yang mem-proxy /api/* ke server ini.
const DEV_ORIGINS = new Set(["http://localhost:5173", "http://127.0.0.1:5173"])

function hostAllowed(url: URL): boolean {
  const port = url.port ? Number(url.port) : 80
  return port === PORT && ALLOWED_HOSTNAMES.has(url.hostname.toLowerCase())
}

// Origin hanya ada bila request datang dari browser. Tanpa Origin (curl, skrip
// lokal) request dipercaya; dengan Origin, harus same-origin atau Vite dev.
function originAllowed(req: Request, url: URL): boolean {
  const origin = req.headers.get("origin")
  if (origin === null) return true
  if (origin === url.origin) return true
  return DEV_ORIGINS.has(origin)
}

// Body POST wajib application/json: request text/plain lintas origin tidak kena
// preflight CORS, application/json kena — dan server tidak membalas header CORS.
async function readJson<T>(req: Request, opts: { lenient?: boolean } = {}): Promise<T> {
  const type = (req.headers.get("content-type") ?? "").toLowerCase()
  if (!type.startsWith("application/json")) {
    throw new HttpError(415, "Content-Type harus application/json")
  }
  const text = await req.text()
  if (!text.trim()) return {} as T
  try {
    return JSON.parse(text) as T
  } catch (err) {
    if (opts.lenient) return {} as T
    throw err
  }
}

const server = Bun.serve({
  hostname: HOST,
  port: PORT,
  idleTimeout: 0,
  async fetch(req) {
    const url = new URL(req.url)

    if (url.pathname.startsWith("/api/")) {
      if (!hostAllowed(url)) return json({ error: "host tidak diizinkan" }, 403)
      if (!originAllowed(req, url)) return json({ error: "origin tidak diizinkan" }, 403)
    }
    // Frontend hasil build (app/web/dist) — satu-satunya frontend sejak
    // cutover milestone 6. Aset statis build disajikan dari dist/,
    // request /api/* tidak pernah jatuh ke blok ini.
    const distDir = join(import.meta.dir, "web", "dist")
    if (url.pathname === "/") {
      const distIndex = join(distDir, "index.html")
      if (!existsSync(distIndex)) {
        return new Response(
          "Frontend belum dibangun. Jalankan `bun run build` di folder app/web/ lalu muat ulang halaman ini.",
          { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } },
        )
      }
      return new Response(Bun.file(distIndex))
    }
    if (!url.pathname.startsWith("/api/")) {
      const relPath = url.pathname.replace(/^\/+/, "")
      if (relPath) {
        const filePath = join(distDir, relPath)
        if (isInsideDir(distDir, filePath) && existsSync(filePath) && statSync(filePath).isFile()) {
          return new Response(Bun.file(filePath))
        }
      }
    }

    if (url.pathname === "/api/events") {
      let controller: ReadableStreamDefaultController<Uint8Array>
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          controller = c
          clients.add(c)
          send(c, `data: ${JSON.stringify({ type: "server.connected" })}\n\n`)
        },
        cancel() {
          clients.delete(controller)
        },
      })
      return new Response(stream, {
        headers: {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
          connection: "keep-alive",
        },
      })
    }

    if (url.pathname === "/api/session" && req.method === "POST") {
      try {
        const body = (await readJson(req, { lenient: true })) as {
          model?: ModelRef
          agent?: string
          directory?: unknown
        }
        let directory = WORKSPACE
        if (body.directory !== undefined && body.directory !== null && body.directory !== "") {
          if (typeof body.directory !== "string") return json({ error: "directory workspace tidak valid" }, 422)
          const ws = findWorkspace(body.directory)
          if (!ws) return json({ error: "workspace belum terdaftar: " + body.directory }, 422)
          directory = ws.path
        }
        const agent = cleanAgent(body.agent)
        // Default berjenjang cara SDK (ADR-018): pilihan eksplisit klien ->
        // root `model` config global (dibaca dari file saat sesi dibuat) ->
        // model hasil pickModel() startup sebagai fallback terakhir.
        const modelRef = cleanModel(body.model) ?? rootModelFromGlobalFile() ?? model
        const session = await opencode.sessions.create({
          location: { directory },
          agent,
          model: modelRef,
          // Kebijakan permission milik server (DIKSTRA_ASK_SHELL); klien tidak boleh melonggarkannya.
          permissions: defaultPermissions,
        })
        return json({ sessionID: session.id, model: modelRef, agent: agent ?? (session as any).agent ?? null, directory })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/session/active" && req.method === "GET") {
      const sessionID = url.searchParams.get("sessionID")
      if (!sessionID) return json({ error: "sessionID wajib" }, 422)
      try {
        // SDK: GET /api/session/active di server embedded mengembalikan
        // Record<sessionID, {type:"running"}> untuk sesi yang agent-nya
        // sedang berjalan di proses ini; sesi yang tidak ada di record = idle.
        const result: any = await opencode.sessions.active()
        const activeMap: any = result?.data ?? result
        let active = false
        if (Array.isArray(activeMap)) active = activeMap.includes(sessionID)
        else if (activeMap instanceof Set) active = activeMap.has(sessionID)
        else if (activeMap && typeof activeMap === "object") {
          active = (activeMap as Record<string, unknown>)[sessionID] !== undefined
        }
        return json({ active })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/sessions" && req.method === "GET") {
      try {
        const archived = url.searchParams.get("archived") === "1"
        const seenIds = new Set<string>()
        const all: any[] = []
        for (const ws of registeredWorkspaces()) {
          try {
            // Batas per workspace dinaikkan 50 -> 500 dan irisan total lama
            // dihilangkan (milestone 12 task 1): sesi lama tidak lagi dibuang
            // diam-diam dari daftar. Pagination sejati ditunda sampai jumlah
            // sesi nyata mendekati batas ini (keputusan terbuka ADR-012).
            const list = await opencode.sessions.list({ directory: ws.path, order: "desc", limit: 500, archived })
            for (const s of list.data as any[]) {
              if (seenIds.has(s.id)) continue
              seenIds.add(s.id)
              all.push({
                id: s.id,
                title: s.title ?? null,
                created: s.time.created,
                updated: s.time.updated,
                agent: (s as any).agent ?? null,
                model: (s as any).model ?? null,
                revert: (s as any).revert ?? null,
                directory: typeof s.location?.directory === "string" ? normalizeDir(s.location.directory) : ws.path,
              })
            }
          } catch {}
        }
        all.sort((a, b) => b.updated - a.updated)
        return json(all)
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/session/archive" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { sessionID: string; archived: boolean }
        if (!body.sessionID) return json({ error: "sessionID wajib" }, 422)
        await opencode.sessions.update({ sessionID: body.sessionID, archived: body.archived !== false })
        return json({ ok: true })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/session/delete" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { sessionID: string }
        if (!body.sessionID) return json({ error: "sessionID wajib" }, 422)
        await opencode.sessions.remove({ sessionID: body.sessionID })
        return json({ ok: true })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/messages" && req.method === "GET") {
      const sessionID = url.searchParams.get("sessionID")
      if (!sessionID) return json({ error: "sessionID wajib" }, 422)
      try {
        const list = await opencode.message.list({ sessionID, order: "asc" })
        return json(list.data)
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/context" && req.method === "GET") {
      try {
        const sessionID = url.searchParams.get("sessionID")
        if (!sessionID) return json({ error: "sessionID wajib" }, 422)
        const out: any = await (opencode as any).experimental.session.contextUsage({
          sessionID,
          topItems: 20,
          includeText: false,
        })
        const usage: any = out?.data ?? out
        const num = (v: any) => (typeof v === "number" && Number.isFinite(v) ? v : 0)
        const sumTokens = (parts: any) =>
          Array.isArray(parts) ? parts.reduce((acc: number, p: any) => acc + num(p?.tokens), 0) : 0
        const partRows = (parts: any) =>
          (Array.isArray(parts) ? parts : []).map((p: any) => ({
            label: typeof p?.label === "string" ? p.label : "Bagian prompt",
            source: typeof p?.source === "string" ? p.source : null,
            tokens: num(p?.tokens),
            chars: num(p?.chars),
          }))
        const modelRef = usage?.window?.model
        const sdkLimit = num(usage?.window?.limit)
        const limit =
          sdkLimit ||
          (modelRef?.providerID && modelRef?.id
            ? await configuredModelLimit(modelRef.providerID, modelRef.id)
            : 0)
        return json({
          sessionID: typeof usage?.sessionID === "string" ? usage.sessionID : sessionID,
          source: typeof usage?.prompt?.source === "string" ? usage.prompt.source : null,
          estimatedTotal: num(usage?.estimatedTotal),
          window: {
            measured: num(usage?.window?.measured),
            limit,
            limitSource: sdkLimit ? "sdk" : limit ? "config" : null,
            compactionTrigger: num(usage?.window?.compactionTrigger),
            reserve: num(usage?.window?.reserve),
            lastOutput: num(usage?.window?.lastOutput),
            lastReasoning: num(usage?.window?.lastReasoning),
            model: usage?.window?.model ?? null,
          },
          systemTokens: sumTokens(usage?.prompt?.system),
          toolTokens: sumTokens(usage?.prompt?.tools),
          prompt: {
            system: partRows(usage?.prompt?.system),
            tools: partRows(usage?.prompt?.tools),
          },
          buckets: (Array.isArray(usage?.buckets) ? usage.buckets : [])
            .map((b: any) => ({
              id: typeof b?.id === "string" ? b.id : "unknown",
              tokens: num(b?.tokens),
              count: num(b?.count),
              items: (Array.isArray(b?.items) ? b.items : []).slice(0, 10).map((it: any) => ({
                id: typeof it?.id === "string" ? it.id : null,
                label: typeof it?.label === "string" ? it.label : "Item konteks",
                tokens: num(it?.tokens),
                chars: num(it?.chars),
              })),
            }))
            .filter((b: any) => b.tokens > 0)
            .sort((a: any, b: any) => b.tokens - a.tokens),
          cache: usage?.cache ?? null,
          media: usage?.media ?? null,
          compacted: !!usage?.compacted,
          compactionCount: num(usage?.compactionCount),
        })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/permissions" && req.method === "GET") {
      const sessionID = url.searchParams.get("sessionID")
      if (!sessionID) return json({ error: "sessionID wajib" }, 422)
      try {
        const dir = await sessionDirectory(sessionID)
        const list = await opencode.permission.request.list({ location: { directory: dir } })
        return json(list.data.filter((p) => p.sessionID === sessionID))
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/models" && req.method === "GET") {
      try {
        return json(await listModels())
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/agents" && req.method === "GET") {
      try {
        return json(await listAgents())
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/agent" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { sessionID: string; agent: string }
        const agent = cleanAgent(body.agent)
        if (!body.sessionID || !agent) return json({ error: "sessionID dan agent wajib" }, 422)
        await opencode.sessions.switchAgent({ sessionID: body.sessionID, agent })
        return json({ ok: true, agent })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/model" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { sessionID: string; model: ModelRef }
        const modelRef = cleanModel(body.model)
        if (!body.sessionID || !modelRef) return json({ error: "sessionID dan model wajib" }, 422)
        await opencode.sessions.switchModel({ sessionID: body.sessionID, model: modelRef })
        return json({ ok: true, model: modelRef })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/settings" && req.method === "GET") {
      // Izin shell (`askShellEnabled`) hanya status: saklarnya milik env server
      // (DIKSTRA_ASK_SHELL, ADR-007), tidak ada jalur melonggarkannya dari klien.
      // Model default sekarang root `model` config global (ADR-018).
      return json({ modelDefault: rootModelFromGlobalFile(), askShellEnabled: ASK_SHELL })
    }

    if (url.pathname === "/api/settings/model" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { model?: unknown }
        if (body.model === null) {
          editGlobalConfig(["model"], undefined)
          await reloadLocationBestEffort()
          return json({ ok: true, modelDefault: null })
        }
        const modelRef = cleanModel(body.model)
        if (!modelRef) return json({ error: "model tidak valid" }, 422)
        const catalog = await listModels()
        const exists = catalog.some(
          (p) => p.providerID === modelRef.providerID && p.models.some((m) => m.id === modelRef.id),
        )
        if (!exists) {
          return json({ error: `model tidak ada di katalog server: ${modelRef.providerID}/${modelRef.id}` }, 422)
        }
        const modelDefault = { providerID: modelRef.providerID, id: modelRef.id }
        editGlobalConfig(["model"], `${modelDefault.providerID}/${modelDefault.id}`)
        await reloadLocationBestEffort()
        return json({ ok: true, modelDefault })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/settings/integrations" && req.method === "GET") {
      try {
        return json(await listConnectedIntegrations())
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/settings/usage-limits" && req.method === "GET") {
      // Best-effort: grup experimental SDK; tidak tersedia untuk kebanyakan provider.
      try {
        const out: any = await (opencode as any).experimental.usage.limits({
          location: { directory: WORKSPACE },
        })
        // Envelope SDK berbentuk { location, data } dan data boleh null
        // (provider tidak menyediakan limits) — null ?? out akan salah
        // mengembalikan seluruh envelope, jadi cek undefined secara eksplisit.
        const limits = out && typeof out === "object" && "data" in out ? out.data : (out ?? null)
        return json({ limits: limits ?? null })
      } catch {
        return json({ limits: null })
      }
    }

    if (url.pathname === "/api/settings/server-info" && req.method === "GET") {
      try {
        const info: any = await (opencode as any).server.info()
        return json({
          version: typeof info?.version === "string" ? info.version : null,
          hostname: typeof info?.hostname === "string" ? info.hostname : null,
        })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/settings/shells" && req.method === "GET") {
      try {
        return json({ shells: await listShellOptions(), current: await currentShell() })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/settings/shell" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { shell?: unknown }
        if (body.shell !== null && typeof body.shell !== "string") {
          return json({ error: "shell harus string path atau null" }, 422)
        }
        const value = body.shell as string | null
        if (value !== null) {
          const options = await listShellOptions()
          if (options.length > 0 && !options.some((s) => s.path === value)) {
            return json({ error: "shell tidak ada di daftar shell server: " + value }, 422)
          }
        }
        // config.update adalah jalur tulis resmi SDK (PATCH experimental/config);
        // spike Task 1 memverifikasi bentuk patch ini diterima server embedded.
        await (opencode as any).config.update({ shell: value })
        return json({ ok: true, shell: value })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/settings/permissions/saved" && req.method === "GET") {
      try {
        return json(await listSavedPermissions())
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/settings/permissions/saved/remove" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { id?: unknown }
        if (typeof body.id !== "string" || !body.id) return json({ error: "id izin tersimpan wajib" }, 422)
        await (opencode as any).permission.saved.remove({ id: body.id })
        return json({ ok: true })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/settings/reload" && req.method === "POST") {
      try {
        await (opencode as any).location.reload()
        return json({ ok: true })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/settings/providers" && req.method === "GET") {
      try {
        return json({ connected: await listConnectedProviders() })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/settings/providers/catalog" && req.method === "GET") {
      try {
        return json({ providers: await listProviderCatalog(url.searchParams.get("q") ?? "") })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/settings/providers/connect-key" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { integrationID?: unknown; key?: unknown; answer?: unknown }
        if (typeof body.integrationID !== "string" || !body.integrationID) {
          return json({ error: "integrationID wajib" }, 422)
        }
        if (typeof body.key !== "string" || !body.key) return json({ error: "API key wajib" }, 422)
        const answer =
          body.answer && typeof body.answer === "object" && !Array.isArray(body.answer)
            ? (body.answer as Record<string, unknown>)
            : undefined
        await (opencode as any).integration.connect.key({
          integrationID: body.integrationID,
          location: { directory: WORKSPACE },
          key: body.key,
          ...(answer && Object.keys(answer).length > 0 ? { answer } : {}),
        })
        await reloadLocationBestEffort()
        return json({ ok: true })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/settings/providers/credential-activate" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { credentialID?: unknown }
        if (typeof body.credentialID !== "string" || !body.credentialID) {
          return json({ error: "credentialID wajib" }, 422)
        }
        await (opencode as any).credential.activate({ credentialID: body.credentialID })
        return json({ ok: true })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/settings/providers/credential-remove" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { credentialID?: unknown }
        if (typeof body.credentialID !== "string" || !body.credentialID) {
          return json({ error: "credentialID wajib" }, 422)
        }
        await (opencode as any).credential.remove({ credentialID: body.credentialID })
        await reloadLocationBestEffort()
        return json({ ok: true })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/settings/models" && req.method === "GET") {
      try {
        return json(await listSettingsModels())
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/settings/title-model" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { model?: unknown }
        if (body.model !== null && typeof body.model !== "string") {
          return json({ error: "model harus string provider/model atau null" }, 422)
        }
        const value = body.model as string | null
        if (value !== null && !modelRefFromConfigValue(value)) {
          return json({ error: "format model tidak valid (provider/model)" }, 422)
        }
        // Jalur resmi SDK: patch agents.title.model (satu dari 3 field patch API).
        await (opencode as any).config.update({ agents: { title: { model: value } } })
        await reloadLocationBestEffort()
        return json({ ok: true, titleModel: titleModelFromGlobalFile() })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/settings/model-disabled" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { providerID?: unknown; modelID?: unknown; disabled?: unknown }
        if (typeof body.providerID !== "string" || !body.providerID || /[\s/]/.test(body.providerID)) {
          return json({ error: "providerID tidak valid" }, 422)
        }
        if (typeof body.modelID !== "string" || !body.modelID) {
          return json({ error: "modelID wajib" }, 422)
        }
        if (typeof body.disabled !== "boolean") return json({ error: "disabled harus boolean" }, 422)
        editGlobalConfig(
          ["providers", body.providerID, "models", body.modelID, "disabled"],
          body.disabled ? true : undefined,
        )
        await reloadLocationBestEffort()
        // Reload katalog SDK bersifat async (terverifikasi: list sesaat setelah
        // edit masih menampilkan state lama). Tunggu sampai model.list
        // konsisten dengan edit ini agar UI tidak kedip balik ke state lama.
        for (let attempt = 0; attempt < 50; attempt++) {
          const fresh = await listSettingsModels().catch(() => null)
          if (!fresh) {
            await new Promise((resolve) => setTimeout(resolve, 100))
            continue
          }
          const m = fresh.models.find(
            (x: any) => x.providerID === body.providerID && x.id === body.modelID,
          )
          const settled = body.disabled ? !m || m.enabled !== true : !!m && m.enabled === true
          if (settled) break
          await new Promise((resolve) => setTimeout(resolve, 100))
        }
        return json({ ok: true, providerID: body.providerID, modelID: body.modelID, disabled: body.disabled })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/workspaces" && req.method === "GET") {
      return json(registeredWorkspaces().map(workspaceView))
    }

    if (url.pathname === "/api/workspaces" && req.method === "POST") {
      try {
        const body = (await readJson(req, { lenient: true })) as { path?: unknown }
        const checked = validateWorkspacePath(body.path)
        if ("error" in checked) return json({ error: checked.error }, 422)
        return json(workspaceView(registerWorkspace(checked.path)))
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/workspaces/pick" && req.method === "POST") {
      try {
        if (process.platform !== "win32") {
          return json({ error: "dialog folder hanya tersedia di Windows — ketik path manual" }, 501)
        }
        const script =
          "Add-Type -AssemblyName System.Windows.Forms; " +
          "$d = New-Object System.Windows.Forms.FolderBrowserDialog; " +
          "$d.Description = 'Pilih folder workspace untuk Dikstra'; " +
          "$d.ShowNewFolderButton = $true; " +
          "if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.WriteLine($d.SelectedPath) }"
        const proc = Bun.spawn(["powershell", "-NoProfile", "-STA", "-Command", script], {
          stdout: "pipe",
          stderr: "ignore",
        })
        const text = await new Response(proc.stdout).text()
        await proc.exited
        const picked = text
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .pop()
        if (!picked) return json({ workspace: null, cancelled: true })
        const checked = validateWorkspacePath(picked)
        if ("error" in checked) return json({ error: checked.error }, 422)
        return json({ workspace: workspaceView(registerWorkspace(checked.path)), cancelled: false })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/workspaces/remove" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { path?: unknown }
        if (typeof body.path !== "string" || !body.path.trim()) {
          return json({ error: "path workspace wajib" }, 422)
        }
        const key = workspaceKey(body.path)
        if (key === workspaceKey(DEFAULT_WORKSPACE.path)) {
          return json({ error: "workspace default tidak bisa dihapus" }, 422)
        }
        const registered = loadWorkspaces()
        if (!registered.some((w) => workspaceKey(w.path) === key)) {
          return json({ error: "workspace tidak terdaftar: " + body.path }, 422)
        }
        // Hanya entri registry yang dihapus — data sesi di folder itu utuh dan
        // akan tampil lagi bila workspace ditambahkan kembali (milestone 12 task 2).
        saveWorkspaces(registered.filter((w) => workspaceKey(w.path) !== key))
        return json({ ok: true })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/files" && req.method === "GET") {
      try {
        const q = url.searchParams.get("q") ?? ""
        const sessionID = url.searchParams.get("sessionID")
        const dir = url.searchParams.get("dir")
        let rootDir = WORKSPACE
        if (sessionID) {
          rootDir = await sessionDirectory(sessionID)
        } else if (dir) {
          const ws = findWorkspace(dir)
          if (!ws) return json({ error: "workspace belum terdaftar: " + dir }, 422)
          rootDir = ws.path
        }
        return json(await listWorkspaceFiles(rootDir, q))
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/prompt" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as {
          sessionID: string
          text: string
          delivery?: unknown
          files?: unknown
          agents?: unknown
          skills?: unknown
        }
        if (!body.sessionID) return json({ error: "sessionID wajib" }, 422)
        const text = typeof body.text === "string" ? body.text : ""
        const rootDir =
          Array.isArray(body.files) && body.files.length ? await sessionDirectory(body.sessionID) : WORKSPACE
        const cleanedFiles = cleanPromptFiles(body.files, rootDir)
        if ("error" in cleanedFiles) return json({ error: cleanedFiles.error }, 422)
        const cleanedAgents = cleanPromptMentions(body.agents, "name", "agents")
        if ("error" in cleanedAgents) return json({ error: cleanedAgents.error }, 422)
        const cleanedSkills = cleanPromptMentions(body.skills, "id", "skills")
        if ("error" in cleanedSkills) return json({ error: cleanedSkills.error }, 422)
        if (!text.trim() && !cleanedFiles.files.length) return json({ error: "sessionID dan text wajib" }, 422)
        const delivery = cleanDelivery(body.delivery)
        if (body.delivery !== undefined && body.delivery !== null && !delivery) {
          return json({ error: "delivery harus steer atau queue" }, 422)
        }
        const input: any = { sessionID: body.sessionID, text }
        if (cleanedFiles.files.length) input.files = cleanedFiles.files
        if (cleanedAgents.items.length) input.agents = cleanedAgents.items
        if (cleanedSkills.items.length) input.skills = cleanedSkills.items
        if (delivery) input.delivery = delivery
        const prompted: any = await opencode.sessions.prompt(input)
        const p: any = prompted?.data ?? prompted
        return json({
          ok: true,
          messageID: p?.id ?? null,
          inboxID: p?.id ?? null,
          delivery: p?.delivery ?? delivery ?? null,
        })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/inbox" && req.method === "GET") {
      try {
        const sessionID = url.searchParams.get("sessionID")
        if (!sessionID) return json({ error: "sessionID wajib" }, 422)
        const out: any = await opencode.sessions.inbox.list({ sessionID })
        return json(Array.isArray(out) ? out : out?.data ?? out)
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/inbox/cancel" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { sessionID: string; inboxID: string }
        if (!body.sessionID || !body.inboxID) return json({ error: "sessionID dan inboxID wajib" }, 422)
        await opencode.sessions.inbox.cancel({ sessionID: body.sessionID, inboxID: body.inboxID })
        return json({ ok: true })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/inbox/delivery" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { sessionID: string; inboxID: string; delivery?: unknown }
        const delivery = cleanDelivery(body.delivery)
        if (!body.sessionID || !body.inboxID || !delivery) {
          return json({ error: "sessionID, inboxID, dan delivery (steer|queue) wajib" }, 422)
        }
        await opencode.sessions.inbox.update({ sessionID: body.sessionID, inboxID: body.inboxID, delivery })
        return json({ ok: true, delivery })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/diff" && req.method === "GET") {
      try {
        const sessionID = url.searchParams.get("sessionID")
        if (!sessionID) return json({ error: "sessionID wajib" }, 422)
        const s: any = (opencode as any).sessions ?? (opencode as any).session
        const input: any = { sessionID }
        const from = url.searchParams.get("from")
        const to = url.searchParams.get("to")
        if (from) input.from = from
        if (to) input.to = to
        const contextRaw = url.searchParams.get("context")
        if (contextRaw !== null && contextRaw !== "") {
          const context = Number(contextRaw)
          if (Number.isFinite(context)) input.context = Math.max(0, Math.min(20, Math.floor(context)))
        }
        const out: any = await s.diff(input)
        return json(Array.isArray(out) ? out : out?.data ?? out)
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/revert/stage" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { sessionID: string; messageID: string; files?: boolean }
        if (!body.sessionID || !body.messageID) return json({ error: "sessionID dan messageID wajib" }, 422)
        const s: any = (opencode as any).sessions ?? (opencode as any).session
        const out: any = await s.revert.stage({
          sessionID: body.sessionID,
          messageID: body.messageID,
          files: body.files !== false,
        })
        return json(out?.data ?? out)
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/revert/clear" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { sessionID: string }
        if (!body.sessionID) return json({ error: "sessionID wajib" }, 422)
        const s: any = (opencode as any).sessions ?? (opencode as any).session
        await s.revert.clear({ sessionID: body.sessionID })
        return json({ ok: true })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/revert/commit" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { sessionID: string }
        if (!body.sessionID) return json({ error: "sessionID wajib" }, 422)
        const s: any = (opencode as any).sessions ?? (opencode as any).session
        await s.revert.commit({ sessionID: body.sessionID })
        return json({ ok: true })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/permission" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as {
          sessionID: string
          requestID: string
          decision: "once" | "always" | "reject"
        }
        if (typeof body.sessionID !== "string" || !body.sessionID) return json({ error: "sessionID wajib" }, 422)
        if (typeof body.requestID !== "string" || !body.requestID) return json({ error: "requestID wajib" }, 422)
        if (body.decision !== "once" && body.decision !== "always" && body.decision !== "reject") {
          return json({ error: "decision harus once, always, atau reject" }, 422)
        }
        await opencode.permission.reply({
          sessionID: body.sessionID,
          requestID: body.requestID,
          decision: body.decision,
        })
        return json({ ok: true })
      } catch (err) {
        return fail(err)
      }
    }

    if (url.pathname === "/api/abort" && req.method === "POST") {
      try {
        const body = (await readJson(req)) as { sessionID: string }
        if (typeof body.sessionID !== "string" || !body.sessionID) return json({ error: "sessionID wajib" }, 422)
        const result = await opencode.sessions.interrupt({ sessionID: body.sessionID })
        return json(result)
      } catch (err) {
        return fail(err)
      }
    }

    return new Response("not found", { status: 404 })
  },
})

console.log(
  isLoopbackHost(HOST)
    ? `Dikstra chat spike: http://localhost:${server.port} (bind ${HOST})`
    : `Dikstra chat spike: http://${HOST.includes(":") ? `[${HOST}]` : HOST}:${server.port}`,
)
if (!isLoopbackHost(HOST)) {
  console.warn(
    `PERINGATAN: DIKSTRA_HOST=${HOST} bukan loopback — API terbuka ke jaringan TANPA autentikasi. ` +
      "Siapa pun yang bisa menjangkau alamat ini bisa menjalankan agent di mesin ini.",
  )
}
