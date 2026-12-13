# Dikstra — Chat UI di atas OpenCode SDK

Chat UI di atas **OpenCode SDK** (`@opencode/sdk`, embedded — tanpa proses `opencode serve` terpisah). Frontend-nya sekarang **React 19 + Vite + Astryx** (theme-neutral bawaan, mode terang/gelap mengikuti sistem); backend-nya tetap Bun (`server.ts`) dengan kontrak `/api/*` yang sama seperti sebelumnya. Migrasi dari UI vanilla selesai di milestone 6 — riwayat keputusannya di `../docs/`.

## Jalan

Produksi (satu frontend, tanpa Vite dev server):

```sh
# terminal 1 — build frontend (sekali setiap perubahan kode frontend)
cd web && npm install && bun run build && cd ..

# terminal 2 — backend + static serving hasil build
bun install
bun run start
```

Buka http://localhost:3000. `server.ts` menyajikan hasil build di `web/dist/`; bila `dist/` belum ada, root membalas 404 berisi arahan build (tidak ada UI fallback lagi).

Mode pengembangan (dua terminal: backend Bun + Vite HMR dengan proxy `/api/*` ke port 3000):

```sh
# terminal 1 — backend (dari app/)
bun run dev        # bun run --watch server.ts

# terminal 2 — frontend dev (dari app/web/)
npm install        # JANGAN bun install di Windows ARM64: binding Rolldown salah arsitektur
bun run dev        # vite -> http://localhost:5173
```

Prasyarat: provider model terkonfigurasi di `~/.config/opencode/opencode.json` (model pertama dari config dipakai otomatis), dan env var API key-nya ter-set.

## Yang sudah jalan

- Chat dengan streaming teks (SSE), tool call terlihat sebagai baris yang bisa di-expand (input, output, error, metadata + durasi), blok **thinking** (reasoning) yang ke-stream live lalu collapse otomatis — reasoning kosong dari provider tidak ditampilkan. Tombol Stop muncul saat run berjalan.
- Kartu approval untuk aksi yang butuh izin (`permission.asked` → once/always/reject), termasuk yang masih pending saat halaman di-reload.
- **Riwayat setelah reload** — session terakhir dipulihkan dari localStorage, pesan dirender ulang dari `/api/messages`.
- **Daftar session** di sidebar — judul otomatis, waktu relatif, klik untuk pindah; "Chat baru" untuk mulai bersih.
- **Arsip & hapus session** — ikon arsip menyembunyikan session dari daftar (bisa dipulihkan lewat tombol "Arsip (n)"); ikon hapus meminta konfirmasi yang menyebut judul session lalu menghapus permanen. Session arsip yang dibuka dari daftar "Diarsipkan" tampil dengan judul/breadcrumb yang benar, dan session terakhir yang dibuka dipulihkan apa adanya saat halaman dimuat ulang — termasuk bila statusnya arsip. Daftar session memuat sampai 500 session per workspace tanpa potongan total, jadi session lama tetap bisa dibuka.
- **Composer ala OpenCode** — di toolbar input bisa pilih mode (**Read Only**/Full Access — label ramah di atas agent primary OpenCode `plan`/`build`, ADR-015), model (provider/model dari config + katalog), dan tingkat thinking (*variant* model, hanya yang tersedia untuk model terpilih). Berlaku untuk session baru dan di-`switchAgent`/`switchModel` untuk session aktif. **Session baru selalu mulai dari Read Only** (agent `plan`: tidak bisa mengedit file proyek) — Full Access (agent `build`) harus dipilih sadar per sesi, dan pilihan mode tidak diwariskan antar-sesi. Catatan fase 1: label ini penyederhanaan yang disengaja — di Read Only agent masih boleh menjalankan shell (aturan bawaan OpenCode), dan di Full Access membaca file `.env` tetap minta approval; pengetatan harfiahnya (termasuk mode tengah Workspace Write) adalah pekerjaan fase berikutnya (ADR-015).
- **Markdown di balasan dan pesan** — heading, bold/italic/strikethrough, list, blockquote, tabel, inline code, dan code fence dirender oleh komponen `Markdown` Astryx.
- **Queue saat busy** — selagi agent berjalan, composer tetap bisa dipakai: pesan masuk antrean dan dikirim setelah run sekarang selesai (perilaku yang sama dengan OpenCode desktop). Pesan yang masih menunggu tampil sebagai chip "Antre" di atas composer, × untuk membatalkan. Begitu terkirim, pesannya muncul sebagai bubble user biasa di thread. Kalau mau belok di tengah jalan, tinggal Stop lalu prompt ulang di sesi yang sama.
- **Dua session berjalan bersamaan di background** — agent bisa bekerja di dua session sekaligus: kirim prompt di satu session, pindah ke session lain lewat sidebar, kirim prompt di sana, dan run pertama tetap berjalan sampai selesai. Berpindah tampilan (atau reload halaman) tidak pernah membatalkan run — hanya Stop yang membatalkan, dan hanya untuk session itu. Baris session yang sedang berjalan menampilkan spinner berputar di belakang namanya (teks waktu relatif tetap tampil sesudahnya); session background yang menunggu approval menampilkan badge **izin** sampai dibuka dan dijawab dari tampilannya sendiri. Membuka kembali session yang sedang berjalan memulihkan streaming, tombol Stop, dan antrean pesan seperti biasa. Catatan risiko: dua run di workspace yang sama bisa mengubah file yang sama bersamaan (snapshot diff/revert ikut berisiko tumpang-tindih), dan dua run paralel menggandakan biaya serta berpotensi kena throttling provider — untuk pekerjaan paralel yang sama-sama mengedit, pakai workspace yang berbeda.
- **Web search** — agent bisa mencari informasi terkini lewat tool `websearch` (hasilnya judul, URL, tanggal terbit, dan kutipan isi langsung masuk ke model). Providernya diatur di blok `websearch` pada `~/.config/opencode/opencode.jsonc`; instalasi ini memakai `"provider": "random"` — core memilih di antara provider yang tersedia (Exa, Firecrawl, Parallel, Tavily, TinyFish) dan berpindah otomatis bila kena rate limit/kuota, dengan provider yang kena limit menunggu sesuai `Retry-After` atau 15 menit untuk kuota habis. Tanpa API key provider jalan mode keyless dengan kuota kecil (Exa anonim terbukti jalan); untuk kuota penuh set env `EXA_API_KEY`/`FIRECRAWL_API_KEY`/`PARALLEL_API_KEY`/`TAVILY_API_KEY`/`TINYFISH_API_KEY` sebelum server start — nilainya jangan pernah ditulis ke repo. Isi `provider` dengan satu ID untuk memaksa satu provider, atau set `"websearch": false` untuk mematikan tool-nya. Catatan: dialog consent form bawaan OpenCode belum ditangani UI Dikstra, makanya preset config dipakai di sini supaya tool langsung jalan tanpa dialog (lihat ADR-014 tahap 2 — tool `question` agent juga masih menunggu permukaan form yang sama).
- **Attachments & @mentions** — tombol **+** di composer buat melampirkan file dari komputer (bisa juga drag & drop ke composer atau paste dari clipboard; maks 10 file, 15 MB/file), dan ketik **`@`** buat nyebut file di workspace (picker dari `/api/files`, navigasi ↑/↓ + Enter/Tab). Upload dikirim sebagai data URI inline, @file sebagai path relatif workspace yang divalidasi server (file di luar workspace ditolak) lalu diteruskan ke SDK sebagai `files[]`/`mention`. Lampiran tampil sebagai chip di composer dan sebagai label/thumbnail di bubble user — termasuk setelah reload dan buat pesan yang sempat masuk antrean. Backend `/api/prompt` juga meneruskan mention `agents`/`skills` bila dikirim lewat API, tapi picker UI saat ini baru file.
- **Context window usage** — pill kecil di toolbar composer (ring progres + %) yang membuka popover breakdown ala OpenCode desktop: total terpakai terhadap limit model, bar progres, dan rincian **System prompt / Tool definitions / Messages / Lampiran** (token). Datanya diambil dari `experimental.session.contextUsage` SDK lewat `/api/context`; totalnya memakai pengukuran provider terakhir, breakdown-nya dari estimasi SDK (live bila tersedia), selisih antara keduanya tampil sebagai baris **Selisih pengukuran** (misalnya lampiran gambar yang dihitung provider sebagai data URI), dan limit model custom dilengkapi dari config (`limit.context`) bila SDK mengembalikan 0. Pill refresh otomatis setelah run selesai, ganti sesi, dan ganti agent/model/thinking; nonaktif sebelum ada sesi.
- **Workspaces** — session bisa bekerja di folder proyek mana pun, bukan cuma `app/workspace/` bawaan. Sidebar mengelompokkan session di bawah header folder workspace-nya (menjorok, ala harness referensi; header bisa dilipat) — klik header folder buat memilihnya sebagai tempat chat baru, tombol **+** buat menambahkan folder lewat path manual atau dialog folder Windows (`POST /api/workspaces/pick`). Ikon tempat sampah pada header grup workspace (selain workspace default) menghapus workspace dari daftar lewat dialog konfirmasi — session di folder itu **tidak ikut terhapus**, hanya berhenti tampil dan akan muncul lagi bila foldernya ditambahkan kembali; session yang sedang dibuka tidak dipindah. Workspace tersimpan di `data/workspaces.json`; session baru dibuat di directory workspace terpilih, daftar session dikelompokkan per workspace, dan `@mention` file (`/api/files`) mengikuti directory session/workspace aktif dengan validasi path relatif di dalamnya (folder di luar workspace terdaftar ditolak). Catatan: snapshot diff/revert OpenCode hanya berfungsi di folder yang merupakan Git repository — folder non-Git tetap bisa dipakai buat chat dan @mention, tapi revert tidak bisa memulihkan file di sana. Saat memulai chat baru, pemilih workspace juga tampil di atas composer (seperti harness referensi) supaya folder tujuan sesi baru selalu terlihat sebelum pesan pertama dikirim; pilihan workspace tidak ketimpa refresh daftar session — ia hanya mengikuti session saat berpindah session.
- **Session diff + revert** — tombol **Changes** di header membuka panel perubahan file satu sesi (status added/modified/deleted, +/−, patch yang bisa di-expand, lewat non-modal `Drawer` Astryx supaya posisi thread tidak berubah). Tombol **↩ Revert** di tiap pesan user memutar balik file + percakapan ke sebelum pesan itu: *stage* langsung rollback sementara (prompt-nya balik ke composer), **Commit** menguncinya, **Batalkan** memulihkannya. Kirim prompt baru saat masih staged ikut mengunci rollback. Catatan: snapshot OpenCode hanya dibuat di dalam Git repository, jadi server otomatis `git init` di `app/workspace/` kalau belum ada.
- **Reconnect SSE** — bila koneksi event putus, banner "Terputus. Menyambung ulang…" tampil di atas composer; begitu tersambung lagi, riwayat dimuat ulang sehingga langkah yang terlewat muncul kembali.
- Session persisten (SQLite di `data/opencode.db`), workspace agent default di `app/workspace/` — folder proyek lain bisa didaftarkan sebagai workspace dari sidebar.
- **Menu Pengaturan (halaman Preferences)** — item **Setting** di bagian bawah sidebar membuka halaman pengaturan penuh ala OpenCode Desktop (nav kiri + konten di kanan, tombol kembali ke aplikasi; ADR-017). Halaman yang ada: **Providers** (provider terhubung per-connection dari `integration.list` — credential bisa diaktifkan/diputus, connection env read-only — plus daftar populer/pencarian katalog dengan **Hubungkan** API key lewat `integration.connect.key`; OAuth menyusul) dan **Models** (Title generation model via patch `agents.title.model`, pencarian, grup per provider dengan switch visibility yang menulis `disabled` di config). Mekanismenya mengikuti SDK apa adanya: model default kini root `model` di `~/.config/opencode/opencode.json(c)` (ditulis server lewat editor JSONC format-preserving dengan backup `.dikstra-backup` — bukan lagi `data/settings.json`), dan perubahan yang sama terbaca TUI/desktop. Halaman lain (Appearance, Server, dll.) menyusul satu per satu. Toggle tema cepat di header dan preferensi thinking/markdown yang sudah ter-wire ke thread tetap berfungsi seperti sebelumnya.

## Opsi

| Env | Efek |
|---|---|
| `PORT` | Port server (default 3000) |
| `DIKSTRA_HOST` | Alamat bind server (default `127.0.0.1`). **Tidak ada autentikasi** — jangan isi alamat LAN/`0.0.0.0` kecuali sadar risikonya: siapa pun yang menjangkau alamat itu bisa menjalankan agent di mesin ini. Server mencetak peringatan bila nilainya bukan loopback. |
| `DIKSTRA_MODEL` (dihapus di milestone 16) | Tidak lagi dibaca server. Penggantinya field `model` di `~/.config/opencode/opencode.json(c)` (bisa ditulis dari Pengaturan; nilai lama di `data/settings.json` dimigrasi satu kali saat startup); bila kosong, fallback katalog SDK lalu model pertama di config dipakai, dan bila config juga tidak menyediakan provider/model, server berhenti saat startup dengan pesan cara memperbaikinya. |
| `DIKSTRA_ASK_SHELL=1` | Setiap perintah shell minta approval dulu (demo alur governance). Saklarnya milik env server dan tidak bisa diubah dari UI; statusnya akan tampil di halaman Pengaturan berikutnya |
| `EXA_API_KEY` / `FIRECRAWL_API_KEY` / `PARALLEL_API_KEY` / `TAVILY_API_KEY` / `TINYFISH_API_KEY` | API key provider websearch (opsional — tanpa key provider jalan keyless dengan kuota kecil). Dibaca core OpenCode dari env saat server start; provider dipilih blok `websearch` di config |
| `DIKSTRA_API_TARGET` | (Vite dev, `web/`) target proxy `/api/*`, default `http://127.0.0.1:3000` — mis. `http://127.0.0.1:3100` untuk backend di port uji |

## Keamanan lokal

Server ini alat single-user lokal tanpa autentikasi (ADR-007, `../docs/07-hardening-keamanan-lokal/`):

- Bind ke `127.0.0.1` secara default, jadi tidak terlihat dari LAN.
- Semua `/api/*` menolak `403` bila header `Host` bukan `localhost`/`127.0.0.1`/`[::1]` dengan port server (anti DNS-rebinding), atau bila header `Origin` ada dan bukan origin server itu sendiri atau Vite dev (`http://localhost:5173`, `http://127.0.0.1:5173`; Vite dipasang `strictPort`).
- POST ber-body wajib `Content-Type: application/json`, selain itu `415`. Server tidak mengirim header CORS sama sekali, jadi situs lain tidak bisa memanggil API lewat browser.
- Aturan `permissions` session sepenuhnya milik server (`DIKSTRA_ASK_SHELL`); field `permissions` dari klien diabaikan, dan tidak ada jalur klien yang melonggarkan aturan server.
- Input wajib divalidasi server sebelum memanggil SDK: `/api/permission` butuh `sessionID` + `requestID` string dan `decision` ∈ `once|always|reject`; `/api/abort` butuh `sessionID` string — selain itu `422`.
- Lampiran `@mention` hanya boleh path relatif di dalam workspace; path absolut, beda drive, dan UNC ditolak `422`. Cek ini leksikal: symlink/junction di dalam workspace yang menunjuk keluar belum ditolak.
- Risiko yang tersisa: proses lokal lain (bukan browser) tetap bisa memanggil API.

Debugging manual dengan `curl` (tanpa header `Origin` diperlakukan sebagai klien non-browser):

```sh
curl http://localhost:3000/api/workspaces
curl -H "Content-Type: application/json" -d '{}' http://localhost:3000/api/session
curl -H "Content-Type: application/json" -d '{"sessionID":"ses_..."}' http://localhost:3000/api/abort
curl -H "Content-Type: application/json" -d '{"sessionID":"ses_...","requestID":"per_...","decision":"once"}' http://localhost:3000/api/permission
```

## Struktur

```
server.ts          Bun.serve + OpenCode.create(); API: /api/session, /api/sessions,
                   /api/session/archive, /api/session/delete, /api/messages,
                   /api/models, /api/model, /api/agents, /api/agent, /api/files, /api/context,
                   /api/workspaces, /api/workspaces/pick, /api/workspaces/remove,
                   /api/prompt, /api/inbox, /api/inbox/cancel, /api/inbox/delivery,
                   /api/permission, /api/permissions, /api/abort,
                   /api/diff, /api/revert/stage|clear|commit, /api/events (SSE).
                   Static serving hanya ke web/dist/ (404 berisi arahan bila belum di-build).
web/               Frontend React 19 + Vite + TypeScript + Astryx.
  src/App.tsx      Shell (AppShell/SideNav/TopNav), panel Changes, bar revert.
  src/Thread.tsx   useThread (SSE tunggal, state per-blok) + ThreadView.
  src/Composer.tsx ChatComposer: lampiran, @mention, picker agent/model/variant,
                   popover konteks, chip antrean.
  src/api.ts       Klien bertipe untuk semua endpoint /api/*.
  src/main.tsx     Entry: CSS Astryx + <Theme mode="system">.
  src/astryx-themes.ts  Module tema generated (jangan edit manual; regenerate via CLI).
  dist/            Hasil `bun run build` (tidak di-commit; disajikan server.ts).
workspace/         direktori kerja agent (dibuat otomatis)
data/              SQLite session store (dibuat otomatis)
```

## Versi frontend & kebijakan upgrade

Astryx masih Beta (0.7.x) dan di-pin **exact** di `web/package.json` (tanpa `^`/`~`): `@astryxdesign/core`, `@astryxdesign/theme-neutral`, `@astryxdesign/cli` `0.7.23`; `@stylexjs/stylex` `0.19.2`; `react`/`react-dom` `19.3.1`. Folder `web/` diinstall/dikunci pakai **npm** (bukan Bun) — di Windows ARM64, `bun install` memasang binding Rolldown arsitektur yang salah.

Upgrade Astryx adalah pekerjaan sadar, bukan mengikuti `latest`:

1. Baca changelog versi tujuan; buat ADR/task baru di `../docs/` bila menyentuh banyak komponen (pola di ADR-006).
2. Bump versi exact, jalankan codemod bila tersedia (`bun run astryx upgrade --from <versi-lama> --apply` dari `web/`), lalu review hasilnya.
3. Verifikasi parity seperlunya (build + `bun run astryx doctor --built dist` dari `web/` harus 0 fail), commit terpisah.

Ritme pemeriksaan changelog: **sekitar 3 bulan sekali** (atau lebih cepat bila ada kebutuhan fitur), dicatat sebagai milestone berikutnya di `../docs/` sebelum upgrade dieksekusi.

## Rollback

UI vanilla lama (`app/public/index.html`) dihapus dari working tree saat cutover milestone 6. Versi terakhirnya tersimpan di penanda rollback Git **pra-cutover** (commit pertama repo ini, pesan "Penanda rollback pra-cutover (milestone 6)…"). Bila ditemukan regresi kritis pasca-cutover: kembali ke commit itu untuk membandingkan/perbaiki, lalu perbaiki di UI React — jangan menghidupkan dua UI bersamaan.

## Belum ada (sengaja, sesuai urutan)

Audit trail, registry agent, RBAC, ekspor SIEM — itu Fase 1 di `../PRD.md`.
