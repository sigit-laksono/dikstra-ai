# ADR-012 — Sesi arsip tampil benar, hapus workspace, request daftar/diff di-dedupe

- Status: Diusulkan — 2026-12-12
- Milestone: 12 — Sesi arsip, workspace, dan request
- Task: [task.md](task.md)
- Prasyarat urutan: milestone 10 selesai — layout `App.tsx` sudah stabil (Composer satu instance) sebelum sidebar/daftar sesi diubah; perubahan `server.ts` di sini juga berurutan setelah milestone 8–10.
- Asal: pecahan dari ADR-008 lama "Stabilitas stream dan riwayat" (isu audit 4–15) yang dipecah menjadi milestone 8–12 sebelum commit baseline. Keputusan di dokumen ini adalah dua butir keputusan 5 dari ADR lama, ditambah tugas C-1 lama (request ganda), tanpa perubahan substansi.

## Konteks

Data daftar sesi/workspace di `App.tsx` dan `server.ts` tidak konsisten:

1. **Sesi arsip tidak ditemukan sebagai sesi aktif.** Pemulihan dari `localStorage` saat boot hanya mencari di daftar aktif (`App.tsx:334`), dan judul sesi arsip aktif salah karena `activeSession` hanya dari daftar aktif (`App.tsx:370`).
2. **Batas daftar membuang sesi lama diam-diam** — server membatasi 50 sesi/workspace (`server.ts:520`) dan mengiris total 100; sesi di luar itu tidak bisa dibuka/dipulihkan walau datanya ada.
3. **Workspace tidak bisa dihapus** — registry hanya bertambah; satu-satunya cara keluar adalah mengedit `data/workspaces.json` manual.
4. **Request ganda** — diff di-fetch oleh tiga effect berbeda (`App.tsx:600`, `:611`, `:619`) dan `reloadSessions` selalu dua request (aktif + arsip), sehingga satu transisi bisa menembak 2–3 request `/api/diff` dan dua gelombang `/api/sessions`.

## Keputusan

1. **Sesi arsip ikut dicari, batas daftar dinaikkan** (ADR lama keputusan 5). `activeSession` dicari di daftar aktif **dan** arsip; judul, breadcrumb, grup workspace, dan restore `localStorage` mengikutinya. Server menaikkan batas `sessions.list` per workspace dan menghilangkan irisan total 100 yang membuang sesi lama diam-diam. Pagination sejati hanya bila SDK mendukung cursor/offset dan jumlah sesi nyata menuntut — bukan sekarang.
2. **Hapus workspace lewat endpoint sendiri** (ADR lama keputusan 5). `POST /api/workspaces/remove { path }` mengikuti gaya POST yang sudah ada dan ikut guard milestone 7; hanya untuk workspace terdaftar; workspace default ditolak 422. Sesi di dalamnya tidak dihapus datanya, hanya berhenti tampil di daftar — dinyatakan eksplisit di dialog konfirmasi UI.
3. **Request daftar/diff di-dedupe dengan pola milestone 9** (tugas C-1 lama). `refreshDiff` single-flight + trailing seperti `reloadHistory` di milestone 9, dengan tiga effect pemicu dikonsolidasikan menjadi satu sumber kebenaran pemicu (transisi idle/settle) tanpa mengubah kapan diff dianggap segar. `reloadSessions` berbagi promise yang sedang berjalan agar dua jalur reload menjadi satu pasang request.

## Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Pagination sesi sekarang | Optimasi untuk skala yang belum terbukti (jumlah sesi). Naikkan batas dulu, ukur, baru eskalasi bila SDK mendukung dan jumlah sesi nyata menuntut. |
| Hapus workspace dengan ikut menghapus sesi di dalamnya | Menghapus data user secara destruktif dari aksi daftar; perilaku yang benar adalah berhenti tampil saja, dan itu dinyatakan di dialog. |

## Konsekuensi

- (+) Sesi arsip bisa dibuka dengan judul/breadcrumb benar dan dipulihkan saat boot; sesi lama di luar 100 terakhir bisa dibuka lagi.
- (+) Workspace yang tidak dipakai lagi bisa dihapus dari UI tanpa menyentuh data sesinya; workspace default terlindungi 422.
- (+) Request ganda terukur turun: buka sesi menembak satu `/api/diff`, bukan 2–3.
- (−) Endpoint baru `workspaces/remove` menambah permukaan `/api/*` — mengikuti kontrak lama untuk klien sah dan tunduk guard milestone 7.
- (−) Menaikkan batas daftar tanpa pagination berarti daftar besar dimuat sekaligus; diterima sampai pengukuran menuntut pagination.

## Keputusan terbuka

1. **Pagination daftar sesi sejati** — hanya bila SDK mendukung cursor/offset dan jumlah sesi nyata menuntut; angka batas final dicatat di Catatan eksekusi, bukan ditebak di dokumen ini.
