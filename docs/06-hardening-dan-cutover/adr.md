# ADR-006 — Cutover total setelah parity checklist, UI vanilla dihapus

- Status: Diadopsi — 2026-12-11
- Milestone: 6 — Hardening dan cutover

## Konteks

- Selama milestone 1–5, `app/public/index.html` (UI vanilla) dipertahankan sebagai fallback dan referensi perilaku. Tanpa keputusan eksplisit, proyek akan menanggung dua UI selamanya.
- Astryx masih Beta (0.7.x). Cutover yang ceroboh mengunci proyek ke API yang bisa berubah; sebaliknya, menunda tanpa batas membuat biaya perawatan ganda.

## Keputusan

1. Cutover dilakukan **hanya setelah parity checklist** (seluruh fitur yang terdokumentasi di `app/README.md` versi lama) tercentang dan diuji pada build produksi.
2. Saat cutover: `app/public/index.html` dihapus dari working tree (riwayat Git adalah satu-satunya arsip versi lama), static serving `server.ts` hanya menunjuk hasil build `app/web/dist/`, dan `app/README.md` ditulis ulang untuk stack baru (Vite + React 19 + Astryx, perintah dev/build, struktur folder baru).
3. Versi Astryx tetap di-pin exact setelah cutover. Upgrade Astryx diperlakukan sebagai pekerjaan sadar: baca changelog, uji parity seperlunya, commit terpisah. CLI `astryx upgrade --from <versi> --apply` boleh dipakai untuk codemod, tetapi hasilnya tetap di-review.
4. Mode gelap mengikuti sistem (`mode="system"` bawaan) — diverifikasi tampil benar di kedua mode, tidak ada token custom tambahan.
5. Sebelum penghapusan UI lama, dibuat satu titik rollback yang jelas: commit/penanda versi terakhir yang berisi UI vanilla. Rollback sesudahnya berarti kembali ke penanda itu, bukan menghidupkan dua UI bersamaan.

## Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Cutover langsung di milestone 1 | Menghilangkan jaring pengaman sebelum perilaku kompleks (streaming, revert) terbukti setara. |
| Mempertahankan dua UI tanpa rencana akhir | Biaya perawatan ganda permanen; bug selalu punya dua tempat untuk bersembunyi. |
| Upgrade Astryx otomatis mengikuti `latest` | Status Beta berarti breaking change mungkin terjadi; pin exact adalah perlindungan termurah. |

## Konsekuensi

- (+) Satu frontend untuk dirawat; dokumentasi (README) selaras dengan kenyataan kode.
- (+) Keputusan upgrade Astryx menjadi eksplisit dan bisa di-audit per versi.
- (−) Penghapusan UI lama bersifat tidak bisa dibatalkan dari working tree — karena itu parity checklist dan penanda rollback di milestone ini adalah gerbang wajib, bukan formalitas.
- (−) Pin exact berarti perbaikan upstream tidak mengalir otomatis; perlu kalender upgrade berkala yang disepakati pemilik proyek.

## Lanjutan

Setelah milestone ini selesai, migrasi frontend selesai. Dokumentasikan upgrade Astryx berikutnya sebagai ADR baru di folder milestone berikutnya.
