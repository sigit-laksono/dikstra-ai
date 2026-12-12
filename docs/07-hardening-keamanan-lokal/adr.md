# ADR-007 — Server hanya loopback + guard CSRF, `permissions` ditentukan server

- Status: Diusulkan — 2026-12-12 (menunggu keputusan pemilik proyek pada bagian "Keputusan terbuka")
- Milestone: 7 — Hardening keamanan lokal
- Task: [task.md](task.md)

## Konteks

Audit keamanan menemukan tiga celah kritis di `app/server.ts`:

1. **Bind ke semua interface tanpa autentikasi.** `Bun.serve` (server.ts:432) tidak mengisi `hostname`, sehingga Bun memakai default `0.0.0.0`. Siapa pun di Wi-Fi/LAN yang sama bisa membaca `/api/events` (isi file + output tool yang ikut ter-stream), mendaftarkan folder apa pun sebagai workspace (`POST /api/workspaces`), dan menyuruh agent menjalankan prompt/shell. Tidak ada pemeriksaan kredensial di endpoint mana pun.
2. **CSRF dari situs web mana pun.** Semua handler POST memanggil `req.json()` tanpa memeriksa `Content-Type` atau `Origin`. Halaman jahat bisa mengirim POST `text/plain` ke `http://localhost:3000` — request "simple" semacam ini tidak memicu preflight CORS, jadi browser mengizinkannya. Rantai serangannya: buat session (`/api/session`) lalu kirim prompt (`/api/prompt`) berisi instruksi menjalankan perintah. Diperparah oleh dua hal di kode: `permissions` dari klien diteruskan begitu saja ke SDK (server.ts:505), sehingga penyerang bisa mengirim aturan "allow semua"; dan secara default shell tidak minta approval (`defaultPermissions` hanya terisi bila `DIKSTRA_ASK_SHELL=1`, server.ts:381).
3. **Validasi `@mention` bisa diakali lewat drive lain (Windows).** Di `cleanPromptFiles` (server.ts:183), `relative("C:\\ws", "D:\\secret.txt")` menghasilkan `"D:\\secret.txt"` yang tidak diawali `..`, sehingga lolos dari cek "di luar workspace". Path UNC (`\\server\share\...`) lolos dengan cara yang sama. Pola cek yang sama dipakai lagi di static serving `web/dist/` (server.ts:456) — bug laten yang sama.

Konteks tambahan yang penting untuk keputusan:

- Aplikasi ini alat single-user lokal. Tidak ada kebutuhan LAN/multi-user saat ini; satu-satunya klien resmi adalah frontend React yang disajikan oleh server yang sama (produksi) atau lewat proxy Vite di `:5173` (dev, `app/web/vite.config.ts`).
- Frontend TIDAK PERNAH mengirim `permissions` — `createSession` di `app/web/src/api.ts:182` hanya mengirim `model`/`agent`/`directory`. Jadi mencabut pass-through `permissions` tidak mengubah perilaku UI sama sekali.
- Frontend SELALU mengirim `Content-Type: application/json` untuk POST ber-body (`postJson`, api.ts:59), kecuali `POST /api/workspaces/pick` yang tanpa body sama sekali (api.ts:77). Guard CSRF harus mengakomodasi keduanya.
- `EventSource` untuk `/api/events` tidak bisa membawa header kustom, jadi skema token berheader akan menyulitkan jalur SSE.

## Keputusan

1. **Bind loopback secara default.** `Bun.serve` diberi `hostname` dari env `DIKSTRA_HOST` dengan default `127.0.0.1`. Baris log startup menampilkan host:port aktual; bila host bukan loopback, server mencetak peringatan eksplisit bahwa API terbuka tanpa autentikasi. (Apakah env escape-hatch ini dipertahankan atau loopback di-hardcode — lihat keputusan terbuka.)
2. **Satu guard untuk semua `/api/*`, diterapkan di awal handler `fetch` server.ts:**
   - Untuk metode non-GET (praktiknya POST): bila header `Origin` ada dan bukan origin yang diizinkan → `403`. Origin yang diizinkan = origin yang host-nya sama dengan `Host` request (same-origin situasi produksi) + origin dev Vite (`http://localhost:5173`, `http://127.0.0.1:5173`).
   - `Host` request harus salah satu dari `localhost:<port>`, `127.0.0.1:<port>`, `[::1]:<port>` → selain itu `403` (lapisan anti DNS-rebinding).
   - POST yang ber-body wajib `Content-Type: application/json` (sufiks charset boleh) → selain itu `415`. Ini yang membunuh trik CSRF `text/plain`: mengirim sebagai `application/json` dari lintas origin memicu preflight CORS yang akan gagal karena server tidak membalas header CORS apa pun.
   - Semua pemanggilan `req.json()` (14 titik di server.ts) diganti satu helper `readJson(req)` yang menerapkan aturan di atas; endpoint tanpa body (`/api/workspaces/pick`) memakai jalur terpisah yang tetap kena cek Origin/Host.
   - `/api/events` (GET/SSE) juga kena cek Origin/Host bila `Origin` ada — browser attacker tidak bisa membaca stream lintas origin tanpa header CORS, tetapi cek ini menutup kebocoran timing dan konsisten dengan endpoint lain.
3. **`permissions` dari klien diabaikan total.** HTTP handler `/api/session` tidak lagi membaca `body.permissions`; session selalu dibuat dengan `defaultPermissions` milik server (`DIKSTRA_ASK_SHELL`). Ini mengikuti preseden yang sudah ada di file yang sama: `cleanModel`/`cleanAgent`/`cleanDelivery` semua menyaring input klien ke allowlist server.
4. **Satu helper path untuk semua cek "di dalam folder".** Fungsi bersama dipakai oleh `cleanPromptFiles` dan static serving `dist/`:

   ```ts
   function isInsideDir(rootDir: string, target: string): boolean {
     const inside = relative(rootDir, target)
     return !!inside && !isAbsolute(inside) && inside !== ".." && !inside.startsWith(".." + sep)
   }
   ```

   `isAbsolute(inside)` menolak kasus beda-drive dan UNC, karena `relative()` mengembalikan path absolut pada kasus-kasus itu. Selain itu, `cleanPromptFiles` menolak lebih awal bila `rel` dari klien sendiri absolut (pesan error sama, pertahanan berlapis).
5. **Tidak ada perubahan frontend.** `app/web/src/api.ts` dan seluruh UI tetap tidak berubah; milestone ini murni `app/server.ts` + dokumentasi. Bila ternyata proxy Vite meneruskan `Origin`/`Host` dengan cara tak terduga, allowlist dev-origin disesuaikan berdasarkan hasil uji — bukan kontrak API yang diubah.

## Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Token autentikasi per-run (header/`?token=`) sekarang | Aplikasi single-user lokal; `EventSource` tidak membawa header kustom sehingga token harus menyeleweng lewat query string/log. Manfaat marginal selama bind masih loopback + guard CSRF aktif. Dicatat sebagai milestone terpisah bila kebutuhan LAN muncul. |
| CORS allowlist saja tanpa cek `Content-Type` | Tidak cukup: request `text/plain` lintas origin tidak kena preflight, dan tidak adanya header CORS hanya mencegah *pembacaan* respons — efek sampingnya (session terbentuk, prompt terkirim) tetap terjadi. |
| Cek `../` manual pada string input | Rapuh terhadap variasi separator, drive-letter, dan UNC. `relative()` + `isAbsolute()` adalah cek kanonik dari `node:path`. |
| Membiarkan `permissions` klien tapi divalidasi ke allowlist | Tetap memberi klien kemampuan melonggarkan kebijakan yang seharusnya milik server/operator. Frontend tidak pernah membutuhkannya; permukaan terkecil menang. |
| Perbaikan path hanya di `cleanPromptFiles` | Static serving `dist/` (server.ts:456) punya bug laten identik; satu helper untuk dua titik lebih murah daripada menunggu insiden kedua. |

## Konsekuensi

- (+) Server tidak lagi terlihat dari LAN secara default; serangan Wi-Fi yang sama hilang untuk tiga endpoint sekaligus (events, workspaces, prompt).
- (+) Situs jahat tidak lagi bisa membuat session/prompt lewat browser korban: `text/plain` ditolak `415`, dan `application/json` lintas origin mati di preflight `403`.
- (+) `@mention` beda-drive/UNC dan traversal statik `dist/` tertutup dengan satu helper yang bisa diuji terpisah.
- (+) Kontrak API untuk klien sah tidak berubah: UI produksi dan dev tetap jalan tanpa perubahan kode frontend.
- (−) Proses lokal lain di mesin yang sama (bukan browser) tetap bisa memanggil API — loopback bukan autentikasi. Guard hanya menutup jalur browser (CSRF) dan LAN. Risiko residu ini diterima sadar pada milestone ini; mitigasinya adalah keputusan terbuka soal default approval shell (di bawah).
- (−) `curl`/skrip manual untuk debugging kini wajib header `Origin` yang sah + `Content-Type: application/json` pada POST; dokumentasikan contohnya di README agar tidak membingungkan.
- (−) Bila suatu hari LAN binding dibutuhkan, pekerjaan token auth adalah milestone baru — env `DIKSTRA_HOST` bukan berarti "didukung", hanya escape hatch.

## Keputusan terbuka (perlu dipilih pemilik proyek sebelum eksekusi)

1. **Default approval shell.** Saat ini shell bebas jalan kecuali `DIKSTRA_ASK_SHELL=1`. Rekomendasi: balik defaultnya — shell selalu minta approval, `DIKSTRA_ASK_SHELL=0` untuk mematikan (mode "gas pol" sadar). Biaya: satu klik approval per perintah shell saat demo alur governance; kartu approval sudah ada dan teruji. Bila ditolak, plan tetap jalan tanpa perubahan ini, tetapi risiko residu proses lokal (konsekuensi di atas) harus diterima eksplisit.
2. **Escape hatch `DIKSTRA_HOST`.** Rekomendasi: sediakan dengan default `127.0.0.1` + peringatan keras di log bila bukan loopback. Alternatif: hardcode loopback tanpa env.
3. **Symlink/junction di dalam workspace.** `resolve()` + `relative()` bersifat leksikal; symlink di dalam workspace yang menunjuk keluar tetap lolos dan `pathToFileURL` mengikuti targetnya. Penutupan penuh butuh `realpathSync` di kedua sisi (root harus di-realpath juga). Rekomendasi: luar scope milestone ini (catat sebagai follow-up), kecuali pemilik proyek memintanya — biayanya kecil tapi menyentuh kasus path yang belum ada (workspace di path hasil symlink, mis. `%TEMP%`).
