# Milestone 7 — Hardening keamanan lokal

- ADR: [adr.md](adr.md)
- Lanjutan: [08 — Pump server dan validasi input](../08-pump-server-dan-validasi-input/task.md), milestone pertama dari pecahan milestone 8 lama "Stabilitas stream dan riwayat" menjadi 8–12 (isu 4–15 audit; dikerjakan setelah milestone ini).
- Tujuan: menutup tiga celah kritis hasil audit — server terekspos LAN tanpa autentikasi, CSRF dari situs mana pun (termasuk eskalasi `permissions` dari klien), dan bypass validasi `@mention` lintas-drive/UNC — tanpa mengubah kontrak API untuk frontend yang sah.

## Prasyarat

- Milestone 1–6 selesai (terpenuhi per 2026-12-12) dan aplikasi jalan di build produksi.
- Keputusan terbuka di ADR-007 sudah dipilih (default approval shell, escape hatch host, scope symlink).
- Catatan eksekusi milestone 6: proses pengguna di port 3000 jangan disentuh — semua uji milestone ini memakai port alternatif (`PORT=3100` dst.).

## Pola eksekusi

Tiga isu dikerjakan berurutan sebagai commit terpisah yang masing-masing bisa diverifikasi sendiri: (3) path `@mention` dulu karena paling kecil dan terisolasi, lalu (1) bind loopback satu baris, terakhir (2) guard CSRF yang menyentuh semua handler POST. Sebelum perubahan apa pun, reproduksi tiap celah pada kode lama dicatat (langkah 0), supaya perbaikan punya bukti sebelum/sesudah — bukan asumsi.

## Tugas

### 0. Reproduksi (bukti sebelum)

- [x] Jalankan server lama di `PORT=3100`; dari terminal lain buktikan: (a) `curl http://<IP-LAN>:3100/api/workspaces` membalas daftar workspace (server terbuka ke LAN); (b) `curl -H "Content-Type: text/plain" -d '{"text":"x"}' http://localhost:3100/api/session` lolos (tidak ada penolakan CSRF); (c) lampirkan file di drive lain/UNC via `POST /api/prompt` dengan `files:[{path:"D:\\..."}]` — atau, bila drive kedua tak tersedia, buktikan lewat unit cek `relative()`+`isAbsolute()` di REPL Node/Bun sesuai temuan audit.
- [x] Catat outputnya di bagian "Catatan eksekusi" bawah sebelum mulai mengubah kode.

### 1. Isu 3 — validasi path `@mention` (server.ts `cleanPromptFiles` + static `dist/`)

- [x] Import `isAbsolute` dari `node:path`.
- [x] Tambah helper bersama `isInsideDir(rootDir, target)` (definisi di ADR-007 poin 4) di dekat `cleanPromptFiles`.
- [x] `cleanPromptFiles`: tolak bila `rel` absolut; ganti cek lama dengan `isInsideDir(rootDir, abs)`; pesan error tetap "file di luar workspace tidak boleh dilampirkan".
- [x] Static serving (server.ts:452–461): ganti cek `relative(distDir, filePath)` dengan `isInsideDir(distDir, filePath)` yang sama.
- [x] Verifikasi matriks path: `src/file.ts` (lolos), `sub/../file.ts` (lolos — tetap di dalam), `../secret.txt` (422), `D:\secret.txt` (422), `\\server\share\secret.txt` (422), absolut di dalam workspace (422 oleh cek awal), file = rootDir sendiri (422).
- [ ] (Bila diputuskan masuk scope) `realpathSync` kedua sisi untuk menutup symlink/junction keluar workspace; uji dengan junction yang dibuat manual di workspace.

### 2. Isu 1 — bind loopback (server.ts `Bun.serve`)

- [x] Tambahkan `hostname: process.env.DIKSTRA_HOST ?? "127.0.0.1"` pada `Bun.serve` (server.ts:432); perbarui baris log startup agar menampilkan host:port aktual, dan cetak peringatan bila host bukan loopback.
- [x] Verifikasi: `Get-NetTCPConnection -LocalPort 3100` menunjukkan `127.0.0.1` (bukan `0.0.0.0`); `curl http://<IP-LAN>:3100/api/workspaces` gagal terhubung; `http://localhost:3100` tetap menyajikan UI + API; mode dev Vite (`:5173` + proxy) tetap jalan.
- [x] Dokumentasikan `DIKSTRA_HOST` di tabel opsi `app/README.md` (beserta peringatan "tanpa autentikasi — jangan dibuka ke LAN").

### 3. Isu 2a — guard CSRF untuk semua `/api/*`

- [x] Tambah helper di `server.ts` (sebelum `Bun.serve`): daftar origin dev yang diizinkan (`localhost:5173`, `127.0.0.1:5173`) + origin same-host diturunkan dari header `Host` request; helper `originAllowed(req)` dan `hostAllowed(req)` (host harus `localhost`/`127.0.0.1`/`[::1]` dengan port yang berjalan).
- [x] Di awal handler `fetch`: untuk semua path `/api/*`, tolak `403` bila `Host` tidak sah; bila `Origin` ada dan tidak diizinkan → `403` (termasuk GET `/api/events`).
- [x] Tambah `readJson<T>(req)`: untuk POST ber-body wajibkan `Content-Type` diawali `application/json` (selain itu lempar error yang dipetakan handler ke `415`); parse JSON; body kosong → `{}`. Ganti seluruh `req.json()` / `req.json().catch(() => ({}))` (14 titik: session, archive, delete, agent, model, workspaces, prompt, inbox/cancel, inbox/delivery, revert/stage|clear|commit, permission, abort) dengan helper ini, dan sesuaikan pemetaan error agar JSON rusak tetap `422`/`500` seperti perilaku sekarang — bukan `415`.
- [ ] `POST /api/workspaces/pick` (tanpa body): tetap kena cek Origin/Host, tidak kena cek Content-Type; verifikasi tombol "tambah workspace via dialog" di UI tetap berfungsi.
- [x] Jangan tambahkan header CORS apa pun — absennya `Access-Control-Allow-Origin` adalah bagian dari pertahanan (preflight lintas origin gagal).
- [x] Verifikasi matriks CSRF (curl, port uji):
  - `Origin: https://evil.example` + `Content-Type: text/plain` ke `/api/session` → `403`, tidak ada session terbentuk.
  - Origin sah + `text/plain` → `415`.
  - `Host: evil.example` → `403` (anti DNS-rebinding).
  - Request sah dari UI produksi (same-origin, `application/json`) → `200` seperti biasa; dari Vite dev (`:5173`) → `200`.
  - `GET /api/events` dari origin jahat → `403`; dari UI sendiri → stream normal.
- [x] Uji empiris apa yang diteruskan proxy Vite (`changeOrigin: true`) untuk `Origin`/`Host`; bila perlu, sesuaikan allowlist dev — jangan longgarkan aturan produksi.

### 4. Isu 2b — `permissions` milik server saja

- [x] Hapus pembacaan `body.permissions` di handler `/api/session` (server.ts:486–506); session selalu dibuat dengan `permissions: defaultPermissions`. Hapus field dari tipe body lokal.
- [x] Pastikan tidak ada pemakai lain: grep `permissions` di `app/web/src` harus tetap hanya soal kartu approval (`/api/permissions` GET), bukan pembuatan session.
- [ ] Verifikasi: buat session dengan payload `permissions:[{action:"shell",resource:"*",effect:"allow"}]` dalam mode `DIKSTRA_ASK_SHELL=1` — prompt shell tetap memicu kartu approval (bukan lolos bebas).

### 5. Isu 2c — default approval shell (hanya bila dipilih di keputusan terbuka ADR-007)

- [ ] Balik default `ASK_SHELL` (server.ts:381): approval aktif kecuali `DIKSTRA_ASK_SHELL=0`; perbarui tabel opsi + keterangan "gas pol" di `app/README.md`.
- [ ] Verifikasi: tanpa env apa pun, prompt shell memunculkan kartu approval; dengan `=0`, perilaku lama kembali.

### 6. Dokumentasi

- [ ] `app/README.md`: baris `DIKSTRA_HOST` (+ peringatan LAN), baris `DIKSTRA_ASK_SHELL` sesuai keputusan, dan 2–3 contoh `curl` yang kini wajib (header `Origin` + `Content-Type: application/json`) untuk debugging manual.
- [x] `docs/README.md`: tambah baris milestone 7 ke tabel dan perbarui kalimat status.

## Definition of Done

- [ ] Ketiga reproduksi langkah 0 kini gagal: LAN-IP tidak terjangkau, POST `text/plain`/Origin jahat ditolak (403/415), `@mention` lintas-drive/UNC/parent ditolak 422.
- [ ] Alur sah penuh jalan di build produksi (`bun run build` + `bun run start`, port uji): chat streaming SSE, kartu approval (`DIKSTRA_ASK_SHELL=1` dan default baru bila diputuskan), `@mention` file sah, tambah workspace via path manual dan dialog, diff/revert.
- [ ] Mode dev tetap jalan: `bun run dev` (server) + Vite `:5173` dengan proxy — chat, SSE, dan dialog folder berfungsi.
- [ ] Tidak ada perubahan di `app/web/src/**` (bila terpaksa berubah, alasannya dicatat di Catatan eksekusi dan kontraknya dijustifikasi ulang).
- [ ] `app/README.md` menggambarkan perilaku keamanan baru secara akurat; risiko residu (proses lokal bukan-browser tetap dipercaya) tertulis eksplisit di ADR-007.

## Catatan / risiko

- Risiko terbesar milestone ini adalah regresi senyap pada alur sah: guard yang terlalu ketat bisa memutus POST dari proxy Vite atau SSE. Karena itu urutan uji dev/prod ada di Definition of Done, dan allowlist dev disesuaikan dari bukti empiris — bukan ditebak.
- Loopback + guard CSRF tidak sama dengan autentikasi. Proses lokal berbahaya tetap bisa memanggil API; bila model ancaman itu menjadi nyata, pekerjaan berikutnya adalah token per-run (milestone baru), bukan memperumit milestone ini.
- Jangan sentuh proses server pengguna di port 3000 selama pengujian; pakai `PORT=3100`/`3101` seperti pada milestone 6.

## Catatan eksekusi

**2026-12-12 — isu 1, 2a, 2b, 3 dikerjakan; 2c menunggu keputusan.**

Keputusan terbuka ADR-007 yang dipakai:

1. Default approval shell: **belum diubah** (tetap `DIKSTRA_ASK_SHELL=1` untuk mengaktifkan). Menunggu keputusan pemilik proyek; langkah 5 belum dikerjakan.
2. Escape hatch `DIKSTRA_HOST`: **disediakan**, default `127.0.0.1`, plus peringatan di log bila bukan loopback. Alamat spesifik di `DIKSTRA_HOST` ikut masuk allowlist `Host`; wildcard (`0.0.0.0`/`::`) tidak menambah allowlist, jadi tetap hanya bisa diakses lewat nama loopback.
3. Symlink/junction: **luar scope** (follow-up). Cek tetap leksikal, dicatat di `app/README.md`.

Reproduksi pada kode lama (`PORT=3100`, `b78efcf`+checkpoint `2250a38`):

- Server listen di `::` (semua interface). `curl http://192.168.70.38:3100/api/workspaces` → `200` berisi daftar workspace.
- `curl -H "Origin: https://evil.example" -H "Content-Type: text/plain" -d '{}' /api/session` → `200`, session terbentuk (dihapus lagi setelah uji).
- `Host: evil.example` → `200`.
- `POST /api/prompt` dengan `files:[{path:"D:\\tidak-ada-xyz.txt"}]` dan `\\\\127.0.0.1\\tidak-ada\\x.txt` → `422 file workspace tidak ditemukan` (artinya lolos cek "di dalam workspace" dan sampai ke `statSync`); `..\\secret.txt` → `422 di luar workspace`.

Hasil setelah perbaikan (`PORT=3100`):

| Uji | Hasil |
|---|---|
| Listen address | `127.0.0.1:3100` |
| LAN IP `/api/workspaces` | gagal konek |
| `localhost` tanpa Origin | `200` |
| Origin jahat + `text/plain` / `application/json` ke `/api/session` | `403` (session tidak terbentuk) |
| Same-origin + `text/plain` | `415` |
| `Host: evil.example` / `Host: localhost:3000` (port salah) | `403` |
| `Origin: null` | `403` |
| `GET /api/events` Origin jahat / same-origin | `403` / stream `server.connected` |
| `POST /api/workspaces/pick` Origin jahat | `403` |
| JSON rusak + Content-Type benar (`/api/abort`) | `500` (sama seperti sebelumnya) |
| Static `/../server.ts`, `/%2e%2e/server.ts` | `404`; `/favicon.svg` `200`; `/` `200` |
| Path `src/x.ts`, `sub/../x.ts` | lolos cek (sampai "tidak ditemukan") |
| Path `../secret.txt`, `D:\secret.txt`, `\\server\share\…`, absolut di dalam workspace, `.`, `/etc/passwd` | `422 di luar workspace` |
| Vite dev (`DIKSTRA_API_TARGET=http://127.0.0.1:3100`), Origin `localhost:5173` dan `127.0.0.1:5173` | GET `200`, POST JSON `200`, POST `text/plain` `415`, SSE jalan |
| `DIKSTRA_HOST=172.20.80.1` (adapter Hyper-V internal) | peringatan tercetak; akses via IP `200`, `Host` jahat `403`, loopback tidak di-bind |

Temuan empiris proxy Vite: `changeOrigin: true` menulis ulang `Host` ke target, `Origin` diteruskan apa adanya (`http://localhost:5173`). Allowlist dev tidak perlu dilonggarkan.

Penyimpangan dari plan:

- `app/web/vite.config.ts` berubah (bukan `web/src/**`): target proxy `localhost` → `127.0.0.1` karena server kini hanya bind IPv4 loopback dan `localhost` bisa diresolve ke `::1`; `strictPort: true` di `5173` supaya Vite tidak pindah ke port yang tidak ada di allowlist; env `DIKSTRA_API_TARGET` untuk uji di port lain.
- `api.ts` tidak berubah: `/api/workspaces/pick` tidak memakai `readJson`, jadi tetap jalan tanpa body/Content-Type.
- ADR-007 menyebut `curl` wajib header `Origin`. Yang benar: request tanpa `Origin` diperlakukan sebagai klien non-browser dan diterima; yang wajib hanya `Content-Type: application/json` untuk POST ber-body. README mengikuti perilaku sebenarnya.

Belum diverifikasi: alur UI penuh di browser (chat streaming, kartu approval, dialog folder, diff/revert). Uji di atas memakai `curl` yang meniru header browser.
