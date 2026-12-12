# Milestone 8 — Pump server dan validasi input

- ADR: [adr.md](adr.md)
- Milestone sebelumnya: [07 — Hardening keamanan lokal](../07-hardening-keamanan-lokal/task.md) (selesai lebih dulu)
- Milestone berikutnya: [09 — Stream client dan riwayat](../09-stream-client-dan-riwayat/task.md)
- Tujuan: dua perbaikan murni server dari audit — event pump yang mati permanen kini pulih sendiri dengan backoff (isu 8), dan input tidak valid ditolak 422 / gagal startup dengan jelas, bukan 500 atau model diam-diam yang salah (isu 15) — tanpa mengubah kontrak `/api/*` yang sudah ada dan tanpa melemahkan guard milestone 7.

## Prasyarat

- Milestone 7 selesai (guard CSRF + validasi path sudah masuk `server.ts`; semua perubahan di sini tetap tunduk padanya).
- **Commit baseline dokumen.** Folder milestone 8 lama (`08-stabilitas-stream-dan-riwayat`) dipecah menjadi milestone 8–12 dalam commit dokumen ini; file kode WIP yang dulu disebut Langkah 0 sudah ter-commit pada checkpoint sebelumnya (`2250a38`, `8665412`), jadi baseline milestone ini adalah commit dokumen tersebut. Jangan ubah isi kode dalam commit baseline selain dokumen.

## Pola eksekusi

Dua tugas, tiap tugas satu commit terpisah yang bisa diuji sendiri dengan matriks curl (port uji `3100`/`3101`, jangan sentuh proses di port 3000). Pump lebih dulu karena independen dan cepat; validasi menyusul di file yang sama.

### Task 1 — Isu 8: event pump server restart dengan backoff (`server.ts:405–414`)

- [x] Bungkus loop subscribe dalam retry: delay 1s → 2s → 4s … maks 30s, reset setelah subscribe berhasil memberi minimal satu event; log tiap percobaan.
- [x] Verifikasi: matikan sementara sumber event (atau suntikkan kegagalan pada subscribe via perubahan lokal sementara) — server tetap menyajikan HTTP/SSE, pump hidup lagi tanpa restart proses, dan event yang datang setelahnya sampai ke klien lama yang masih tersambung.

### Task 2 — Isu 15: validasi input server (`server.ts:906–932`, `:261`)

- [ ] `/api/permission`: wajib `sessionID` + `requestID` string dan `decision` ∈ `once|always|reject`, selain itu 422 sebelum memanggil SDK.
- [ ] `/api/abort`: wajib `sessionID`, selain itu 422 (bukan 500 dari SDK).
- [ ] Sapuan cepat handler lain untuk celah setara (yang sudah 422 dibiarkan). Catat hasil sapuan di Catatan eksekusi.
- [ ] Model cadangan `bailu/bailu-2.8` (`pickModel`) diganti fail-fast: bila `DIKSTRA_MODEL` kosong dan config tidak menyediakan model, startup berhenti dengan pesan yang menyebut cara memperbaiki (bukan model diam-diam yang salah).
- [ ] Verifikasi curl: ketiga kasus → 422/pesan startup jelas; alur approval normal (`DIKSTRA_ASK_SHELL=1`) tetap bisa once/always/reject.

## Definition of Done

- [ ] Pump yang mati hidup lagi sendiri tanpa restart proses (skenario Tinggi isu 8 lolos), server tetap menyajikan HTTP/SSE selama pump dalam backoff.
- [ ] Isu 15 terverifikasi per task di atas: tidak ada 500 untuk input kosong, tidak ada model diam-diam yang salah; `app/README.md` diperbarui untuk perilaku startup tanpa model dan contoh curl validasi bila berubah.
- [ ] Guard milestone 7 tidak melemah: matriks curl milestone 7 tetap lolos.
- [ ] `bun run build` di `app/web` tidak terpengaruh (tidak ada perubahan frontend di milestone ini); mode dev tetap jalan.

## Catatan / risiko

- Sapuan handler lain (task 2) harus konservatif: handler yang sudah 422 dibiarkan, hanya celah setara yang ditambah validasi. Perilaku untuk klien sah tidak boleh berubah.
- Fail-fast model bisa membuat startup yang sebelumnya "jalan dengan model salah" kini gagal — itu disengaja; pastikan pesan error menyebut variabel/config yang harus diisi.

## Catatan eksekusi

**2026-12-12 — Task 1 (isu 8) selesai.** Loop `events.subscribe` dibungkus retry: attempt di-log dengan delay 1s→2s→…→maks 30s, reset ke 0 setelah satu event pertama dari sebuah subscription; stream yang berakhir tanpa event diperlakukan sebagai kegagalan attempt berikutnya. Verifikasi di `PORT=3101` dengan kegagalan subscribe yang disuntikkan sementara (2× throw di awal, sudah dicabut sebelum commit): log menunjukkan `attempt 1, retry in 1000ms` lalu `attempt 2, retry in 2000ms`, `GET /api/workspaces` tetap 200 selama pump down, pump pulih tanpa restart proses, dan event `session.created` dari pembuatan sesi uji sampai ke klien SSE yang sudah tersambung sejak sebelum pemulihan. Sesi uji yang terbuat selama verifikasi dihapus lagi setelahnya.
