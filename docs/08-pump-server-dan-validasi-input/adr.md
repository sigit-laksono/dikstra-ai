# ADR-008 — Event pump restart dengan backoff, input server divalidasi fail-fast

- Status: Diusulkan — 2026-12-12
- Milestone: 8 — Pump server dan validasi input
- Task: [task.md](task.md)
- Prasyarat urutan: milestone 7 (keamanan) selesai — guard CSRF/validasi path sudah masuk `server.ts` dan tidak boleh dilemahkan oleh milestone ini.
- Asal: pecahan dari ADR-008 lama "Stabilitas stream dan riwayat" (isu audit 4–15) yang dipecah menjadi milestone 8–12 sebelum commit baseline, karena cakupan aslinya 17 tugas lintas tiga subsystem. Keputusan di dokumen ini adalah keputusan 4 dan sebagian keputusan 5–6 dari ADR lama, tanpa perubahan substansi.

## Konteks

Dua masalah di `server.ts` yang tidak bergantung pada perubahan klien:

1. **Event pump mati permanen saat error** (`server.ts:405–414`) — `events.subscribe` yang error hanya di-log; loop berhenti sementara koneksi SSE ke browser tetap terbuka, jadi UI tidak pernah tahu harus reconnect dan event berhenti mengalir sampai proses di-restart manual.
2. **Input tidak tervalidasi menghasilkan 500 / perilaku diam-diam salah** — `/api/permission` menerima `decision` apa pun, `/api/abort` tanpa `sessionID` diteruskan ke SDK hingga gagal 500, dan model cadangan `bailu/bailu-2.8` di `pickModel` (`server.ts:261`) dipakai diam-diam bila `DIKSTRA_MODEL` kosong — konfigurasi salah terlihat seperti "model menjawab aneh", bukan kesalahan startup yang jelas.

## Keputusan

1. **Event pump server restart dengan backoff** (ADR lama keputusan 4). Loop `events.subscribe` dibungkus retry: jeda mulai 1 detik, mengganda sampai maks 30 detik, reset setelah koneksi berhasil memberi minimal satu event. Setiap kegagalan di-log dengan hitungan percobaan. Server tetap menyajikan HTTP/SSE lama selama pump mati; celah event yang terlewat ditutup oleh reload/reconnect klien (milestone 9) begitu pump hidup lagi.
2. **Validasi server fail-fast** (ADR lama keputusan 5, butir terakhir). `decision` ∈ `once|always|reject` di `/api/permission`, `sessionID` wajib di `/api/abort` — keduanya 422 sebelum memanggil SDK, bukan 500. Model cadangan `bailu/bailu-2.8` digantikan fail-fast saat startup dengan pesan yang menyebut cara memperbaikinya.
3. **Verifikasi server cukup matriks HTTP scripted (curl)** (ADR lama keputusan 6). `server.ts` monolit dengan efek samping top-level (`OpenCode.create()` saat import) sehingga unit test langsung tidak mungkin tanpa ekstraksi besar yang tidak sebanding untuk dua patch ini.

## Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Biarkan pump mati, andalkan restart proses manual | Server tetap "hidup" secara HTTP/SSE sehingga kegagalan tidak terlihat; pengguna tidak punya cara memulihkan dari UI. |
| Mengandalkan error SDK untuk input tidak valid | Menghasilkan 500 untuk kesalahan klien yang seharusnya 422, dan menyembunyikan bug klien di balik error server. |
| Pertahankan model cadangan diam-diam | Konfigurasi tanpa model adalah kesalahan operator; gagal saat startup dengan pesan jelas lebih murah daripada jawaban model yang salah secara diam-diam. |

## Konsekuensi

- (+) Pump event yang mati sendiri pulih tanpa restart server manual; jeda backoff mencegah loop error membanjiri log.
- (+) Isu 15 tidak lagi menghasilkan 500 untuk input kosong; tidak ada lagi model diam-diam yang salah.
- (−) Selama pump mati dan dalam backoff, event yang terlewat baru menyusul setelah pump hidup + klien reload/reconnect — pekerjaan penutup celah ini ada di milestone 9.
- (−) Startup kini bisa gagal bila memang tidak ada model terkonfigurasi; ini disengaja, dan cara memperbaikinya wajib tertulis di pesan error dan `app/README.md`.

## Keputusan terbuka

- Tidak ada keputusan terbuka khusus. Hasil sapuan cepat handler lain untuk celah validasi setara (task 2) dicatat di Catatan eksekusi saat implementasi.
