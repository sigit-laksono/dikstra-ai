# ADR-009 — Snapshot riwayat selalu diterapkan, busy dipulihkan dari server

- Status: Diusulkan — 2026-12-12
- Milestone: 9 — Stream client dan riwayat
- Task: [task.md](task.md)
- Prasyarat urutan: milestone 8 (pump server + validasi input) selesai lebih dulu, agar verifikasi reconnect di sini berjalan melawan pump yang bisa pulih sendiri dan perubahan `server.ts` tidak bertabrakan.
- Asal: pecahan dari ADR-008 lama "Stabilitas stream dan riwayat" (isu audit 4–15) yang dipecah menjadi milestone 8–12 sebelum commit baseline. Keputusan di dokumen ini adalah keputusan 1, 2, dan sebagian keputusan 6 dari ADR lama, tanpa perubahan substansi.

## Konteks

Pola akarnya terkonsentrasi di `useThread` (`Thread.tsx`):

1. **`reloadHistory` (baris 557) mencoba ulang maksimal 4 kali dan membuang snapshot** bila `dirtyRef` masih ter-set. Selama streaming hampir setiap event blok menandai kotor (baris 1054/1055), jadi percobaan habis dan riwayat tidak pernah diterapkan — kena saat membuka sesi yang sedang jalan, reconnect SSE di tengah run, dan `inbox.delivered` (chip antrean hilang, bubble tidak muncul).
2. **Status busy dipaksa `false` setiap ganti sesi** (baris 1109), sehingga membuka kembali sesi yang sedang berjalan tampil sebagai idle: tombol Stop hilang, picker tidak terkunci, pesan baru tidak masuk antrean.
3. **Filter event sesi lain bocor saat belum ada sesi aktif** (baris 975) — event dari sesi/tab lain bisa menandai layar "Chat baru" sebagai busy dan mengirim pesan pertama sebagai `delivery: queue` palsu.

Temuan pendukung: `busySessionId` di sidebar bukan indikator sesi berjalan — ia hanya spinner operasi arsip/hapus (`App.tsx:733`); tidak ada indikator run per sesi sama sekali. Tidak ada test infra: `app/web/package.json` hanya punya `dev/build/lint/preview`.

## Keputusan

1. **Riwayat: snapshot terakhir selalu diterapkan, reload di-coalesce** (ADR lama keputusan 1). `reloadHistory` diubah dari "coba sampai bersih atau buang" menjadi: catat hasil fetch terakhir; bila batas percobaan habis dalam keadaan kotor, terapkan snapshot terakhir itu juga lalu putar ulang event yang ditahan (guard dedupe per key yang sudah ada mencegah dobel). Satu reload berjalan pada satu waktu (single-flight + "trailing" bila ada permintaan baru selama satu berjalan). Skenario ideal tetap sama: saat tidak busy, fetch bersih pertama langsung diterapkan.
2. **Busy adalah state server, dipulihkan saat membuka sesi** (ADR lama keputusan 2). Endpoint baru `GET /api/session/active?sessionID=...` membungkus pemeriksaan sesi aktif dari SDK (bentuk persisnya diverifikasi terhadap SDK terpasang saat implementasi). Klien memanggilnya setiap ganti sesi, selesai `reloadHistory`, dan SSE reconnect — hasilnya menimpa `setBusy` lokal dengan guard urutan `loadSeqRef`. Event stream tetap sumber kebenaran selama sesi ditampilkan. Filter event diperketat: event ber-`sessionID` yang bukan sesi aktif dibuang untuk jalur blok/busy/inbox/revert (kecuali tipe daftar sesi yang sudah ditangani), termasuk saat belum ada sesi aktif.
3. **Fondasi test dimulai dari sini** (ADR lama keputusan 6). Vitest untuk `app/web` (install pakai npm, selaras aturan dependency web di Windows ARM64). `entriesFromHistory` diekspor dari modulnya dan diuji langsung; skenario banjir event dan busy-restore diuji dengan mock fetch/EventSource. Ekstraksi helper `collectMentions` menyusul di milestone 10 saat tugasnya dikerjakan.

## Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Retry reloadHistory tanpa batas sampai bersih | Pada run panjang yang aktif, kondisi "bersih" bisa tidak pernah tercapai — persis bug saat ini, hanya diperpanjang. |
| Polling `session.active()` berkala | Membuang request dan tetap kalah cepat dari event; pemeriksaan hanya diperlukan di momen transisi (ganti sesi, reload selesai, reconnect), sisanya ditanggung stream. |
| Test harness penuh (E2E browser) untuk milestone ini | Biaya setup tertinggi untuk regresi yang sifatnya logika state; unit test helper + skenario ter-mock lebih dulu. |

## Konsekuensi

- (+) Membuka sesi yang sedang berjalan, reconnect SSE di tengah run, dan bubble antrean yang terkirim semuanya menampilkan riwayat yang benar — tiga skenario yang sekarang rusak.
- (+) Tombol Stop, penguncian picker, dan antrean pesan bekerja sejak sesi dibuka/reload, bukan hanya bila event kebetulan tiba setelahnya.
- (+) Kontrak `/api/*` lama tidak berubah; satu-satunya endpoint baru di rangkaian ini adalah `session/active` (dan `workspaces/remove` di milestone 12).
- (−) Snapshot yang diterapkan dalam keadaan "kotor" bisa sedetik lebih tua dari event yang diputar ulang — diterima karena guard dedupe per blok mencegah dobel, dan snapshot fetch berikutnya (mis. saat idle) menyelaraskan.

## Keputusan terbuka

1. **Bentuk persis `session.active()` di SDK terpasang** — diverifikasi pada langkah pertama task 2. Bila tidak tersedia di versi ini, fallback: turunkan dari status sesi terakhir via riwayat (pesan assistant tanpa penutup), didokumentasikan sebagai keterbatasan.
2. **Indikator busy per sesi di sidebar** — sekarang tidak ada; event sesi lain yang diteruskan ke App lewat `onSessionListEvent` membuatnya mungkin dengan murah. Masukkan bila kecil, jangan jadikan syarat selesai.
