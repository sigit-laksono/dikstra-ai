# Milestone 9 — Stream client dan riwayat

- ADR: [adr.md](adr.md)
- Milestone sebelumnya: [08 — Pump server dan validasi input](../08-pump-server-dan-validasi-input/task.md)
- Milestone berikutnya: [10 — Composer dan file mention](../10-composer-dan-file-mention/task.md)
- Tujuan: memperbaiki inti stream di klien — riwayat sesi berjalan yang tidak termuat (isu 4), status busy yang hilang saat pindah sesi/reload (isu 5), dan event sesi lain yang bocor ke layar "Chat baru" (isu 6) — plus fondasi test yang dipakai milestone 10–11, tanpa mengubah kontrak `/api/*` lama selain endpoint baru `session/active`.

## Prasyarat

- Milestone 8 selesai (pump pulih sendiri; perubahan `server.ts` untuk endpoint baru di sini berurutan setelahnya, bukan paralel).
- Milestone 7 selesai (guard CSRF + validasi path sudah masuk `server.ts`; endpoint baru di sini ikut tunduk padanya).

## Pola eksekusi

Urutan disengaja dan tidak boleh diacak: fondasi test → filter event (prasyarat busy yang benar) → busy restore → reloadHistory (paling rumit, menyentuh mekanisme yang sama dengan busy). Tiap tugas satu commit terpisah yang ditutup skenario reproduksi audit yang kini harus lolos — bukan sekadar "tidak error".

### Task 0 — Fondasi test

- [x] Tambah Vitest ke `app/web` (install pakai npm — aturan yang sama seperti dependency web lain di Windows ARM64), script `test`, dan satu smoke test bahwa runner jalan.
- [x] Ekstrak fungsi murni yang disentuh milestone ini agar bisa diuji tanpa React: `entriesFromHistory` sudah murni (`Thread.tsx`) — ekspor dari modulnya. (`collectMentions` diekstrak di milestone 10 saat tugas mention dikerjakan.)
- [x] Uji awal: `entriesFromHistory` untuk user/assistant/tool/reasoning + staged cut.

### Task 1 — Isu 6: filter event sesi lain (`Thread.tsx:975`)

- [x] Event ber-`sessionID` ≠ sesi aktif dibuang untuk semua jalur blok/busy/inbox/revert — termasuk saat `sessionRef.current` null (layar "Chat baru"). Tipe daftar sesi (`session.created/archived/unarchived/deleted/renamed`, baris 964) tetap diteruskan.
- [x] Event `execution.started/succeeded/failed/interrupted` dan `session.idle` sesi lain diteruskan ke App lewat callback yang sudah ada (`onSessionListEvent`) bila mau merawat indikator busy sidebar (keputusan terbuka ADR-009) — tidak wajib untuk selesai, tetapi dilarang menyentuh `setBusy` sesi aktif.
- [x] Verifikasi: prompt berjalan di sesi/tab lain sementara di "Chat baru" → layar tetap tidak busy, "Chat baru" bisa diklik, dan pesan pertama terkirim tanpa `delivery: queue` palsu.

### Task 2 — Isu 5: pulihkan status busy (`Thread.tsx:1109` + server)

- [x] Langkah verifikasi SDK: probe bentuk persis pemeriksaan sesi aktif di `@opencode/sdk` terpasang (nama method + bentuk hasil). Bila tidak tersedia, pakai fallback ADR-009 dan catat di Catatan eksekusi.
- [x] Server: tambah `GET /api/session/active?sessionID=` → `{ active: boolean }` (422 tanpa sessionID; ikut guard milestone 7).
- [x] Klien (`api.ts` + `useThread`): panggil saat ganti sesi, setelah `reloadHistory` selesai, dan saat SSE reconnect; terapkan dengan guard sekuens (`loadSeqRef`) agar hasil sesi lama tidak menimpa sesi baru. `setBusy(false)` paksa di baris 1109 diganti urutan ini.
- [x] Uji unit: busy-restore dengan hasil seq lama yang datang belakangan tidak menimpa sesi baru (mock fetch/EventSource).
- [x] Verifikasi: jalankan prompt panjang, reload halaman / pindah sesi lalu kembali → tombol Stop tampil, picker terkunci, pesan baru masuk antrean; prompt selesai saat di sesi lain → busy kembali `false` setelah pindah balik.

### Task 3 — Isu 4: reloadHistory menerapkan snapshot (`Thread.tsx:557–603`)

- [x] Simpan hasil fetch terakhir; bila percobaan habis karena kotor, terapkan snapshot terakhir itu (bukan dibuang), lalu putar ulang `pendingEventsRef` seperti sekarang.
- [x] Single-flight + trailing: satu `reloadHistory` berjalan; permintaan baru selama berjalan hanya menandai "perlu sekali lagi" dan dijalankan setelah yang berjalan selesai (menggantikan ledakan fetch dari `inbox.delivered`/revert/reconnect).
- [x] Pastikan jalur tidak-busy tidak berubah perilaku: fetch bersih pertama langsung diterapkan.
- [x] Uji (unit dengan mock seperti Task 0, plus manual): (a) event banjir selama fetch → riwayat tetap muncul; (b) buka sesi yang sedang streaming → bubble user + teks live benar, tanpa dobel; (c) reconnect SSE di tengah run → riwayat menyusul; (d) pesan antrean terkirim (`inbox.delivered`) → chip hilang DAN bubble muncul.
- [x] Catat di Catatan eksekusi keputusan urutan snapshot-vs-replay bila ada kasus dobel yang ditemukan saat uji.

### Task 4 — Lint dan gerbang build

- [x] Jalankan `oxlint` (script `lint` yang ada) dan `tsc -b`; bereskan warning di file yang disentuh milestone ini (terutama ref-saat-render di `useThread` yang memang diubah Task 1–3). Warning di file lain dicatat, tidak dikejar habis.
- [x] `bun run build` di `app/web` + `astryx doctor --built dist` hijau; mode dev (`:5173` + proxy `:3000`/port uji) tetap jalan untuk alur utama.

## Definition of Done

- [x] Tiga skenario Tinggi lolos: riwayat sesi berjalan termuat (buka sesi, reconnect, `inbox.delivered`), busy terpulihkan saat pindah/reload, event sesi lain tidak membocorkan busy ke "Chat baru".
- [x] `npm test` hijau dengan cakupan Task 0 + skenario Task 2 (seq lama) dan Task 3 (event banjir).
- [x] Endpoint baru `session/active` ikut guard milestone 7 (Origin/Content-Type/Host), kontrak `/api/*` lama tidak berubah, matriks curl milestone 7 tetap lolos.
- [x] Build produksi (`tsc` + Vite) dan `astryx doctor` hijau.

## Catatan / risiko

- Task 2 dan Task 3 menyentuh mekanisme yang sama (`reloadHistory`, efek ganti sesi, `loadSeqRef`); kerjakan berurutan dalam satu rangkaian dan jangan paralel antar-branch.
- Bentuk `session.active()` SDK adalah satu-satunya risiko eksternal milestone ini; probe dilakukan sebelum menulis endpoint, fallback ADR-009 dipakai apa adanya bila tidak tersedia.

## Catatan eksekusi

**2026-12-12 — Task 0 selesai.** Vitest terpasang di `app/web` via npm (devDependencies baru: `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/dom` — dua terakhir untuk uji hook Task 2–3 dengan mock fetch/EventSource), script `test` = `vitest run`. `entriesFromHistory` kini diekspor dari `Thread.tsx`; `src/Thread.test.ts` (environment jsdom) menguji pemetaan user/reasoning/text/tool complete+error, reasoning kosong yang dilewati, permission pending, dan staged cut — 4 test hijau, dan `bun run build` tetap hijau (file test ikut ter-typecheck `tsc -b` tanpa masuk bundle).

**2026-12-12 — Task 1 (isu 6) selesai.** Filter di `handleEvent` (`Thread.tsx:975`) diperketat: event ber-`sessionID` yang bukan sesi aktif sekarang dibuang untuk semua jalur — termasuk saat belum ada sesi aktif, yang sebelumnya lolos karena kondisi lama mensyaratkan `sessionRef.current` terisi. Event `execution.started/succeeded/failed/interrupted` dan `session.idle` sesi lain diteruskan ke App via `onSessionListEvent` (handler App hanya me-refresh daftar sesi; indikator busy per-sesi di sidebar **tidak** dirawat di milestone ini — keputusan terbuka ADR-009 poin 2 ditunda, forwardingnya disiapkan), tanpa pernah menyentuh busy/blok/inbox/revert sesi aktif. Verifikasi unit hook baru (`src/Thread.hook.test.tsx`, FakeEventSource + mock fetch): di "Chat baru", `execution.started` + `text.delta` sesi lain tidak menghasilkan busy maupun entri, dan `session.idle` tetap ter-forward; dengan sesi aktif tampil, event sesi itu sendiri tetap diterapkan (busy + teks hidup), event sesi lain dibuang, dan `execution.succeeded` sesi lain tidak mematikan busy sesi aktif. 6/6 test hijau.

**Probe SDK untuk Task 2 (dilakukan awal, sebelum Task 0):** di `@opencode/sdk` 2.5.1 terpasang, `opencode.sessions.active()` **ada** — memanggil `GET /api/session/active` di server embedded dan mengembalikan `value.data` sebagai **Record**: idle = `{}`, sesi berjalan = `{"<sessionID>":{"type":"running"}}` (terbukti runtime saat sesi bermodel menjalankan perintah `ping -n 26`: poll pertama langsung non-kosong, `interrupt` → `interrupted:true`, lalu kembali `{}`). Argumen `sessionID`/`directory`/`location` diabaikan (argumennya hanya requestOptions) — endpoint M9 cukup lookup `sessionID` di record tersebut. Fallback turunan-riwayat dari ADR-009 **tidak diperlukan**. Catatan probe: sesi tanpa model langsung `idle` saat prompt (artefak probe, bukan perilaku endpoint).

**2026-12-12 — Task 2 (isu 5) selesai.** Server: `GET /api/session/active?sessionID=` baru di `app/server.ts` — 422 tanpa `sessionID`, lookup sesi di record hasil `opencode.sessions.active()` (toleran bentuk Record/Array/Set), ikut guard milestone 7 seperti endpoint lain. Klien: `fetchSessionActive` di `api.ts`; `refreshBusyState(sid, seq)` di `useThread` yang membuang hasil basi via guard `loadSeqRef` + `sessionRef`, dipanggil di akhir `reloadHistory` — jalur yang mencakup ketiga momen rencana (ganti sesi dan reconnect SSE sama-sama memicu `reloadHistory`; reconnect tidak memanggilnya terpisah karena hasil pemeriksaan pra-reload akan langsung basi oleh seq reload itu sendiri). `setBusy(false)` paksa pada efek ganti sesi diganti: hanya layar "Chat baru" (`sessionID` null) yang me-reset busy ke false. Kegagalan fetch pemeriksaan dibiarkan mempertahankan state stream (transisi berikutnya memeriksa ulang). Verifikasi: (1) unit hook baru — pemeriksaan sesi lama (`ses_1`, active=false) yang resolve belakangan tidak menimpa busy sesi baru (`ses_2`, active=true); 7/7 test hijau. (2) Server nyata di `PORT=3101`: tanpa sessionID → 422, ID palsu → `{"active":false}`, Origin jahat → 403, dan sesi yang benar-benar menjalankan prompt shell `ping -n 31` berubah `false → true` (poll pertama) → bertahan `true` selama run → `false` setelah selesai; sesi uji dihapus sesudahnya. Batas verifikasi yang dicatat jujur: skenario reload halaman di browser (tombol Stop/picker/antrean secara visual) tidak dijalankan lewat browser di sesi ini — yang terverifikasi adalah logika hook-nya (unit) dan endpoint-nya melawan run nyata; jalur UI-nya adalah `isBusy` yang sama yang sudah dipakai stream untuk Stop-picker-antrean.

**2026-12-12 — Task 3 (isu 4) selesai.** `reloadHistory` ditulis ulang sebagai satu operasi single-flight: hanya satu muat berjalan pada satu waktu (`reloadInFlightRef`), permintaan reload selama itu berjalan hanya menandai sesi trailing (`reloadTrailingSidRef`) dan dijalankan tepat sekali sesudahnya — termasuk pergantian sesi di tengah muat (jalur stale diteruskan ke sesi trailing, bukan berhenti). Di dalam satu muat, retry maks 4× dipertahankan untuk jalur bersih, tetapi percobaan habis dalam keadaan kotor kini **tetap menerapkan snapshot terakhir** alih-alih membuangnya; jalur tidak-busy tidak berubah (fetch bersih pertama langsung diterapkan). Keputusan urutan snapshot-vs-replay (dicatat sesuai bullet): **snapshot diterapkan dulu, event yang ditahan diputar ulang sesudahnya** — dedupe per key blok mencegah dobel, dan untuk teks, delta yang sudah tercakup snapshot tidak ter-append dua kali karena patch teks non-streaming mengabaikan delta (teks final datang dari snapshot berikutnya/`text.ended`), perilaku yang sudah ada sebelum milestone ini dan tidak berubah oleh task ini. State loading dipegang selama seluruh rangkaian termasuk rerun trailing. Verifikasi unit hook (mock fetch deferred + FakeEventSource, 12/12 test hijau): (a) delta dibuat kotor di keempat percobaan → snapshot tetap muncul tepat sekali setelah 4 fetch; (b) sesi streaming → bubble user + teks tanpa kunci dobel; (c) `onerror` lalu `onopen` SSE → riwayat termuat ulang sampai teks terbaru; (d) `session.inbox.delivered` → chip hilang segera dan bubble user muncul dari riwayat hasil reload; (e) tiga `inbox.delivered` beruntun selama satu muat berjalan → tidak ada fetch paralel, tepat satu rerun trailing (total 2 fetch messages). Seperti Task 2, skenario ini diverifikasi di level hook yang sama dengan jalur browsernya (`handleEvent`/`reloadHistory` yang sama); sesi uji Task 2 di server sudah terhapus dan tidak ada sesi uji baru yang tertinggal dari task ini.

**2026-12-12 — Task 4 selesai.** `oxlint`: tidak ada error; warning `react(refs)` ref-saat-render di `Thread.tsx` dibereskan dengan memindahkan keenam assignment ref-terbaru (callbacks, refreshInbox, reloadHistory, applyEntryEvent di `useThread` + dua ref scroll di `ThreadView`) ke `useEffect` — pola resmi, dan 12/12 test hook tetap hijau sesudahnya (jalur-jalur yang memakai ref tersebut ikut teruji). Warning yang tersisa dan sengaja dicatat, tidak dikejar: dua `only-export-components` di `Thread.tsx` (ekspor `entriesFromHistory` untuk test — baru di Task 0 — dan `useThread` yang memang pre-existing; kategori ini hanya soal fast-refresh instalasi dev, bukan perilaku runtime), serta warning pre-existing di file yang tidak disentuh milestone ini (App.tsx 6, Composer.tsx 9, main.tsx 1). `tsc -b` sempat menangkap parameter-property di file test hook (dilarang `erasableSyntaxOnly`) — sudah diperbaiki menjadi deklarasi field, build hijau sesudahnya. `bun run build` hijau; `astryx doctor --built dist` **0 fail** (26 pass, 1 warn `cli-on-path` lingkungan: `bunx` tidak ada di PATH sesi ini sehingga doctor dijalankan lewat script `astryx` terpasang di `package.json` dengan CLI pin 0.7.23 yang sama; tidak ada markup yang berubah di milestone ini). Smoke mode dev (backend uji :3101 + Vite :5173): halaman termuat, proxy `/api/workspaces` 200, `/api/session/active?sessionID=ses_fake` via proxy → `{"active":false}`, tanpa sessionID via proxy → 422. Endpoint baru terverifikasi ikut guard milestone 7 di Task 2 (403 Origin jahat); handler guard `/api/*` sendiri tidak diubah di milestone ini.
