# ADR-010 — Composer satu instance persisten, mention urutan teks, pencarian file async+cache

- Status: Diusulkan — 2026-12-12
- Milestone: 10 — Composer dan file mention
- Task: [task.md](task.md)
- Prasyarat urutan: milestone 9 selesai — fondasi Vitest dari sana dipakai untuk menguji `collectMentions`, dan layout `App.tsx` tidak sedang diubah pekerjaan stream.
- Asal: pecahan dari ADR-008 lama "Stabilitas stream dan riwayat" (isu audit 4–15) yang dipecah menjadi milestone 8–12 sebelum commit baseline. Keputusan di dokumen ini adalah keputusan 3 dan dua butir keputusan 5 dari ADR lama, ditambah tugas C-2 lama (feedback gagal), tanpa perubahan substansi.

## Konteks

Seluruh permukaan input prompt ada di sini, dengan tiga masalah berbeda:

1. **Layout `App.tsx` membuat ulang Composer.** `ChatComposer` dirender dari variabel `composerElement` yang sama di dua cabang layout berbeda (footer sesi aktif baris 1157, hero chat baru baris 1186). Variabel yang sama tidak menolong: cabang berbeda = pohon React berbeda, komponen dibuat ulang saat berpindah. Akibatnya state lokal Composer (draft, error, lampiran) yang diisi closure `handleSubmit` hilang setelah sesi pertama dibuat — pesan pertama yang gagal terkirim menghilangkan teks user.
2. **`@mention` dikumpulkan dalam urutan dipilih, bukan urutan teks** (`Composer.tsx:660–674` di `buildPromptFiles`). `mention.start/end` bisa tidak sesuai posisi teks bila user menyisipkan mention di tengah di kemudian hari.
3. **Pencarian `@file` sinkron di server** (`server.ts:221`) — traversal blocking pada setiap ketikan picker, dengan daftar skip minimal; repo besar bisa membuat SSE tersendat dan picker terasa berat.

Temuan pendukung: ganti agent/model sudah menampilkan teks error (`Composer.tsx:313`), tetapi pilihan picker + `localStorage` sudah terlanjur diubah sebelum request selesai dan tidak pernah di-revert; Stop gagal ditelan `.catch(() => {})` (`Composer.tsx:764`).

## Keputusan

1. **Composer satu instance persisten** (ADR lama keputusan 3). Layout direstrukturisasi agar `ChatComposer` hanya ter-mount sekali di posisi pohon yang stabil di kedua mode (chat baru dan sesi aktif), dengan perbedaan visual hero/footer dicapai lewat konten layout di sekitarnya — bukan lewat cabang yang memindahkan komponen. Spike pertama: periksa kemampuan `Layout` Astryx (footer yang selalu ada + konten `vAlign="center"`). Bila ternyata tidak mungkin tanpa merusak tampilan, fallback: kegagalan kirim pertama dilaporkan lewat callback ke App (`onSendFailed`) yang menyimpan draft/error untuk dihidupkan kembali oleh instance baru — bukan kontrak diam-diam saat ini.
2. **`@mention` mengikuti urutan teks** (ADR lama keputusan 5, butir pertama). Kandidat per path dicari dari awal teks, dikumpulkan sebagai `(path, idx)`, diurutkan berdasarkan indeks, lalu span diklaim — bukan urutan dipilih. `collectMentions(text, paths)` diekstrak sebagai fungsi murni dan diuji langsung (fondasi test dari milestone 9).
3. **Pencarian file: async + cache + skip-list** (ADR lama keputusan 5, butir kedua). Traversal menjadi async (`fs/promises`), daftar tak terfilter di-cache per-root dengan TTL pendek (2–5 detik) dan filter di memori, permintaan bersamaan berbagi satu traversal (in-flight dedupe), daftar skip diperluas (`.venv`, `dist`, `target`, `build`, `__pycache__`, dll.), batas kedalaman 8 dan hasil 500 dipertahankan. `git ls-files --exclude-standard` hanya dievaluasi bila langkah ini terbukti belum cukup — bukan langkah pertama.
4. **Kegagalan tidak senyap dan tidak menyesatkan** (tugas C-2 lama). Stop yang gagal menampilkan error; ganti agent/model yang gagal me-revert pilihan picker + `localStorage` ke nilai sebelum percobaan.

## Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Mengangkat seluruh state Composer (draft/lampiran/error) ke App | Refactor besar untuk satu bug remount; satu-instance menyelesaikan akar masalah tanpa mengubah kontrak props yang sudah stabil. |
| Pencarian file `git ls-files` sekarang | Optimasi untuk skala yang belum terbukti (repo raksasa). Langkah murah (async + cache + skip list) dulu, ukur, baru eskalasi bila perlu. |

## Konsekuensi

- (+) Pesan pertama yang gagal terkirim tidak lagi menghilangkan teks user; draft dan errornya terlihat dan bisa dikirim ulang.
- (+) Mention terkirim sesuai teks yang dilihat user; pencarian file tidak lagi memblokir server saat mengetik cepat.
- (−) Restrukturisasi layout menyentuh tampilan hero chat baru; risiko visualnya nyata — karena itu spike Layout adalah tugas pertama milestone ini dan smoke test visual wajib sebelum selesai.
- (−) Cache file menukar kebenaran sesaat dengan kecepatan: file baru dari agent bisa terlambat muncul sampai TTL lewat. TTL pendek membuat ini dapat diterima; jangan perpanjang TTL tanpa pengukuran.

## Keputusan terbuka

- Tidak ada keputusan terbuka baru. Hasil spike Layout Astryx (task 1) menentukan jalur utama vs fallback; bila fallback terpaksa dipakai, alasannya dicatat sebagai amendemen di ADR ini, bukan diam-diam berubah desain.
