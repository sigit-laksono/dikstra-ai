# ADR-016 — Menu Pengaturan fase 1: empat bagian ramping, config global, model default di store server sendiri

- Status: Diterima — 2026-12-12 (dieksekusi 2026-12-12; layout Drawer & scope empat bagian UI-nya **disupersede ADR-017** — halaman penuh ala Preferences, mulai Models; penyimpanan model defaultnya **disupersede ADR-018** (root `model` config, bukan `data/settings.json`); keputusan backend lain di bawah tetap berlaku; lihat Catatan eksekusi di task.md)
- Milestone: 16 — Menu Pengaturan (fase 1)
- Task: [task.md](task.md)
- Prasyarat urutan: milestone 1–15 selesai. Keputusan terkait: ADR-007 (permissions ditentukan server, klien tidak boleh melonggarkannya), ADR-015 (picker mode — permukaan agent/model per sesi yang sudah ada dan tidak diubah milestone ini).

## Konteks

Dikstra belum punya menu pengaturan sama sekali. Hasil diskusi 2026-12-12 berangkat dari research fitur setting OpenCode SDK, dengan temuan kunci:

1. **Setting OpenCode terbagi tiga lapis**: (a) server/project config `opencode.json(c)` — global di `~/.config/opencode/`, per-project di `opencode.json(c)`/`.opencode/opencode.json(c)`; isinya `model`, `default_agent`, `shell`, `permissions`/`policies`, `agents`, `providers`, `mcp`, `compaction`, `snapshots`, `formatter`, `websearch`, `skills`, `commands`, `instructions`, `references`, `worktree`, `plugins`, `experimental`, dll. (b) CLI/TUI settings `cli.json` — khusus terminal (tema terminal, keybinds, mouse, tabs, `mini`), **tidak relevan** untuk Dikstra yang web + SDK embedded. (c) Session-level (agent/model per sesi) — sudah ada di composer.
2. **API tulis config SDK ternyata sempit.** Di `@opencode/client@2.5.1` terpasang, `config.update` (`PATCH /api/experimental/config`) hanya menerima `shell`, `agents.<nama>.model`, dan `experimental.mcp_apps`/`env_secrets` (tipe `ExperimentalConfigUpdateInput`). Field seperti `model` default global, `default_agent`, `snapshots`, `compaction` **hanya bisa dibaca** (`config.get`), tidak bisa ditulis lewat SDK. Menulisnya berarti server mengedit file `opencode.json(c)` global milik pengguna secara langsung — file yang bisa berbentuk JSONC berkomentar, jadi risikonya nyata.
3. **Permukaan SDK lain justru lengkap**: `integration.*` (status provider terhubung, connect key/oauth/command), `credential.*` (CRUD API key), `mcp.*` (list/add/remove/connect), `permission.saved.*` (list/update/delete izin tersimpan), `skill.list`, `command.list`, `plugin.list`, `experimental.usage.limits`, `experimental.flag`, `server.info`, `location.reload`, `config.shells`. Event `config.updated` sudah mengalir lewat SSE pump `server.ts` yang ada.
4. **Keadaan Dikstra hari ini**: tidak ada halaman setting; yang tersebar adalah toggle tema light/dark + sidebar hidden (`localStorage`), picker model/agent/variant di composer (`localStorage`), registry workspace (`data/workspaces.json` di server), dan env var server-only `DIKSTRA_MODEL`, `DIKSTRA_ASK_SHELL`, `DIKSTRA_HOST`/`PORT`. `pickModel()` di `server.ts` membaca provider dari `config.get()` dengan override `DIKSTRA_MODEL` di urutan pertama.

Tiga keputusan arah diputusin lewat diskusi 2026-12-12 (scope, target config, nasib env var), ditambah keputusan keempat soal tempat menyimpan model default global setelah temuan poin 2.

## Keputusan

1. **Fase 1 ramping: empat bagian.** Tombol **Pengaturan** (gear) di TopNav membuka Drawer Astryx dengan bagian:
   - **Tampilan** — tema Terang/Gelap/**Sistem** (menambah pilihan sistem di atas toggle light/dark yang ada), tampilkan thinking, markdown rendered/sumber. Disimpan di `localStorage` mengikuti key `dikstra.*` yang sudah ada.
   - **Model & Provider** — model default global untuk sesi baru; status provider terhubung (read-only fase ini); usage limits bila tersedia.
   - **Izin & Keamanan** — status izin shell (read-only, dari env server); daftar **izin tersimpan** (`permission.saved`) dengan aksi hapus per item.
   - **Server** — versi OpenCode (`server.info`), shell default (picker dari `config.shells`), tombol **Muat ulang config** (`location.reload`).
2. **Cakupan global saja.** Semua setting fase ini berlaku global (satu mesin/server Dikstra), bukan per-workspace. Config per-project OpenCode (`opencode.json` di folder workspace) **tidak disentuh** fase ini.
3. **Model default disimpan di store server Dikstra sendiri** (`data/settings.json`, pola load/save yang sama seperti `workspaces.json`), diterapkan server saat sesi baru dibuat — pola yang sudah jalan lewat `pickModel()`. Picker model per sesi di composer tidak berubah: pilihan sesi selalu menang atas default global. Konsekuensi jujurnya dicatat di Konsekuensi.
4. **Nasib env var (keputusan campuran):**
   - `DIKSTRA_MODEL` **dicabut**. Rantai pemilihan model server menjadi: model default dari menu (`data/settings.json`) → model pertama dari config (perilaku fallback `pickModel()` yang sudah ada). Env tidak lagi meng-override menu secara diam-diam.
   - `DIKSTRA_ASK_SHELL` **tetap milik server** (env), sesuai ADR-007 dan komentar kebijakan di `server.ts` bahwa klien tidak boleh melonggarkannya. Menu Pengaturan hanya **menampilkan statusnya** (aktif/nonaktif), tidak menyediakan saklar untuk mematikannya dari web.
5. **Jalur tulis hanya lewat jalur resmi SDK; tidak ada edit file `opencode.json` fase ini.** Yang ditulis dari UI: model default (store server sendiri), shell default (`config.update` SDK — salah satu dari sedikit field yang memang didukung patch), preferensi tampilan (`localStorage`), hapus izin tersimpan (`permission.saved.remove`). Pembacaan sisanya lewat `config.get`/`integration.list`/`provider.list`/`usage.limits`/`server.info` yang sudah ada di SDK. Endpoint proxy baru di `server.ts` mengikuti pola endpoint existing: validasi whitelist per field, ter-cover guard host/origin `/api/*` yang sudah ada, tanpa mengubah kontrak endpoint lama.
6. **Setting TUI `cli.json` tidak diadopsi.** Gagasan tampilan yang masih masuk akal di web (show/hide thinking, markdown rendered/source, sidebar) diterjemahkan ke preferensi lokal Dikstra di bagian Tampilan; sisanya (keybinds, mouse, tabs, cursor, `mini`) memang khusus terminal dan dibuang.

## Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Fase 1 lengkap (MCP management, toggle `snapshots`/`compaction`/`formatter`, daftar skills/commands/plugins, connect provider) | Permukaan terlalu besar untuk satu langkah, dan sebagian toggle config butuh jalur tulis yang belum ada (lihat temuan 2) — harus lewat spike edit-file tersendiri. Fase 1 membuktikan pola menunya dulu; sisanya fase 2 lewat ADR baru. |
| Global + per-workspace sekaligus | UI jadi kontekstual per workspace dan permukaan config-nya berlipat (dua lapis file, dua lapis precedence). Ditunda sampai pola global terbukti; ADR fase berikutnya yang mutusin. |
| Model default (dan config lain) ditulis langsung ke `opencode.json` global oleh server | Berlaku juga di TUI OpenCode — tapi file aslinya bisa JSONC berkomentar dan merupakan config asli pengguna di luar folder app. Merge field whitelist + backup + verifikasi preserve komentar adalah pekerjaan spike tersendiri, terlalu berisiko untuk fase pembuka. Dicatat sebagai keputusan terbuka fase 2. |
| Dua-duanya tetap env (`DIKSTRA_MODEL` dipertahankan) | Model default di menu akan tampak rusak bila env terisi di mesin server — setting yang tidak mempan adalah jebakan UX. Override darurat lewat env tetap bisa lewat edit `data/settings.json`, jadi nilai env sebagai jalan pintas hilang. |
| Dua-duanya pindah ke menu (termasuk `DIKSTRA_ASK_SHELL`) | Siapa pun yang membuka halaman Dikstra bisa mematikan izin shell agent dari web. Melanggar semangat ADR-007 (policy milik operator). Statusnya boleh ditampilkan; saklarnya tidak. |
| Editor raw JSON config (`config.get` per lokasi) | Paling fleksibel, paling berbahaya: satu typo merusak config yang dipakai semua klien, dan tidak ada validasi per-field. Boleh jadi permukaan lanjutan untuk pengguna teknis setelah jalur tulis aman terbukti — bukan fase 1. |
| Mengadopsi `cli.json`/setting TUI apa adanya | File itu tidak dibaca jalur web/embedded sama sekali; menampilkannya di UI Dikstra akan jadi setting placebo yang tidak melakukan apa-apa. |

## Konsekuensi

- (+) Pengguna punya satu tempat yang bisa ditemukan untuk hal-hal yang sekarang tersembunyi di env var, `localStorage`, dan perilaku bawaan: model default, izin tersimpan, status izin shell, shell default, reload config.
- (+) Risiko fase ini kecil: tidak ada file config OpenCode milik pengguna yang disentuh; semua endpoint baru read-only atau whitelist sempit mengikuti guard `/api/*` yang sudah ada (ADR-007).
- (+) Pola store server (`data/settings.json` mencontoh `workspaces.json`) dan pola proxy SDK di `server.ts` sudah terbukti di codebase — tidak ada mekanisme baru yang diciptakan.
- (−) **Model default hanya berlaku di Dikstra.** TUI/Desktop OpenCode tidak ikut, karena sumber kebenarannya bukan `opencode.json`. Ini utang sadar fase 2 (jalur B: tulis file global dengan spike JSONC-preserve), bukan penyimpangan diam-diam.
- (−) Provider di bagian Model & Provider fase ini **read-only** (status terhubung), belum ada alur connect API key/OAuth dari web — padahal SDK mendukungnya (`integration.connect.*`, `credential.*`). Itu sengaja fase 2 agar alur secret (masking, tidak pernah memantulkan key, penanganan error OAuth di browser) diputusin tersendiri.
- (−) Mencabut `DIKSTRA_MODEL` adalah breaking change kecil untuk operator yang selama ini mengandalkan env itu; mitigasinya perilaku fallback ke model pertama config tetap ada, dan `app/README.md` wajib diperbarui di milestone ini.
- (−) API `config.update` dan beberapa grup lain masih berlabel experimental di OpenCode V2 — permukaan bisa berubah antar-versi SDK. Mitigasi: isolasi di endpoint proxy server dengan validasi whitelist, spike bentuk payload nyata sebelum UI ditulis (task 1).

## Keputusan terbuka

1. **Fase 2 — jalur tulis config global**: spike edit `opencode.json(c)` (JSONC-preserve, backup, merge whitelist) untuk field yang patch SDK tidak dukung (`snapshots`, `compaction`, `formatter`, `default_agent`, root `model`), atau tetap di store server sendiri. Diputusin lewat ADR fase 2 dengan hasil spike.
2. **Fase 2 — connect provider dari web**: alur `integration.connect.key/oauth/command` dan `credential.*`, termasuk aturan secret (tidak menampilkan ulang key, sumber `{env:...}`), status `needs-auth` MCP, dan penanganan OAuth attempt di browser.
3. **Fase 2 — MCP & daftar**: management `mcp.*` (connect/disconnect/add/remove), daftar read-only `skill`/`command`/`plugin` (+`plugin.check/update`).
4. **Per-workspace config**: kapan UI setting per project (`opencode.json` di folder workspace) dibuka, dan bagaimana ia ditandai jelas beda dari setting global.
5. **Bentuk payload nyata** grup experimental (`usage.limits`, `flag`, shape `integration.list`, `permission.saved`) — diverifikasi di spike task 1 sebelum dipakai; yang shape-nya tidak stabil cukup ditampilkan best-effort atau ditunda dari UI.

## Bukti analisis (2026-12-12)

- Docs V2 OpenCode: halaman Config (lokasi & precedence `opencode.json(c)`, daftar field termasuk `model`, `shell`, `compaction`, `snapshots`), CLI Settings (`cli.json` khusus terminal, `Ctrl+P` → Open settings), SDK (`@opencode/sdk` embedded in-process), dan API reference (215 operasi; grup Config: `GET /api/config`, `GET /api/config/shells`, `PATCH /api/experimental/config`; Location `reload`; Integration/Credential/MCP/Permission-saved/Usage/Flag).
- SDK terpasang (`@opencode/client@2.5.1`, `dist/promise/client.d.ts` + `generated/types.d.ts`): `config.get`, `config.shells`, `config.update` ada; tipe `ExperimentalConfigUpdateInput` hanya `shell?: string|null`, `agents?: { [k]: { model?: string|null } }`, `experimental?: { mcp_apps?, env_secrets? }` — tidak ada field `model`/`default_agent`/`snapshots`/`compaction`. Grup `integration`, `credential`, `mcp`, `permission.saved`, `skill`, `command`, `provider`, `model`, `usage.limits`, `experimental.flag`/`push`, `plugin` semuanya ter-generate.
- `server.ts` hari ini: `pickModel()` membaca `DIKSTRA_MODEL` dulu lalu provider dari `opencode.config.get()`; `defaultPermissions` dari `DIKSTRA_ASK_SHELL` dengan komentar kebijakan server; `listModels()`/`listAgents()` dari `config.get()` + `model.list`/`agent.list` SDK; registry workspace `data/workspaces.json` dengan pola load/save defensif yang ditiru `data/settings.json`.
- Frontend hari ini: tema di `main.tsx` (key `dikstra.theme-mode`, fallback `prefers-color-scheme` bila belum memilih — pilihan ketiga "Sistem" tinggal dieksplisitkan), sidebar hidden `dikstra.sidebar-hidden`, model/variant composer `dikstra.model`/`dikstra.variant`; belum ada komponen/panel pengaturan.
