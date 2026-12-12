# Milestone 12 — Sesi arsip, workspace, dan request

- ADR: [adr.md](adr.md)
- Milestone sebelumnya: [11 — Render error dan retry riwayat](../11-render-error-dan-retry-riwayat/task.md)
- Tujuan: daftar sesi/workspace konsisten dengan data sebenarnya — sesi arsip tampil dan terpulihkan dengan benar dan batas daftar tidak lagi membuang sesi lama diam-diam (isu 11), workspace bisa dihapus dari UI tanpa menghapus data sesinya (isu 14), dan request ganda diff/daftar sesi terukur turun (C-1 lama).

## Prasyarat

- Milestone 10 selesai (layout `App.tsx` stabil dengan Composer satu instance, supaya perubahan sidebar/daftar di sini tidak ikut merestruktur layout).
- Milestone 9 selesai (pola single-flight + trailing dari `reloadHistory` dipakai ulang untuk `refreshDiff` di sini).
- Milestone 7 selesai (endpoint baru `workspaces/remove` ikut guard CSRF/validasi path-nya).

## Pola eksekusi

Arsip+batas daftar (task 1) dan hapus workspace (task 2) adalah perubahan data/daftar; dedupe request (task 3) terakhir, setelah kedua jalur daftar stabil, agar pengukurannya bersih.

### Task 1 — Isu 11: sesi arsip tampil benar + batas daftar (`App.tsx:334`, `:370`, `server.ts:520`)

- [x] `activeSession` dicari di daftar aktif **dan** arsip; judul, breadcrumb, dan grup workspace mengikuti. Pemulihan dari `localStorage` saat boot juga memeriksa daftar arsip.
- [x] Server: naikkan batas `sessions.list` per workspace dan hilangkan irisan total 100 yang membuang sesi lama diam-diam (angka final dicatat di Catatan eksekusi; pagination hanya bila SDK mendukung cursor/offset dan jumlah sesi nyata menuntut).
- [x] Verifikasi: arsipkan sesi aktif, buka dari grup "Diarsipkan" → judul & breadcrumb benar; sesi lama di luar 100 terakhir bisa dibuka dan dipulihkan.

### Task 2 — Isu 14: hapus workspace (`server.ts` registry + UI sidebar)

- [x] Server: `POST /api/workspaces/remove { path }` — hanya untuk workspace terdaftar; workspace default ditolak 422; entri dihapus dari `data/workspaces.json`; ikut guard milestone 7.
- [x] Klien: `removeWorkspace` di `api.ts`; aksi hapus di UI workspace (mengikuti pola konfirmasi `AlertDialog` hapus sesi yang sudah ada) dengan teks bahwa sesi di folder itu tidak ikut terhapus, hanya berhenti tampil.
- [x] State sesudah hapus: bila workspace terhapus adalah yang terpilih untuk chat baru → jatuh ke default; sesi aktif di dalamnya tidak dipaksa pindah (riwayatnya tetap bisa dibuka selama sesi ada, daftarnya saja yang berubah) — perilaku ini dicatat di dialog.
- [x] Verifikasi: tambah workspace uji → hapus → hilang dari daftar dan `workspaces.json`; default tidak bisa dihapus (422 + UI tidak menawarkannya/ditolak).

### Task 3 — Request ganda diff & daftar sesi (C-1 lama; `App.tsx:298`, `:600`, `:611`, `:619`)

- [x] `refreshDiff` single-flight + trailing seperti `reloadHistory` milestone 9; konsolidasikan tiga effect pemicu menjadi satu sumber kebenaran pemicu (transisi idle/settle) tanpa mengubah kapan diff dianggap segar.
- [x] `reloadSessions` berbagi promise yang sedang berjalan (in-flight dedupe) agar pembuatan sesi yang memicu dua jalur reload hanya menembak satu pasang request.
- [x] Verifikasi: buka sesi → hitung request `/api/diff` di tab Network (target: 1, bukan 2–3); buat sesi baru → satu gelombang `/api/sessions`.

## Definition of Done

- [ ] Isu 11 dan 14 terverifikasi per tugasnya; request ganda C-1 terukur turun sesuai target task 3.
- [ ] Endpoint baru `workspaces/remove` ikut aturan Origin/Content-Type milestone 7, kontrak `/api/*` lama tidak berubah, matriks curl milestone 7 tetap lolos.
- [ ] `app/README.md` diperbarui bila ada perilaku baru yang terlihat pengguna (workspace remove, batas sesi).
- [ ] `npm test` hijau, `bun run build` + `astryx doctor --built dist` hijau, mode dev (`:5173` + proxy) tetap jalan; lint bersih di file yang disentuh.

## Catatan / risiko

- Angka batas daftar final adalah keputusan pengukuran, bukan tebakan: catat di Catatan eksekusi beserta alasan bila pagination masih ditunda.
- Hapus workspace bersifat satu arah untuk entri registry (data sesi aman); pastikan dialog UI membedakan dengan jelas dari hapus sesi agar tidak salah klik.

## Catatan eksekusi

**2026-12-12 — Task 1 (isu 11) selesai.** Server: batas `sessions.list` per workspace **50 → 500** dan irisan total `slice(0, 100)` dihapus dari `GET /api/sessions` — angka akhir adalah keputusan pengukuran: jumlah sesi nyata pengguna saat ini 8 (terukur di milestone 11), ringkasan sesi kecil, dan cursor pagination SDK (`SessionListInput.cursor`) memang didukung tetapi belum ada yang menuntutnya; pemicu kunjungan ulang pagination adalah jumlah sesi mendekati 500/workspace (keputusan terbuka ADR-012 dipertahankan). Klien: `activeSession` kini `sessions.find(...) ?? archivedSessions.find(...)`, sehingga judul H1, breadcrumb TopNav (nama workspace + judul), dan sinkronisasi staged-revert dari ringkasan sesi mengikuti sesi arsip yang sedang dibuka; restore boot dari `localStorage` memeriksa daftar arsip dan langsung membuka bagian Diarsipkan bila sesi tersimpan berada di sana. Verifikasi: (1) komponen (`App.composer.test.tsx`) — dengan sesi tersimpan hanya ada di arsip, judul tampil (H1+breadcrumb+item navigasi, bukan “Chat baru”), breadcrumb memuat nama workspace, bagian Diarsipkan terbuka, dan riwayat sesi arsip termuat di thread; (2) server nyata :3101 — dibuat 105 sesi probe dalam 2,2 detik: daftar aktif menjadi 113 dengan **seluruh** probe hadir termasuk yang tertua (batas lama 50/workspace + irisan 100 akan menahan sebagian besar probe ini), probe pertama diarsipkan lalu berpindah benar dari daftar aktif ke `?archived=1`, dan seluruh 105 probe dihapus kembali (daftar kembali 8 aktif / 0 arsip, tanpa sisa).

**2026-12-12 — Task 2 (isu 14) selesai.** Server: `POST /api/workspaces/remove {path}` mengikuti pola `session/delete` — path wajib (422), workspace default ditolak 422 dengan pesan eksplisit, path yang tidak terdaftar di `data/workspaces.json` ditolak 422, dan hanya entri registry yang dihapus (data sesi tidak disentuh); endpoint berada di bawah guard milestone 7 yang sama dengan semua `/api/*`. Klien: `removeWorkspace` di `api.ts`; aksi tempat sampah pada header grup workspace di sidebar (komponen baru `WorkspaceGroupItem` bermotif reveal yang sama dengan baris sesi, tidak pernah ditawarkan untuk workspace default), dialog konfirmasi kedua yang teksnya berbeda tegas dari hapus sesi (“berhenti tampil di daftar… tidak ikut terhapus dan bisa tampil lagi bila folder ditambahkan kembali; sesi yang sedang dibuka tidak dipindah”). State sesudah hapus: daftar workspace dimuat ulang dari server, pilihan workspace terpilih jatuh ke default, daftar sesi dimuat ulang, sesi aktif tidak dipaksa pindah, dan banner sukses menegaskan sesi tidak ikut terhapus; kegagalan menampilkan banner error dengan pesan server apa adanya. `app/README.md` diperbarui (perilaku hapus workspace + daftar sesi 500 + daftar endpoint). Verifikasi komponen: grup “WS Lain” punya aksi hapus sedangkan default tidak, dialog menyebut sesi tidak ikut terhapus (bukan teks permanen hapus sesi), konfirmasi memanggil endpoint sekali dengan path yang benar lalu grup hilang dari daftar dan banner sukses tampil. Verifikasi server nyata :3101: workspace probe ditambah (200, tercatat di `workspaces.json`), sesi dibuat di dalamnya (200), penghapusan mengembalikan 200 lalu workspace hilang dari `GET /api/workspaces`, dari `workspaces.json`, dan sesinya berhenti tampil di `GET /api/sessions` sementara `GET /api/messages` untuk sesi itu tetap menjawab 200 (data utuh); menghapus workspace default → 422, menghapus yang tidak terdaftar → 422, Origin jahat → 403, `Content-Type: text/plain` → 415 (matriks guard M7 utuh untuk endpoint baru). Probe sesi dan folder uji dibersihkan sesudahnya; registry kembali berisi entri pengguna semula.

**2026-12-12 — Task 3 (C-1 lama) selesai; angka sebelum/sesudah terukur dengan harness penghitung yang sama.** Diukur dulu pada kode sebelum perubahan (test penghitung ditulis lebih dahulu dan dijalankan terhadap perilaku lama): **buka sesi menembak 2 request `/api/diff`** — salah satunya tanpa parameter rentang pesan (`/api/diff?sessionID=ses_1` saja, karena effect lama menembak sebelum `userIDs` tersedia) — dan **dua pemicu reload pada tick yang sama menembak 4 request `/api/sessions`** (dua gelombang aktif+arsip). Sesudah perubahan: **buka sesi tepat 1 `/api/diff`**, dua pemicu sinkron menjadi **tepat satu gelombang (2 request: aktif + arsip)**, dan transisi run selesai (busy → idle, signature sesi/pesan/staged tidak berubah) tetap menyegarkan diff tepat satu kali. Mekanismenya: (1) `refreshDiff` ditulis ulang single-flight + trailing persis pola `reloadHistory` M9 — panggilan selama satu fetch berjalan menandai trailing untuk sesi aktif dan dijalankan tepat sekali sesudahnya, dengan guard sekuens lama dipertahankan; (2) tiga effect pemicu (transisi selesai-muat/run, perubahan sesi/staged/busy, ketersediaan daftar pesan user) dikonsolidasikan menjadi **satu effect sumber kebenaran settle**: fetch hanya dalam keadaan sesi aktif + tidak busy + riwayat selesai + daftar pesan user tersedia, pada transisi masuk settle atau perubahan isi settle dalam sesi yang sama (pesan user baru / staged berubah) — sehingga momen segar lama (riwayat selesai, run selesai, staged berubah, pesan user baru) semuanya masih memicu, hanya tidak lagi berlipat; pergantian sesi menekan pemicu sampai settle sesi baru sesudah muatnya sehingga tidak ada fetch dengan rentang pesan sesi lama (sumber tembakan tanpa-from/to pada baseline); panggilan imperatif buka panel Changes tidak berubah; (3) `reloadSessions` membagikan promise in-flight yang sama kepada semua pemanggil bersamaan dan membersihkannya saat selesai (penolakan tetap diteruskan ke tiap pemanggil). Verifikasi di level komponen App (`App.composer.test.tsx`, fetch ter-mock terhitung): ketiga angka di atas terikat assertion otomatis sehingga regresi ganda akan gagal di CI; tab Network browser tidak dijalankan di sesi ini (tidak ada harness browser — pola batas verifikasi yang sama seperti M9–M11), tetapi hitungan request pada jaringan mock adalah hitungan yang sama yang akan terlihat di Network karena semua jalur pemicu adalah jalur App yang asli.
