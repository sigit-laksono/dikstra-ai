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

- [ ] Spike: periksa API `Layout` Astryx — bisakah Composer selalu di footer yang sama sementara mode chat baru menengahkan kontennya (hero) di area konten? Dokumentasikan hasil spike di Catatan eksekusi sebelum memilih jalur.
- [ ] Jalur utama: satu instance `ChatComposer` di posisi pohon stabil; cabang `activeSessionId ?` hanya mengganti konten di sekitarnya, bukan memindahkan Composer.
- [ ] Fallback (hanya bila spike membuktikan mustahil): callback `onSendFailed` dari Composer ke App; App menyimpan draft+error dan meneruskannya sebagai prop pemulihan ke instance baru; `handleSubmit` tidak lagi menulis ke instance yang mungkin sudah mati. Alasan terpaksa fallback dicatat sebagai amendemen di ADR-010.
- [ ] Verifikasi: dari "Chat baru" kirim pesan pertama dengan `sendPrompt` dipaksa gagal (mis. server dimatikan sesaat setelah sesi dibuat / endpoint dibuat 500 di build uji) → draft teks, lampiran, dan pesan error tampil di Composer yang baru; bubble optimistic terhapus; kirim ulang berhasil.
- [ ] Smoke visual hero chat baru dan footer sesi aktif di mode terang/gelap (`astryx doctor` sebelum selesai bila menyentuh markup).

### Task 2 — Isu 9: urutan `@mention` mengikuti teks (`Composer.tsx:660–674`)

- [ ] Ekstrak `collectMentions(text, paths)` dari `buildPromptFiles`: cari tiap path dari awal teks, kumpulkan `(path, idx)`, urutkan berdasarkan `idx`, bangun `files`/`meta` dalam urutan itu; path yang teksnya sudah tidak ada tetap dilewati.
- [ ] Uji unit: urutan pilih `@b` lalu sisip `@a` di depan → keduanya terkirim dengan `mention.start/end` benar; mention terhapus dari teks → dilewati; path sama dua kali di teks → perilaku lama dipertahankan (satu mention) dan dicatat.

### Task 3 — Isu 10: pencarian `@file` async + cache (`server.ts:221`)

- [ ] Traversal menjadi async (`fs/promises`), daftar skip diperluas: `.git`, `node_modules`, `.venv`, `venv`, `dist`, `target`, `build`, `.next`, `__pycache__` (pertahankan batas kedalaman 8 dan hasil 500).
- [ ] Cache per-`rootDir` ber-TTL pendek (2–5 detik) dari daftar tak terfilter; query difilter/diurutkan dari cache; permintaan bersamaan berbagi satu traversal (in-flight dedupe).
- [ ] Verifikasi: di workspace repo ini (dan bila bisa repo besar lain), ketikan cepat di picker tidak membuat SSE tersendat (amati latency `/api/files` dan streaming); file yang baru dibuat agent tetap muncul setelah TTL lewat.
- [ ] Evaluasi `git ls-files --exclude-standard` hanya bila langkah di atas terbukti belum cukup — catat hasil ukurnya di Catatan eksekusi.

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

_(Diisi selama eksekusi: hasil spike Layout Astryx dan jalur yang dipilih, angka ukur cache/`git ls-files` bila dievaluasi, dan skenario yang lolos/gagal per tugas.)_
