# ADR-017 — Pengaturan ala Preferences OpenCode Desktop: halaman penuh, mulai dari Models saja

- Status: Diterima — 2026-12-12 (dieksekusi 2026-12-12; isi halaman Models-nya — Jadikan default per baris — **disupersede ADR-018** dengan pola desktop: title generation model + visibility; lihat Catatan eksekusi di task.md)
- Milestone: 17 — Pengaturan Models (halaman Preferences, fase awal)
- Task: [task.md](task.md)
- Mensupersede sebagian: ADR-016 (hanya konsep layout & scope UI Pengaturan; keputusan backend ADR-016 — store `data/settings.json`, pencabutan `DIKSTRA_MODEL`, `DIKSTRA_ASK_SHELL` server-only, tanpa edit `opencode.json` — tetap berlaku penuh).
- Prasyarat urutan: milestone 1–16 selesai.

## Konteks

Menu Pengaturan milestone 16 dibangun sebagai Drawer empat bagian (Tampilan, Model & Provider, Izin & Keamanan, Server) dari tombol gear. Setelah melihat hasilnya, pengguna mengoreksi konsepnya (diskusi 2026-12-12, referensi screenshot Preferences OpenCode Desktop):

1. **Layout yang dimaksud adalah halaman Preferences penuh ala OpenCode Desktop**: tombol kembali ("Back to app") di kiri atas, navigasi daftar di kolom kiri (Preferences, Appearance, Notifications, Shortcuts, Providers, Models, Extensions, Projects, Worktrees, Servers, Pairing, Browser, Experimental, About), dan konten berupa baris-baris setting (label + deskripsi di kiri, kontrol di kanan) di kolom kanan — bukan panel geser di atas thread.
2. **Mulai dari yang simple dulu**: jangan semua bagian sekaligus. Titik awalnya **Models** — cakupan paling masuk akal karena data & jalur tulisnya sudah ada dan terverifikasi (model default di `data/settings.json`, katalog dari `/api/models`, provider terhubung dari integration list).
3. Permukaan luas ala desktop (Appearance, Notifications, Shortcuts, Extensions, Servers, Pairing, Browser…) adalah peta masa depan: item nav bisa ditambah satu per satu saat setting di baliknya benar-benar ada backend/UI-nya — bukan placeholder kosong dari awal.

## Keputusan

1. **Halaman Pengaturan = halaman penuh pengganti shell utama**, struktur meniru screenshot: kolom kiri berisi tombol kembali ke aplikasi + daftar navigasi setting (fase ini hanya satu item: **Models**), kolom kanan berisi konten halaman terpilih. Buka dari item **Setting** di bagian paling bawah sidebar utama; keluar lewat tombol kembali atau navigasi item lain kelak. Drawer Pengaturan milestone 16 dihapus.
2. **Scope fase awal: Models saja.** Kontennya:
   - Baris/daftar model per provider (nama model + id `provider/model`): model yang sedang jadi default ditandai Badge **Default**; model lain punya tombol **Jadikan default** yang menulis lewat `POST /api/settings/model` yang sudah ada (ADR-016).
   - Keadaan tanpa default eksplisit ditampilkan jujur sebagai "Otomatis — model pertama dari config"; bila default sedang ter-set ada aksi **Hapus default** (kembali ke otomatis).
   - Daftar **provider terhubung** (read-only, dari integration list) sebagai teks pendukung di halaman yang sama.
3. **Tidak ada item nav placeholder.** Item lain (Preferences/General, Appearance, Notifications, Providers terpisah, Extensions, dst.) baru muncul saat halaman isinya dikerjakan — masing-masing lewat ADR/task berikutnya mengikuti pola milestone ini. Search box di screenshot juga tidak dibuat sebelum ada isinya.
4. **Backend tidak berubah.** Semua endpoint milestone 16 tetap (settings/model/integrations/shells/permissions/server-info/reload); yang belum punya halaman (shell, izin tersimpan, info server, usage limits, preferensi tampilan) tetap berfungsi lewat jalur existing-nya (toggle tema TopNav, localStorage) atau menunggu halamannya sendiri. Tidak ada endpoint baru di milestone ini.
5. **Perilaku di luar halaman Pengaturan tidak berubah**: picker composer, toggle tema cepat, preferensi thinking/markdown yang sudah ter-wire ke Thread (jalur UI-nya menyusul di halamannya sendiri), dan sesi berjalan tidak ikut ter-reset saat masuk/keluar halaman Pengaturan.

## Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Drawer empat bagian tetap (konsep ADR-016) | Ini konsep yang dikoreksi pengguna: setting dimaksud adalah halaman Preferences tersendiri, bukan panel di atas thread — dan empat bagian sekaligus terasa ribet untuk titik awal. |
| Halaman penuh dengan semua item nav desktop sejak awal (banyak yang kosong/placeholder) | Item tanpa isi adalah setting placebo; screenshot dipakai sebagai peta struktur, bukan daftar belanja yang harus jadi sekaligus. Item ditambah saat halamannya jadi. |
| Models tetap sebagai selector dropdown kecil di panel | Memperbaiki layout tanpa menyederhanakan masalah: satu-satunya setting yang diminta sekarang adalah model, dan daftar model per provider dengan tombol jadikan-default lebih mudah dipindai daripada dropdown panjang — sekaligus membuktikan pola halaman+baris untuk halaman berikutnya. |
| Membuang endpoint backend milestone 16 yang belum ada halamannya (shell/permissions/server-info) | Endpoint itu sudah terverifikasi dan murah perawatannya; membuangnya berarti membangun ulang nanti. UI-nya yang ditunda, bukan backend-nya. |

## Konsekuensi

- (+) Pengaturan terasa seperti produk desktop yang dikenal pengguna: satu tempat bernama jelas, navigasi stabil, dan halaman Models menjawab pertanyaan paling dasar ("model apa yang dipakai sesi baru, dan bagaimana menggantinya") dalam satu layar.
- (+) Pola halaman (nav kiri + baris kanan + tombol kembali) sekarang terbukti sekali; menambah halaman berikutnya (Appearance, Providers, dst.) tinggal menambah item nav + halaman, tanpa mengubah pola.
- (+) Tidak ada perubahan backend — risiko regresi terbatas pada permukaan halaman Pengaturan.
- (−) Preferensi tampilan (thinking/markdown) dan setting server (shell, izin tersimpan, reload) untuk sementara tidak punya permukaan UI lagi sampai halamannya dibuat; endpoint & wiring internalnya tetap ada dan berfungsi (toggle tema TopNav, default lokal thread).
- (−) Halaman penuh menggantikan shell utama: pengguna yang membuka Pengaturan tidak melihat thread/sidebar sampai kembali. Itu memang perilaku Preferences desktop yang diminta, dan tombol kembali selalu terlihat.

## Keputusan terbuka

1. **Halaman berikutnya setelah Models**: urutan kandidat — Providers (connect/status integration & credential), Appearance (tema/thinking/markdown dari milestone 16), Preferences/General (perilaku default sesi). Diputusin lewat ADR milestone berikutnya.
2. **Isi halaman Models fase lanjutan**: pencarian/filter model, variant default per model, info context limit per model dari katalog — hanya bila kebutuhan nyata muncul.
3. **Struktur nav**: saat item bertambah, apakah perlu grouping/search seperti screenshot — diputusin saat jumlah item cukup berbicara.

## Bukti analisis (2026-12-12)

- Screenshot Preferences OpenCode Desktop dari pengguna: nav kiri (Back to app, Search, Preferences, Appearance, Notifications, Shortcuts, Providers, Models, Extensions, Projects, Worktrees, Servers, Pairing, Browser, Experimental, About); konten General berupa baris label+deskripsi dengan kontrol kanan (Interface layout pilihan kartu, Language dropdown, Default environment dropdown, Auto-accept permissions switch, Show agent switch, Follow-up behavior dropdown `Steer`, Keep side panel open switch).
- Milestone 16 (ADR-016, selesai hari yang sama): panel Drawer `Settings.tsx` empat bagian + endpoint `/api/settings/*` terverifikasi end-to-end (model default diterapkan ke sesi baru, shell set/reset, saved permissions, usage limits). Endpoint & store-nya dipakai ulang apa adanya oleh halaman Models; hanya permukaan UI-nya yang diganti.
- Permukaan yang sudah ada untuk halaman Models: `GET /api/models` (provider + model + variants), `GET /api/settings` (modelDefault), `POST /api/settings/model` (termasuk null untuk otomatis), `GET /api/settings/integrations` (provider terhubung) — semuanya di `server.ts`/`api.ts` milestone 16.
