# Milestone 2 — Shell dan navigasi

- ADR: [adr.md](adr.md)
- Tujuan: kerangka aplikasi (rail session/workspace + header) hidup di React + Astryx, terkoneksi ke API yang sama seperti UI lama.

## Prasyarat

- Milestone 1 selesai (fondasi Vite + Astryx + proxy jalan).

## Tugas

- [x] Layout utama dengan `AppShell` + `SideNav` + `TopNav`; area konten dan composer masih placeholder bertanda jelas
- [x] Header rail: judul aplikasi dan tombol "Chat baru" (reset ke chat baru, perilaku sama seperti lama)
- [x] Grup workspace: header folder per workspace yang bisa dilipat (`Collapsible`), klik header memilih workspace untuk chat baru, penanda workspace aktif/missing
- [x] Form tambah workspace: input path manual + tombol "Pilih folder…" (dialog OS via `POST /api/workspaces/pick`), simpan via `POST /api/workspaces`, tampilkan error dari server apa adanya
- [x] Daftar session per workspace dari `GET /api/sessions`: judul, waktu relatif, status aktif; klik untuk membuka sesi
- [x] Aksi per session: arsip/pulihkan (`POST /api/session/archive`) dan hapus dengan konfirmasi yang menyebut judul sesi (`POST /api/session/delete`)
- [x] Toggle "Arsip (n)" untuk melihat/menyembunyikan session terarsip (`GET /api/sessions?archived=1`)
- [x] Pulihkan session terakhir dari `localStorage` saat load pertama; sinkronkan pilihan workspace saat berpindah session
- [x] Bar pemilih workspace untuk chat baru (yang di UI lama tampil di atas composer) — siapkan slotnya; perilaku penuhnya diselesaikan di milestone 3
- [x] Tombol Changes di `TopNav` sebagai placeholder non-aktif sampai milestone 5
- [x] Verifikasi responsif: nav bisa dilipat/tertutup di lebar kecil memakai perilaku bawaan komponen

## Definition of Done

- [x] Daftar session tampil berkelompok per workspace dan bisa dibuka; chat baru, arsip, pulih, dan hapus berfungsi melawan API yang sama
- [x] Tambah workspace lewat path manual dan lewat dialog folder berhasil; session baru memakai directory workspace terpilih (pembuatan sesi terjadi di alur kirim milestone 3 — state workspace terpilih sudah tersimpan di `localStorage` `dikstra.workspace` dan slot picker menampilkannya; `POST /api/session {directory}` terverifikasi di level API)
- [x] Reload halaman memulihkan session terakhir (perilaku lama tidak regresi)
- [x] Navigasi bisa dipakai penuh dengan keyboard (Tab/Enter/Escape) tanpa jebakan fokus
- [x] Tidak ada CSS custom untuk shell di luar slot/layout bawaan

## Catatan / risiko

- Perilaku "header workspace yang hilang (missing) saat foldernya sudah tidak ada" dari UI lama harus ikut terbawa.
- Jangan sentuh area thread/composer melebihi placeholder — itu milestone 3 dan 4.

## Catatan eksekusi (2026-12-11)

- **Struktur**: `AppShell` (`banner`/`topNav`/`sideNav`) + `Layout`/`LayoutContent`/`LayoutFooter` untuk area thread (placeholder milestone 4) dan slot picker workspace + composer (placeholder milestone 3) yang terpin di bawah. `TopNav`: crumb judul sesi aktif/"Chat baru" di `startContent`, tombol `Changes` disabled di `endContent`. `SideNav`: `SideNavHeading` ("Dikstra", subheading "chat spike · opencode sdk"), `topContent` berisi tombol "Chat baru", label "Workspaces" + tombol tambah, dan form tambah workspace; `footer` berisi toggle "Arsip (n)".
- **Grup workspace memakai `collapsible` bawaan `SideNavItem` (children), bukan komponen `Collapsible` generik** — penyesuaian dari bunyi ADR/task: perilaku lama menuntut klik header = memilih workspace, sedangkan lipat-buka adalah tombol chevron terpisah. `SideNavItem` menyediakan persis pemisahan itu (label bisa diklik untuk memilih, toggle [`Collapse …`] terpisah untuk melipat); `Collapsible` generik hanya bisa melipat saat header diklik. Perilaku sesuai task dipertahankan penuh. Penanda aktif = `isSelected`; penanda missing = `Badge` "missing" + klik header menampilkan banner "Folder workspace tidak ditemukan: …" tanpa memilih (sama seperti lama).
- **Tidak ada CSS custom**: tidak ada `<div>`/hex/px/`xstyle` di kode shell. Layout murni komponen Astryx (`AppShell`/`SideNav`/`TopNav`/`SideNavItem`/`Stack`/`Layout`/`Card`/`Banner`/`AlertDialog`/`TextInput`/`Badge`/`IconButton`). Satu-satunya `<span>` adalah pola resmi `useContainerReveal` dari template Astryx untuk aksi baris (arsip/hapus) yang muncul saat hover/fokus. Ikon folder/archive/restore/trash/plus dibuat sebagai komponen SVG lokal di `src/icons.tsx` (Astryx tidak punya makna bawaan untuk itu; polanya mengikuti contoh resmi `SideNavNestedItems`) — tanpa CSS.
- **Collapse rail desktop tidak diaktifkan** (`collapsible`/`resizable` pada `SideNav` dibiarkan default): form tambah workspace tinggal di `topContent` yang tidak ramah mode icon-bar. Kebutuhan "nav bisa dilipat/tertutup di lebar kecil" dipenuhi drawer mobile bawaan `AppShell` (terverifikasi di 390px: toggle "Open navigation", drawer berisi rail, Escape menutup).
- **Konfirmasi hapus memakai `AlertDialog`** (judul menyebut nama sesi, deskripsi permanen, tombol Batal) menggantikan konfirmasi inline UI lama; Escape/Batal menutup tanpa aksi.
- **Picker workspace**: slot di `LayoutFooter` hanya tampil saat belum ada sesi aktif (aturan visibilitas lama), menampilkan nama + path workspace terpilih untuk chat baru. Menu pemilih penuhnya milestone 3; klik header grup di sidebar sudah berfungsi memilih sekarang.
- **Kode baru**: `app/web/src/App.tsx` ditulis ulang sebagai shell; `app/web/src/api.ts` (klien tipis endpoint sessions/workspaces, error server dilempar apa adanya dari field `error`); `app/web/src/icons.tsx`. `app/server.ts` dan `app/public/index.html` tidak disentuh di milestone ini. Key `localStorage` sama persis dengan UI lama (`dikstra.session`, `dikstra.workspace`) sehingga sesi terakhir pengguna terbawa antar-UI di origin yang sama.
- **Verifikasi yang dijalankan**:
  - `bun run build` hijau; `bun run astryx doctor --built dist` exit 0, no failures (cek `core-props` memvalidasi semua props yang dipakai).
  - Instance prod test port 3100 (kode baru): `/` menyajikan build baru; `/api/workspaces` dan `/api/sessions` live cocok bentuknya dengan tipe di `api.ts` (2 workspace, 6 sesi).
  - Smoke API dengan sesi sekali-pakai di 3100: buat (`POST /api/session {directory}`) → arsip → pulihkan → hapus, semua transisi daftar aktif/arsip benar; tambah workspace path buruk ditolak 422; sesi temp dibersihkan (jumlah sesi kembali 6).
  - Browser nyata (dev 5173): snapshot menunjukkan grup per workspace dengan tombol collapse terpisah; klik sesi membuka (h1 + crumb berubah, `dikstra.session` terisi, `dikstra.workspace` tersinkron ke folder sesi); reload memulihkan sesi; "Chat baru" membersihkan sesi aktif dan menampilkan slot picker; klik header grup mengganti workspace terpilih; collapse/expand grup bekerja; form path buruk menampilkan error server apa adanya ("folder tidak ditemukan: …") di bawah input; path default yang sudah terdaftar menutup form dan memilih workspace; dialog hapus muncul menyebut judul sesi dan tertutup oleh Escape (tanpa menghapus); traversal Tab mencapai tombol sesi/aksi; viewport 390px menampilkan drawer mobile yang bisa dibuka/ditutup Escape.
  - Tombol "Pilih folder…" terhubung ke `POST /api/workspaces/pick` yang sama seperti UI lama, tetapi **tidak ditekan selama verifikasi** agar dialog folder OS tidak muncul di layar pengguna; endpoint-nya sendiri tidak berubah.
  - Screenshot light dan dark ditinjau: rail, grup terlipat/terbuka, form + error, slot picker, dan placeholder thread/composer tampil rapi tanpa styling custom.
  - Server lama di port 3000 tidak disentuh (masih 6 sesi); instance test 3100, Vite dev 5173, dan tab browser verifikasi sudah ditutup.
- Bundle JS naik ke ~1,0 MB setelah suite AppShell masuk (warning ukuran Vite saja; code-splitting ditunda ke hardening milestone 6).
