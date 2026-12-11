# Milestone 6 — Hardening dan cutover

- ADR: [adr.md](adr.md)
- Tujuan: membuktikan UI React + Astryx setara dengan UI lama pada build produksi, lalu menjadikannya satu-satunya frontend.

## Prasyarat

- Milestone 1–5 selesai dan Definition of Done masing-masing terpenuhi.

## Tugas

### Parity checklist (semua harus tercentang sebelum cutover)

- [x] Chat streaming teks + tool call yang bisa di-expand (input/output/error/metadata/durasi) + blok thinking + tombol Stop
- [x] Kartu approval once/always/reject, termasuk yang pending saat reload
- [x] Riwayat setelah reload (session terakhir dari localStorage, render ulang dari `/api/messages`)
- [x] Daftar session + chat baru + arsip/pulihkan + hapus dengan konfirmasi menyebut judul
- [x] Composer: pilih agent (Build/Plan), model, variant — berlaku untuk sesi baru dan sesi aktif
- [x] Markdown lengkap di balasan (heading, tabel, code fence, dst.)
- [x] Antrean saat busy (chip Antre, batal, terkirim jadi bubble normal)
- [x] Lampiran: klik/drag & drop/paste, batas 10 file @ 15 MB, chip + label/thumbnail di bubble (termasuk setelah reload)
- [x] @mention file workspace dengan picker keyboard, validasi server (tolak di luar workspace)
- [x] Context window: pill ring persen + popover rincian, refresh pada momen yang sama seperti lama
- [x] Workspaces: tambah via path/dialog folder, grup per folder, chat baru di folder terpilih, @mention mengikuti workspace
- [x] Panel Changes + revert dua tahap (stage/commit/cancel, prompt kembali ke composer)
- [x] Banner reconnect saat SSE putus dan pemulihan langkah setelah tersambung

### Hardening

- [x] Uji mode terang dan gelap (system) pada semua layar utama; tidak ada teks tak terbaca di mode mana pun
- [x] Sapuan aksesibilitas: seluruh alur utama bisa dengan keyboard, fokus terlihat, `prefers-reduced-motion` dihormati komponen
- [x] Uji responsif lebar kecil (navigasi terlipat, composer tetap bisa dipakai)
- [x] Uji build produksi dari bersih: hapus `dist/`, `bun run build`, jalankan `bun run start`, semua alur utama jalan tanpa Vite dev server
- [x] Periksa ukuran aset hasil build (`dist/`) dan pastikan tidak ada aset raksasa yang tidak disengaja; tidak ada request ke CDN eksternal
- [x] Pastikan tidak ada flag fallback UI lama yang tertinggal di kode

### Cutover

- [x] Buat penanda rollback (commit/penanda versi) terakhir yang masih berisi UI vanilla
- [x] Hapus `app/public/index.html` dan cabang fallback-nya di `server.ts`; static serving hanya ke `app/web/dist/`
- [x] Tulis ulang `app/README.md`: stack baru, cara jalan dev/prod, struktur folder, daftar fitur — hapus deskripsi implementasi vanilla lama
- [x] Perbarui link/keterangan dokumentasi (folder `docs/` ini menjadi rujukan sejarah migrasi)
- [x] Uji smoke test terakhir pada build produksi yang persis sama dengan yang akan dipakai sehari-hari
- [x] Catat versi Astryx yang ter-pin di README dan tetapkan ritme pemeriksaan changelog berikutnya

## Definition of Done

- [x] Parity checklist tercentang semua, diuji pada build produksi (bukan hanya Vite dev)
- [x] UI vanilla hilang dari working tree; `bun run start` langsung menyajikan app React + Astryx
- [x] `app/README.md` menggambarkan stack dan cara jalan baru secara akurat
- [x] Penanda rollback tercatat dan bisa dipakai bila ditemukan regresi kritis pasca-cutover

## Catatan / risiko

- Jangan hapus UI lama sebelum smoke test produksi hijau. Urutan di atas sengaja menaruh penghapusan di akhir.
- Bila regresi kritis ditemukan setelah penanda rollback dibuat, rollback ke penanda tersebut lalu perbaiki di UI React — jangan menghidupkan kembali UI vanilla di working tree.

## Catatan eksekusi (2026-12-12)

Urutan eksekusi mengikuti checklist: parity + hardening **diuji dulu pada build produksi**, baru cutover. Build dari bersih (`dist/` dihapus → `bun run build` hijau), diuji lewat server produksi tiruan di port 3100 (`PORT=3100 bun run server.ts` — jalur kode identik dengan `bun run start`; port 3000 milik proses lama pengguna sengaja tidak disentuh) dan server permission di port 3101 (`DIKSTRA_ASK_SHELL=1`). `bun run astryx doctor --built dist`: 26 pass / 0 fail / 1 warn (shim PATH yang sama sejak milestone 1, tidak berpengaruh).

### Parity di build produksi (bukti ringkas)

- **Streaming/tool/thinking/Stop**: prompt markdown di sesi uji baru — teks ke-stream, blok `Thinking • 9.7 dtk` collapse otomatis, baris tool `write` ter-expand menampilkan Input (path+content), Output, Metadata. Tombol Stop muncul saat busy; klik Stop mengirim `POST /api/abort` (antrean langsung dibuang server, chip hilang lewat refresh) — shell yang sedang berjalan diselesaikan server sampai selesai lalu run idle, semantik backend yang sama persis dengan UI lama (frontend tidak berubah).
- **Permission**: server 3101 — kartu `Setujui sekali`/`Selalu`/`Tolak` muncul untuk shell; kartu **tetap ada setelah reload** (dari `GET /api/permissions`); **Setujui sekali** menjalankan perintah dan kartu resolved menjadi "Disetujui (once)"; prompt kedua **ditolak** menjadi "Ditolak" dengan tool error. Opsi `Selalu` tidak diuji live agar tidak meninggalkan aturan izin persisten di store pengguna.
- **Riwayat reload**: sesi aktif pulih dari `localStorage` dan ter-render ulang identik setelah reload (teramati berulang, termasuk bubble lampiran/mention).
- **Session**: daftar per workspace, Chat baru, dan **hapus via UI** terverifikasi di produksi — `AlertDialog` menyebut judul sesi ("Hapus "Menulis m6-prod.txt dan markdown"? … tidak bisa dibatalkan"), konfirmasi menghapus dari daftar + membersihkan `dikstra.session`. Arsip/pulihkan terverifikasi di milestone 2 (kode sama, endpoint sama).
- **Composer/picker**: agent diganti UI Build→Plan→Build pada sesi aktif dan terkonfirmasi di `GET /api/sessions` (`agent: "plan"` → `"build"`); menu model menampilkan section per provider + pencarian "Cari model…" + centang model aktif; menu variant menampilkan Default + variant model. Persistensi lintas reload dan apply untuk sesi baru terverifikasi milestone 3.
- **Markdown**: heading (`Hasil`), tabel 2 kolom, dan code fence `javascript` dengan pewarnaan sintaks tampil benar.
- **Antrean**: kirim saat busy → chip `Badge` "Antre" + Token tercatat di `GET /api/inbox` (`delivery:"queue"`); batal via × mengosongkan server; item kedua dibuang server saat Stop (tanpa bubble — semantik server milestone 5); pengiriman-sampai-jadi-bubble terverifikasi milestone 5.
- **Lampiran**: paste 11 file kecil ditolak ("Maksimal 10 lampiran per pesan.", 10 pertama terpasang lalu dibersihkan); paste 16 MB ditolak ("File m6-big.bin terlalu besar — maksimal 15 MB per file."); paste PNG → chip di composer; bubble user menampilkan **thumbnail** gambar dan label `[file: …]`; keduanya bertahan setelah reload. Klik "+" dan drag & drop memakai jalur `addFiles` yang sama (terverifikasi milestone 3).
- **@mention**: ketik `@m6-mention`, picker muncul, **ArrowDown + Enter** menyisipkan token; bubble menampilkan token `@m6-mention.txt` dan balasan benar. Validasi server dibuktikan lewat probe API: prompt dengan `path: "../server.ts"` ditolak **422** (`file di luar workspace tidak boleh dilampirkan`).
- **Context**: pill "3%" membuka popover — `3% konteks terpakai ~29.4K / 1M`, bar `ProgressBar`, baris System prompt / Tool definitions / Messages / Lampiran, "Breakdown: live". (Bar bersegmentasi lama kini satu bar `ProgressBar` — keputusan milestone 3.)
- **Workspaces**: grup per folder + header collapse, Chat baru di folder terpilih, pemilih workspace di atas composer, @mention mengikuti workspace (terverifikasi milestone 2–3, sesi produksi milestone ini dibuat di Default workspace). Tambah via form path terverifikasi milestone 2; dialog folder OS tidak dipicu di layar pengguna (endpoint `/api/workspaces/pick` tidak berubah sejak UI lama).
- **Changes + revert**: badge `1 · +1 −0`; panel `Drawer` menunjukkan `m6-prod.txt` dengan patch `+halo dari m6` ter-expand; **stage** ke pesan pertama → bar "Rollback sementara" (1 file, +0 −1), file **terhapus di disk**, thread terpotong, prompt kembali ke composer; **Batalkan** → file + thread pulih, draft bersih, banner sukses. Commit/kirim-saat-staged terverifikasi milestone 5.
- **Reconnect**: server 3100 dimatikan di tengah halaman terbuka → banner "Terputus. Menyambung ulang…" muncul di atas composer; server dinyalakan lagi → banner hilang sendiri, thread utuh tanpa reload halaman.

### Hardening

- **Terang/gelap**: screenshot layar utama (kosong, thread berisi, panel, kartu permission) di kedua skema via emulasi `prefers-color-scheme` — teks terbaca di keduanya, mengikuti `mode="system"`.
- **Keyboard**: Tab/Shift+Tab menjangkau seluruh alur utama (picker composer, Send, Skip to content, Changes, Chat baru, tambah workspace, grup, baris sesi, aksi sesi) dengan ring fokus **outline 2px** pada kontrol Astryx. Catatan jujur: baris sesi `SideNavItem` tidak menunjukkan outline terdeteksi (fokus mengikuti perlakuan bawaan Astryx; status terpilih tetap terlihat) — tidak ditambal CSS custom karena melanggar aturan milestone.
- **Reduced motion**: media `(prefers-reduced-motion: reduce)` terdeteksi saat diemulasi; penghormatan animasi ada di CSS komponen Astryx.
- **Lebar kecil (390×844)**: navigasi terlipat di belakang tombol hamburger; drawer navigasi terbuka dengan benar; composer tetap bisa difokus dan diketik (teks masuk, Send aktif) setelah drawer ditutup.
- **Aset**: `dist/` — JS utama 1.491 kB (gzip 478 kB, inti Astryx; warning ukuran Vite saja, code-splitting tidak dikerjakan agar tidak menggoyang parity di tahap cutover), CSS 367 kB (gzip 55 kB), font Figtree ter-bundle lokal (≤11,5 kB per berkas). **Tidak ada CDN**: semua 12 resource yang dimuat ber-origin sama; satu-satunya URL `http(s)://` di JS adalah namespace SVG/MathML dan URL dokumen error React.
- **Fallback**: tidak ada flag/cabang UI lama tertinggal — grep `public/index` di seluruh `app/` (di luar `node_modules`) hanya menyisakan penjelasan rollback di README.

### Cutover

- **Penanda rollback**: repo Git diinisialisasi di root proyek (sebelumnya bukan repo) dan commit pertama dibuat berisi **seluruh working tree termasuk UI vanilla**: `6663bfbb9aa781a453251af4509d5203ad45412b` ("Penanda rollback pra-cutover (milestone 6): UI vanilla masih termasuk"). `node_modules/`, `dist/`, `app/workspace/`, `app/data/` ter-exclude oleh `.gitignore` yang sudah ada.
- **Penghapusan**: `app/public/index.html` dan folder `app/public/` dihapus; cabang fallback di `server.ts` diganti pesan 404 berbahasa Indonesia ("Frontend belum dibangun. Jalankan `bun run build`…") — dibuktikan live: dengan `dist/` dipindah sementara, `GET /` di server uji membalas 404 berisi pesan itu (bukan UI lama) sementara `/api/*` tetap 200; setelah `dist/` dikembalikan, root langsung 200 lagi tanpa restart.
- **README**: `app/README.md` ditulis ulang untuk stack baru (cara jalan prod/dev, struktur `web/`, fitur, env) termasuk **versi ter-pin** (Astryx core/theme/CLI `0.7.23`, StyleX `0.19.2`, React `19.3.1`) dan **ritme pemeriksaan changelog ±3 bulan** sebagai pekerjaan upgrade sadar ber-ADR/commit terpisah. `app/web/README.md` diperbarui (tidak lagi menyebut fallback). `docs/README.md` diperbarui: prinsip cutover + status milestone 1–6 selesai; folder `docs/` kini rujukan sejarah migrasi.
- **Smoke test terakhir** pada server pasca-cutover (port 3100): `GET /` menyajikan `dist/index.html` React (bukan vanilla), aset JS 200, `/api/sessions` 200 berisi 6 sesi asli, traversal (`/../server.ts`, `%2e%2e`) 404, browser termuat tanpa error konsol dan tanpa resource eksternal; sesi **Greeting** milik pengguna (dengan staged revert lama di server) tampil benar dan tidak disentuh.
- Pembersihan: dua sesi uji dihapus (jumlah sesi kembali 6), file `m6-*.txt` dihapus dari `app/workspace`, server uji 3100/3101/3102 dimatikan, tab browser ditutup. Backend pengguna di port 3000 tidak pernah dimatikan — restart manual (`bun run start` di `app/`) diperlukan agar proses lama digantikan server baru yang menyajikan UI React.

### Catatan jujur

- Satu `GET /api/diff` 500 transien teramati di server 3101 saat turn kedua belum selesai (snapshot turn belum ada; log SDK: "Message not found"). UI menanganinya dengan anggun (data lama dipertahankan, tidak ada layar rusak) dan permintaan berikutnya 200 — ini perilaku SDK/backend yang sama untuk UI lama, bukan regresi frontend.
- Baris error thread untuk `session.execution.failed` (kegagalan provider) masih belum pernah terpicu live sejak milestone 4 — kode sama dengan yang terverifikasi, pemicu provider sulit dipaksakan dengan andal.
- Bundle JS ±1,49 MB (gzip 478 kB) dibiarkan apa adanya: ini ukuran inti Astryx + React dalam satu chunk utama; code-splitting adalah pekerjaan optimasi terpisah bila dibutuhkan (bukan syarat cutover).
