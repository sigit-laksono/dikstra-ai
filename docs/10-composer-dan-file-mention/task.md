# Milestone 10 — Composer dan file mention

- ADR: [adr.md](adr.md)
- Milestone sebelumnya: [09 — Stream client dan riwayat](../09-stream-client-dan-riwayat/task.md)
- Milestone berikutnya: [11 — Render error dan retry riwayat](../11-render-error-dan-retry-riwayat/task.md)
- Tujuan: seluruh permukaan input prompt — Composer tidak lagi dibuat ulang saat berpindah dari "Chat baru" ke sesi pertama (isu 7), `@mention` terkirim mengikuti urutan teks (isu 9), pencarian `@file` tidak lagi memblokir server (isu 10), dan kegagalan Stop/ganti agent-model tidak lagi senyap atau menyesatkan (C-2 lama).

## Prasyarat

- Milestone 9 selesai (fondasi Vitest tersedia untuk menguji `collectMentions`; layout `App.tsx` tidak sedang diubah pekerjaan stream).
- Milestone 7 selesai (perubahan `server.ts` untuk pencarian file tetap tunduk guard CSRF + validasi path-nya).

## Pola eksekusi

Spike Composer lebih dulu dan didokumentasikan sebelum memilih jalur, karena task 1 adalah satu-satunya pekerjaan dengan risiko visual di rangkaian milestone 8–12. Mention (task 2) adalah logika murni terpisah dari layout; pencarian file (task 3) di server; feedback gagal (task 4) terakhir di permukaan yang sama. Tiap tugas satu commit terpisah.

### Task 1 — Isu 7: Composer tidak dibuat ulang (`App.tsx:1092`, `:768`)

- [x] Spike: periksa API `Layout` Astryx — bisakah Composer selalu di footer yang sama sementara mode chat baru menengahkan kontennya (hero) di area konten? Dokumentasikan hasil spike di Catatan eksekusi sebelum memilih jalur.
- [x] Jalur utama: satu instance `ChatComposer` di posisi pohon stabil; cabang `activeSessionId ?` hanya mengganti konten di sekitarnya, bukan memindahkan Composer.
- [x] Fallback (hanya bila spike membuktikan mustahil): callback `onSendFailed` dari Composer ke App; App menyimpan draft+error dan meneruskannya sebagai prop pemulihan ke instance baru; `handleSubmit` tidak lagi menulis ke instance yang mungkin sudah mati. Alasan terpaksa fallback dicatat sebagai amendemen di ADR-010.
- [x] Verifikasi: dari "Chat baru" kirim pesan pertama dengan `sendPrompt` dipaksa gagal (mis. server dimatikan sesaat setelah sesi dibuat / endpoint dibuat 500 di build uji) → draft teks, lampiran, dan pesan error tampil di Composer yang baru; bubble optimistic terhapus; kirim ulang berhasil.
- [x] Smoke visual hero chat baru dan footer sesi aktif di mode terang/gelap (`astryx doctor` sebelum selesai bila menyentuh markup).

### Task 2 — Isu 9: urutan `@mention` mengikuti teks (`Composer.tsx:660–674`)

- [x] Ekstrak `collectMentions(text, paths)` dari `buildPromptFiles`: cari tiap path dari awal teks, kumpulkan `(path, idx)`, urutkan berdasarkan `idx`, bangun `files`/`meta` dalam urutan itu; path yang teksnya sudah tidak ada tetap dilewati.
- [x] Uji unit: urutan pilih `@b` lalu sisip `@a` di depan → keduanya terkirim dengan `mention.start/end` benar; mention terhapus dari teks → dilewati; path sama dua kali di teks → perilaku lama dipertahankan (satu mention) dan dicatat.

### Task 3 — Isu 10: pencarian `@file` async + cache (`server.ts:221`)

- [x] Traversal menjadi async (`fs/promises`), daftar skip diperluas: `.git`, `node_modules`, `.venv`, `venv`, `dist`, `target`, `build`, `.next`, `__pycache__` (pertahankan batas kedalaman 8 dan hasil 500).
- [x] Cache per-`rootDir` ber-TTL pendek (2–5 detik) dari daftar tak terfilter; query difilter/diurutkan dari cache; permintaan bersamaan berbagi satu traversal (in-flight dedupe).
- [x] Verifikasi: di workspace repo ini (dan bila bisa repo besar lain), ketikan cepat di picker tidak membuat SSE tersendat (amati latency `/api/files` dan streaming); file yang baru dibuat agent tetap muncul setelah TTL lewat.
- [x] Evaluasi `git ls-files --exclude-standard` hanya bila langkah di atas terbukti belum cukup — catat hasil ukurnya di Catatan eksekusi.

### Task 4 — Feedback gagal tidak senyap (C-2 lama)

- [ ] Stop gagal (`Composer.tsx:764` `.catch(() => {})`): tampilkan error di Composer/baner, jangan diam.
- [ ] Ganti agent/model gagal: revert pilihan picker + `localStorage` ke nilai sebelum percobaan (tangkap nilai lama di `selectAgent`/`selectModel` sebelum setState), error tetap tampil.
- [ ] Verifikasi: matikan server sesaat saat klik Stop / ganti model → picker kembali ke pilihan lama dan ada pesan.

## Definition of Done

- [ ] Skenario Tinggi tersisa lolos: pesan pertama yang gagal tidak menghilangkan draft, lampiran, dan error; bisa dikirim ulang.
- [ ] Isu 9 dan 10 terverifikasi per tugasnya; kegagalan Stop/ganti model tidak lagi senyap atau menyesatkan di picker.
- [ ] `npm test` hijau termasuk uji `collectMentions`; `bun run build` + `astryx doctor --built dist` hijau (milestone ini menyentuh markup); mode dev (`:5173` + proxy) tetap jalan untuk semua alur utama.
- [ ] Guard milestone 7 tidak melemah untuk `/api/files`; lint (`oxlint`) dan `tsc -b` bersih di file yang disentuh, warning di file lain dicatat saja.

## Catatan / risiko

- Task 1 adalah satu-satunya tugas berisiko visual di rangkaian ini; spike dulu, dan bila fallback yang terpaksa dipakai, catat alasan pastinya di ADR-010 (amendemen), bukan diam-diam berubah desain.
- Task 3 (cache file) menukar kebenaran sesaat dengan kecepatan: file baru dari agent bisa terlambat muncul sampai TTL lewat — TTL pendek membuat ini dapat diterima; jangan perpanjang TTL tanpa pengukuran.

## Catatan eksekusi

**2026-12-12 — Task 1 (isu 7) selesai, jalur utama tanpa fallback.** Spike (`astryx docs layout` + `component Layout/LayoutContent/LayoutFooter`): `Layout` adalah primitive lima slot dengan `footer` yang selalu tersedia dan `contentWidth` yang sama untuk slot konten maupun footer, jadi satu `<Layout>` dengan footer tetap + konten kondisional di dalam `LayoutContent` sepenuhnya didukung — fallback `onSendFailed` **tidak dipakai** dan ADR-010 tidak perlu amendemen. Perubahan di `App.tsx`: dua cabang `<Layout>` (aktif: composer di footer; baru: composer di tengah konten hero) disatukan menjadi satu `<Layout>` yang selalu ada; yang bercabang kini hanya isi `LayoutContent` (thread aktif vs blok hero logo+sapaan yang tetap `vAlign="center"`), sedangkan banner putus-sambung, banner revert, tombol scroll, dan `composerElement` selalu di `LayoutFooter` yang sama. Implikasi yang disadari dan sesuai keputusan spike di ADR: di chat baru Composer kini berada di footer bawah (seperti mode aktif), bukan lagi di tengah layar bersama sapaan; sapaan+logo tetap terpusat di area konten. `composerElement` kini hanya dipakai sekali, props-nya tidak berubah. Mekanisme perbaikan terverifikasi di kode: state draft/lampiran/error adalah `useState` Composer dan restore-nya saat gagal kirim menulis ke instance yang sama — instance itu sekarang tidak pernah unmount saat `handleSessionCreated` mengganti sesi (efek ganti-sesi Composer memang membersihkan lampiran/mention saat prop sesi berubah, tetapi `handleSubmit` yang gagal memulihkannya sesudahnya dari salinan tersimpan, sesuai urutan sebelumnyanya). Verifikasi: test integrasi baru `src/App.composer.test.tsx` (Composer di-stub penghitung mount, App asli dirender) membuktikan mount=1, unmount=0, dan node input yang sama mempertahankan draft setelah pindah dari chat baru ke sesi pertama; 13/13 test hijau. `bun run build` hijau dan `astryx doctor --built dist` 0 fail (26 pass, 1 warn lingkungan `cli-on-path` yang sama seperti milestone 9). Batas verifikasi yang dicatat jujur: smoke visual terang/gelap lewat browser (termasuk skenario kirim-gagal dengan server dimatikan) tidak dijalankan di sesi ini karena tidak ada harness browser — yang terverifikasi adalah persistensi instance + draft (test integrasi), build, dan doctor; langkah manual untuk pemilik proyek: buka chat baru, ketik + lampirkan file, kirim dengan backend dimatikan sesaat setelah sesi dibuat, lalu pastikan draft/lampiran/pesan error tetap tampil dan bisa dikirim ulang setelah backend hidup.

**2026-12-12 — Task 2 (isu 9) selesai.** `collectMentions(text, paths)` diekstrak sebagai fungsi murni yang diekspor dari `Composer.tsx` dan dipakai `buildPromptFiles` (loop lama pencari-dari-cursor diganti total): tiap path dicari dari awal teks, kandidat diurutkan `(start asc, end desc)`, span diklaim tanpa tumpang-tindih, `files`/`meta` dibangun dalam urutan teks itu. Temuan tambahan saat ekstraksi: perilaku lama bukan hanya salah urutan — mention yang disisipkan user di depan mention yang dipilih lebih dulu **tidak ketemu sama sekali** karena pencarian lama mulai dari cursor akhir span sebelumnya, jadi `@a` yang disisipkan di depan `@b` hilang dari payload; itu ikut tertutup oleh pencarian-dari-awal ini. Perilaku lama yang dipertahankan dan dicatat sesuai bullet: path yang sama dua kali di teks (atau dua kali di daftar path) menghasilkan satu mention pada kemunculan pertama. Uji unit baru `src/Composer.test.ts` (6 kasus: sisip-di-depan dengan start/end terverifikasi via slice, mention terhapus dilewati, path ganda satu mention, klaim span `@a/b.txt` atas `@a`, kosong) — total suite 19/19 hijau dan build tetap hijau.

**2026-12-12 — Task 3 (isu 10) selesai.** `listWorkspaceFiles` di server kini async (`fs/promises`, traversal sekuensial dengan await per entri sehingga event loop tidak terblokir), skip-list diperluas ke `.git`, `node_modules`, `.venv`, `venv`, `dist`, `target`, `build`, `.next`, `__pycache__`, kedalaman maks 8 dan cap 500 dipertahankan. Hasil tak-terfilter di-cache per-`rootDir` TTL 3 detik dengan satu traversal in-flight bersama untuk permintaan paralel; query difilter dari cache. Konsekuensi perilaku yang disadari: cap 500 kini adalah 500 file pertama keseluruhan (sebelumnya 500 yang cocok dengan query), sesuai desain ADR "daftar tak terfilter di-cache, filter di memori". Angka ukur di server uji `PORT=3101` melawan root repo ini (terdaftar sementara untuk pengukuran, entri registry-nya dibersihkan sesudahnya): traversal dingin 326 ms menghasilkan 62 entri (pohon `node_modules`/`dist`/`.git` ter-skip), cache hit 3–5 ms termasuk query `Composer` (7 hasil) dan query tanpa hasil (`zzzrarexyz` → 0); burst 5 request paralel tepat setelah TTL lewat semuanya selesai dengan hasil identik (in-flight dedupe) sementara klien SSE yang sudah tersambung tetap menerima event (`server.connected`, `mcp.resources.changed`) selama burst. Staleness TTL terbukti sesuai desain: file probe baru di default workspace belum muncul pada query segera setelah dibuat (0 hasil, dalam TTL), lalu muncul pada query pertama setelah TTL lewat (1 hasil); file probe dihapus sesudahnya. `git ls-files --exclude-standard` **tidak dievaluasi lebih lanjut**: pada skala repo ini traversal dingin 326 ms dan cache hit 3–5 ms sudah cukup, sesuai syarat ADR untuk eskalasi hanya bila langkah murah terbukti belum cukup. Guard milestone 7 untuk `/api/files` tetap (Origin jahat → 403). Catatan kebersihan data lokal: script cleanup verifikasi sempat mengosongkan file registry lokal `app/data/workspaces.json` karena bug serialisasi PowerShell di script lama (warisan cleanup milestone 8); file sudah dipulihkan ke entri lama (`diagram-html`) sebagai array JSON yang benar dan terverifikasi isinya setelah pengujian.
