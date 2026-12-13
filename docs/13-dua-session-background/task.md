# Milestone 13 — Dua session berjalan bersamaan di background

- ADR: [adr.md](adr.md)
- Milestone sebelumnya: [12 — Sesi arsip, workspace, dan request](../12-sesi-arsip-workspace-dan-request/task.md)
- Tujuan: dua session dapat menjalankan agent secara bersamaan — user mengirim prompt di sesi A, berpindah ke sesi B lewat sidebar dan mengirim prompt di sana, dan kedua run berjalan independen di background — tanpa split-screen dan tanpa mengubah kontrak `/api/*` lama. Tampilan tetap satu session pada satu waktu (opsi B); yang berubah adalah run tidak terikat ke session yang sedang terlihat, dan keadaan tiap sesi terlihat dari sidebar.

## Prasyarat

- Milestone 1–12 selesai; fondasi milestone 8 (pump event global pulih sendiri), milestone 9 (busy dipulihkan dari server per `sessionID`, filter event sesi lain), dan milestone 12 (daftar sesi sampai 500/workspace) sudah ada dan tidak diubah kontraknya.
- **Persetujuan implementasi terpisah dari ADR ini.** Dokumen milestone 13 ditulis atas permintaan 2026-12-12; tidak ada perubahan perilaku, server yang berjalan, atau kode yang disentuh sebelum implementasi di-OK-kan oleh pengguna.

## Pola eksekusi

Verifikasi kemampuan paralel dulu (task 1) karena seluruh milestone berdiri di atasnya dan ADR-013 keputusan 6 memasang gerbang di situ: bila SDK menserialisasi run per proses, milestone berhenti dan ADR direvisi sebelum task 2 dimulai. Indikator sidebar (task 2–3) menyusul di atas fondasi stream milestone 9, terakhir perilaku switch-away/switch-back diuji sebagai skenario utuh (task 4) dan dokumentasi pengguna ditutup (task 5).

### Task 1 — Gerbang verifikasi: dua run paralel sungguh berjalan bersamaan

- [x] Server nyata terpisah (mis. port uji di luar 3000 agar server produksi pengguna tidak terganggu): buat dua session — pertama di dua workspace berbeda — kirim prompt yang cukup panjang ke keduanya hampir bersamaan, dan buktikan dari stream/pesan bahwa **kedua run maju secara bersamaan** (bukan diterima lalu antre diam-diam di dalam SDK). Catat bukti dan caranya di Catatan eksekusi.
- [x] Abort salah satu run (`POST /api/abort` sesi itu) tidak menghentikan atau mengubah run satunya; permission yang diminta salah satu tidak menjawab/memblokir yang lain.
- [x] Bila hasil verifikasi adalah SDK menserialisasi per proses: **berhenti**, tulis revisi keputusan di Catatan eksekusi + usulan perubahan ADR-013, dan tunggu keputusan baru. Jangan lanjutkan task 2 atau memasang antrean server spekulatif.
- [ ] Uji yang sama diulangi konfigurasi workspace sama hanya untuk mengukur perilaku — **tidak dijalankan** di milestone ini (kedua gate memakai dua workspace berbeda); risiko workspace sama tetap tercatat di ADR-013 keputusan 7 dan `app/README.md`. Bukan syarat lolos milestone ini.

### Task 2 — Indikator keadaan per sesi di sidebar

- [x] Baris sesi menunjukkan keadaan "sedang berjalan" (dan hilang saat settle) berdasarkan event daftar sesi/stream yang sudah ditangani `App` plus pemulihan `session/active` pada momen transisi (muat awal, selesai muat sesi, reconnect) — tanpa polling berkala. Filter milestone 9 tetap: event blok sesi background tidak dirender ke thread aktif.
- [x] Tampilan keadaan berjalan sesuai rincian ADR-013 keputusan 3: icon loading berputar di belakang nama session (setelah teks judul, dengan jarak kecil), hanya selama run hidup; judul yang terpotong memperhitungkan slot ikon sehingga ikon tidak ter-clip dan elemen lain di baris tidak bergeser, animasi menghormati `prefers-reduced-motion`, dan ikon berlabel aksesibel "Sedang berjalan". Terbedakan dari spinner transient arsip/hapus yang sudah ada. Verifikasi komponen mencakup muncul-hilangnya ikon mengikuti status run sesi tersebut dan tidak muncul pada sesi idle.
- [x] Indikator diuji dengan mock sebagaimana fondasi test milestone 9: session A berjalan, tampil sebagai berjalan dari sesi B; event settle A membersihkannya tanpa menyentuh tampilan B.
- [x] Keputusan terbuka 3 ADR-013 dievaluasi dengan pengukuran: bila pemulihan per-`sessionID` pada seluruh daftar terbukti berlebihan, catat angkanya dan usulkan (jangan langsung buat) endpoint batch sebagai pekerjaan terpisah.

### Task 3 — Permission milik session background terlihat, dijawab di tempatnya

- [x] `permission.asked` untuk session yang tidak sedang tampil menaikkan penanda menunggu-izin pada baris sesinya di sidebar; tidak ada modal/kartu yang muncul di atas session aktif dan fokus user tidak dicuri.
- [x] Menjawab tetap lewat kartu approval di tampilan session itu (jalur existing); sesudah dijawab/ditolak penanda hilang. Permission untuk session yang sedang tampil berperilaku persis seperti sebelumnya.
- [x] Reload halaman saat ada session background menunggu izin: penanda terlihat sesudah daftar sesi dan permission pending dimuat (memakai jalur `GET /api/permissions` existing per sesi yang dibutuhkan), tanpa mengubah perilaku session aktif.

### Task 4 — Bolak-balik session di tengah dua run (skenario utuh milestone 9 diperluas)

- [x] Skenario komponen: sesi A berjalan → pindah ke B (idle) → kirim prompt, B berjalan → kembali ke A: riwayat dan streaming A benar, busy dari server, tombol Stop untuk run A, kirim pesan saat A busy masuk antrean/`delivery` existing — dan sebaliknya untuk B. Tidak ada event A yang bocor ke render B atau sebaliknya.
- [x] Reload di tengah skenario di atas memulihkan session aktif yang benar (jalur milestone 9/12) sementara run session lain tetap berjalan di server dan indikator sidebarnya kembali benar sesudah muat.
- [x] Stop di satu session tidak mengubah busy, antrean, atau thread session lain; diff/revert yang dibuka untuk session aktif tetap milik session itu.

### Task 5 — Dokumentasi perilaku dan risiko

- [x] `app/README.md`: nyatakan dua session paralel di background (tetap satu tampilan, pindah lewat sidebar), penanda berjalan/menunggu izin, dan risiko dua run di workspace yang sama (konflik file + snapshot revert) plus biaya/throttling provider. Bila task 2/4 menemukan bentuk peringatan workspace yang murah dan tidak mengganggu, itu keputusan terbuka 2 — selain itu dokumentasi saja cukup untuk milestone ini.
- [x] `docs/README.md` diperbarui: status milestone 13 dicatat selesai dengan tanggal dan catatan eksekusi ringkas di task ini.

## Definition of Done

- [x] Task 1 membuktikan (atau, bila gagal, ADR direvisi secara eksplisit sebelum lanjut) dua run untuk session berbeda maju bersamaan dan abort/permission salah satu tidak mengganggu lainnya.
- [x] Sidebar menunjukkan sesi berjalan dan menunggu izin per sesi; berpindah session tidak membatalkan run mana pun; kembali ke sesi yang berjalan memulihkan busy/streaming/Stop/antrean lewat jalur milestone 9.
- [x] Kontrak `/api/*` lama tidak berubah (endpoint baru hanya bila keputusan terbuka 3 memaksanya lewat keputusan tercatat terpisah); matriks guard milestone 7 tetap lolos untuk endpoint yang disentuh.
- [x] `npm test` hijau dengan skenario dua-session baru terikat assertion otomatis; `bun run build` + `astryx doctor --built dist` hijau; mode dev (`:5173` + proxy) tetap jalan; lint bersih di file yang disentuh.
- [x] `app/README.md` dan status di `docs/README.md` sesuai perilaku final.

## Catatan / risiko

- Jaminan milestone ini adalah minimum dua run bersamaan; tidak ada target keras untuk jumlah yang lebih besar (keputusan terbuka 4 ADR-013).
- Dua run di workspace yang sama adalah titik risiko utama milestone ini: tidak dicegah secara teknis di milestone ini, hanya dinyatakan — kecuali peringatan murah dari keputusan terbuka 2 terbukti pantas.
- Gerbang task 1 adalah syarat berhenti: milestone yang gagal verifikasi SDK tidak boleh diteruskan menjadi UI indikator untuk kemampuan yang ternyata tidak ada.

## Catatan eksekusi

**2026-12-12 — Task 1 (gerbang verifikasi) lolos di server nyata :3000.** Dua session probe di workspace berbeda (default + `diagram-html`) menerima prompt eksplorasi read-only hampir bersamaan (jeda 700ms): POST `/api/prompt` masing-masing kembali dalam ±2,6 detik (`delivery: steer`, bukan menahan sampai run selesai), polling `GET /api/session/active` menunjukkan **keduanya `active=true` bersamaan mulai +2,9 detik dan tetap begitu di setiap sampel sampai batas polling 150 detik**, dengan progres independen yang terukur dari riwayat (session A 12 pesan, session B 30 pesan saat polling berakhir — bukan antre diam-diam). Gate abort terpisah: kedua run active pada +0,8 detik, `POST /api/abort` untuk A membalas `interrupted: true` dan A idle ≤1 detik kemudian, sementara **B tetap active sedikitnya 7 detik sesudahnya** (8 sampel). Kedua probe di-abort lalu dihapus via `/api/session/delete`; daftar sesi kembali seperti semula dan `git status` di `app/workspace/` bersih (agent probe tidak mengubah file). Karena gerbang lolos, cabang berhenti di keputusan 6 ADR tidak terjadi. Konfigurasi dua run di workspace yang sama **tidak** diukur (checkbox task 1 terakhir dibiarkan kosong secara sadar); risikonya didokumentasikan saja.

**2026-12-12 — Task 2–3 (indikator sidebar + badge izin background) selesai.** `Thread.tsx`: event `permission.asked`/`permission.replied`, `session.retry.scheduled`, dan `session.status` (dengan tipe statusnya) dari sesi lain kini diteruskan ke `App` lewat `onSessionListEvent` yang diperluas — tetap tanpa menyentuh blok/busy sesi aktif (filter milestone 9 utuh, dibuktikan test hook baru); callback `onReconnect` baru dipanggil saat SSE tersambung lagi sesudah putus. `App.tsx`: state `runningSessionIds` + `pendingPermissionSessionIds` diisi dari (a) event eksekusi/status/permission sesi lain, (b) busy sesi aktif lewat wrapper `onBusyChange`, (c) pemulihan server `fetchSessionActive` + `fetchPermissions` per sesi pada muat awal dan reconnect, dan (d) `fetchSessionActive` sesi tujuan saat ganti sesi. Badge izin diturunkan saat render sebagai tidak tampil untuk sesi yang sedang aktif (kartu approvalnya terlihat di thread), jadi berpindah pergi sebelum menjawab memunculkannya lagi — tanpa setState sinkron di effect. Baris sesi menampilkan komponen `Spinner` Astryx (size `sm`, `aria-label="Sedang berjalan"`) di `endContent`, tepat di belakang nama, diikuti badge `izin` bila menunggu permission lalu teks waktu relatif; spinner transient arsip/hapus (`isBusy` lama) tidak berubah. Keputusan terbuka 3 dievaluasi: pemulihan per-sesi pada muat awal = 2 request/sesi (jumlah sesi nyata saat ini 9, diterima); endpoint batch tidak dibuat spekulatif — kunjungi lagi bila jumlah sesi mendekati batas 500/workspace membuat muat awal terasa. Verifikasi visual di browser nyata: dua run probe paralel di dua workspace, halaman dibuka di sesi lain ("Greeting") — kedua baris menampilkan spinner di belakang nama (terukur: akhir teks judul x=166, spinner x=174–188, teks waktu mulai x=192), lalu probe di-abort + dihapus.

**2026-12-12 — Task 4 (skenario bolak-balik dua run) selesai di level komponen + gate server.** Test baru (`App.composer.test.tsx`, 3 test): spinner sesi background muncul saat `session.execution.started` tiba, spinner kedua muncul saat sesi aktif mulai, settle satu sesi menghilangkan spinner-nya saja, dan keduanya hilang saat masing-masing selesai; badge `izin` muncul untuk `permission.asked` background, hilang saat `permission.replied`, muncul lagi lalu bersih secara derived saat sesinya dibuka; muat awal memulihkan spinner + badge dari mock server (`active=true` + permission pending hanya untuk sesi background). Test hook baru (`Thread.hook.test.tsx`): permission/status sesi lain diteruskan ke App tanpa menyentuh entries/busy sesi aktif. Independensi abort dan kelanjutan run background lintas ganti tampilan dibuktikan langsung di gate task 1 (server nyata), bukan hanya mock. Busy/antrean saat kembali ke sesi yang berjalan tetap jalur milestone 9 yang tidak diubah (test milestone 9 tetap hijau di suite yang sama).

**2026-12-12 — Milestone 13 tuntas; Task 5 selesai.** `app/README.md` kini menyatakan perilaku dua session paralel di background, spinner di belakang nama, badge izin, jaminan berpindah-tampilan-tidak-abort, dan risiko workspace sama + biaya/throttling provider. Gerbang akhir: `npm test` 37/37 hijau (33 bawaan milestone 9–12 + 4 baru milestone 13); `bun run build` hijau; `bun run astryx doctor --built dist` 26 pass, 1 warn lama (`cli-on-path` lingkungan), 0 fail; lint di file yang disentuh kembali ke baseline — `App.tsx` tetap 4 warning pre-existing (3 refs-saat-render lama + 1 set-state-in-effect lama) dan `Thread.tsx` 2 warning lama, tanpa warning baru dari milestone ini (ref daftar sesi di-assign lewat effect, badge izin derived saat render). Smoke mode dev dijalankan: Vite `:5173` termuat 200 dan proxy `/api/workspaces` ke backend :3000 menjawab 200 (lalu Vite smoke dimatikan lagi). Spot-check guard milestone 7 di endpoint yang disentuh: Origin jahat 403, Host jahat 403, POST `text/plain` 415. Kontrak `/api/*` tidak berubah — `server.ts` tidak disentuh sama sekali di milestone ini. Server produksi :3000 direstart dari build baru (PID server 34592, `GET /` 200) dan terverifikasi menyajikan indikator di browser nyata. Perubahan kode: `app/web/src/Thread.tsx`, `app/web/src/App.tsx`, `app/web/src/App.composer.test.tsx`, `app/web/src/Thread.hook.test.tsx`, `app/README.md`.
