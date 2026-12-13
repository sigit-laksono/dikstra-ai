# ADR-013 — Dua session berjalan bersamaan di background, dilihat satu-satu via sidebar

- Status: Diterima — 2026-12-12 (dieksekusi dan selesai 2026-12-12; lihat Catatan eksekusi di task.md)
- Milestone: 13 — Dua session berjalan bersamaan di background
- Task: [task.md](task.md)
- Prasyarat urutan: milestone 1–12 selesai. Fondasi teknis keputusan ini terutama milestone 9 (snapshot riwayat selalu diterapkan, busy dipulihkan dari server lewat `GET /api/session/active`, filter event sesi lain) dan milestone 8 (pump event server yang global dan pulih sendiri).
- Asal: permintaan pengguna 2026-12-12 agar aplikasi bisa menjalankan dua session chat bersamaan seperti AI apps lain. Dari tiga opsi yang dibahas (A: dua panel berdampingan/split-screen; B: session paralel di background, dilihat satu-satu lewat sidebar; C: B dulu lalu A di atasnya), pengguna memilih **B** untuk milestone ini.

## Konteks

UI saat ini single-pane: satu session aktif ditampilkan pada satu waktu (`activeSessionID` di `App.tsx`, satu `ThreadView`, satu `Composer`), dan user berpindah session lewat sidebar. Kegunaan dua session bersamaan yang diminta adalah kemampuan agent bekerja di dua percakapan sekaligus — misalnya satu session panjang di workspace proyek, satu lagi eksplorasi di workspace lain — tanpa harus menunggu yang pertama selesai.

Yang sudah mendukung dari arsitektur sekarang:

1. **Server tidak punya konsep satu session aktif.** Semua handler `/api/*` memakai `sessionID` dari request (`/api/prompt`, `/api/abort`, `/api/context`, `/api/diff`, `/api/revert/*`, `/api/permissions`). Run agent terikat ke session, bukan ke koneksi HTTP atau komponen UI yang sedang tampil.
2. **Event pump server bersifat global.** Satu loop `opencode.events.subscribe()` (`server.ts`) me-broadcast setiap event ke semua klien SSE yang terhubung (Set `clients`), berjalan terus meskipun user sedang melihat session lain. Ini pola yang sama yang dipakai milestone 8–9.
3. **Busy adalah state server per session** (milestone 9): `GET /api/session/active?sessionID=...` memulihkan status berjalan saat sesi dibuka/reload/reconnect, bukan tebakan lokal.
4. **Filter event sesi lain sudah diperketat di milestone 9** keputusan 2: event ber-`sessionID` lain dibuang dari jalur blok/busy/inbox/revert tampilan aktif, kecuali tipe daftar sesi yang memang ditangani `App` lewat `onSessionListEvent`.

Yang belum ada / belum terbukti:

1. **Belum terverifikasi apakah SDK embedded mengizinkan dua prompt paralel untuk session berbeda** dalam satu proses, atau ada serialisasi internal per proses. Ini pertanyaan empiris yang harus dijawab langkah pertama implementasi — bukan diasumsikan di dokumen ini.
2. **Tidak ada indikator run per sesi di sidebar.** Temuan ADR-009 masih berlaku: `busySessionId` di sidebar hanya spinner operasi arsip/hapus, bukan penanda sesi yang agent-nya sedang berjalan atau menunggu permission. Tanpa indikator ini, user tidak bisa tahu session background sedang berjalan, selesai, atau macet menunggu approval.
3. **Permission yang diminta session background tidak punya jalur terlihat.** Kartu approval hanya muncul di tampilan session yang bersangkutan; session yang tidak sedang dibuka bisa diam-diam berhenti di `permission.asked` tanpa sepengetahuan user.
4. Berpindah session di tengah run adalah skenario milestone 9 di sisi tampilan aktif (busy dipulihkan dari server), tetapi belum diuji sebagai skenario dua run yang hidup bersamaan lalu user bolak-balik di antaranya.

## Keputusan

1. **Opsi B: paralel di background, tampilan tetap satu-satu.** User tetap melihat satu session pada satu waktu lewat sidebar seperti sekarang; tidak ada split-screen, tidak ada multi-pane, tidak ada perubahan layout shell. Yang dijamin milestone ini: minimal **dua session dapat berjalan bersamaan** — prompt dikirim ke session A, user pindah ke session B dan mengirim prompt, kedua run berjalan independen dan bisa di-stream/abort masing-masing. Angka "dua" adalah jaminan minimum perilaku, bukan kunci keras di server; tidak ada semaphore/lock satu-run yang ditambahkan di milestone ini selama verifikasi SDK (keputusan terbuka 1) menunjukkan SDK mendukung paralel.
2. **Berpindah tampilan bukan abort.** Mengganti session aktif, menutup thread dari layar, atau reload halaman tidak boleh membatalkan run yang sedang berjalan di session lain (maupun session itu sendiri). Satu-satunya pembatalan adalah Stop eksplisit (`POST /api/abort` per `sessionID`) dan perilaku SDK itu sendiri. Run terikat ke `sessionID` di server, bukan ke `activeSessionID` di klien.
3. **Indikator status per sesi di sidebar.** Daftar sesi menampilkan keadaan tiap sesi: sedang berjalan, menunggu permission, dan selain itu idle. Rincian tampilannya dikunci sebelum eksekusi: session yang sedang bekerja menampilkan **icon loading berputar (spinner) tepat di belakang nama session** (setelah teks judul, dengan jarak kecil) pada baris sidebar-nya, dan ikon itu hanya ada selama run-nya hidup. Judul yang terpotong memperhitungkan slot ikon tersebut bila sedang berjalan sehingga ikon tidak ter-clip oleh tepi baris, dan elemen lain di baris yang sama tidak bergeser saat ikon muncul/hilang. Posisi belakang-nama dipilih pengguna pada 2026-12-12, menggantikan usulan draf awal dokumen ini yang menaruhnya di depan nama; animasi putar memakai pola bawaan komponen ikon yang ada dan menghormati `prefers-reduced-motion`; ikon membawa label aksesibel "Sedang berjalan" (status tidak hanya disampaikan lewat gerak). Spinner ini dibedakan dari spinner operasi baris yang sudah ada (`busySessionId` untuk arsip/hapus): spinner run hidup sepanjang run, spinner operasi hanya selama aksi baris itu berjalan. Sumbernya mengikuti pola milestone 9 — event daftar sesi dari stream yang sudah ditangani `App` (`onSessionListEvent`) diperluas seperlunya, ditambah pemulihan `session/active` pada momen transisi (ganti sesi selesai muat, reconnect, muat awal daftar). Bukan polling berkala (konsisten dengan alasan penolakan di ADR-009). Indikator ini adalah perluasan dari filter milestone 9, bukan pembatalannya: event blok sesi background tetap tidak dirender ke thread aktif, hanya keadaannya yang dinaikkan ke daftar sesi.
4. **Permission session background ditandai, dijawab di sesi-nya sendiri.** `permission.asked` untuk session yang tidak sedang tampil menaikkan indikator menunggu-izin pada baris sesi tersebut; kartu approval tetap dijawab dari tampilan session itu (jalur yang sudah ada dan teruji), tidak membuka modal/di atas session lain dan tidak mencuri fokus dari session yang sedang dilihat. Klik baris sesi adalah jalurnya.
5. **Kembali ke session yang berjalan memulihkan keadaan penuh.** Membuka kembali session background yang sedang berjalan memakai jalur milestone 9 yang sudah ada: riwayat dimuat ulang, busy dipulihkan dari `session/active`, streaming berlanjut, tombol Stop tampil, dan pengiriman saat busy tetap masuk antrean/`delivery` sesuai perilaku existing. Tidak ada mekanisme kedua.
6. **Kontrak `/api/*` tidak berubah kecuali verifikasi memaksa sebaliknya.** Keputusan ini tidak mengusulkan endpoint baru. Bila langkah verifikasi menemukan SDK memang menserialisasi run per proses, milestone berhenti di gerbang itu dan keputusan direvisi lewat catatan di dokumen/task ini sebelum jalur lain (mis. antrean sisi server) dipilih — tidak diam-diam ditambahkan.
7. **Dua session di workspace yang sama tetap boleh, risikonya dinyatakan.** Tidak ada larangan keras dua run paralel di folder yang sama karena kasus sahnya nyata (satu read-only/eksplorasi, satu edit). Risikonya — dua agent mengubah file yang sama bersamaan dan snapshot diff/revert yang tumpang-tindih — didokumentasikan di `app/README.md`; peringatan khusus di UI hanya bila verifikasi/implementasi menemukan bentuk yang murah dan tidak mengganggu (keputusan terbuka 2).

## Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| A — Split-screen dua panel berdampingan | Manfaatnya terlihat, tetapi itu refactor UI besar (state per-pane, composer per-pane, draft/queue per-pane, layout responsif) untuk nilai yang sama dari sisi agent: dua run paralel. Ditunda; fondasi B (indikator per sesi + perutean event per `sessionID`) adalah prasyarat alaminya bila nanti dibuka lewat ADR-014. |
| C — B sekaligus A dalam satu milestone | Urutan C diterima sebagai arah jangka panjang, tetapi menggabungkannya memaksa pertanyaan fondasi (apakah paralel benar-benar jalan di SDK) tercampur dengan refactor layout. B dikerjakan dan terbukti dulu; A menyusul hanya bila masih diminta. |
| Membatalkan run saat user pindah session | Mempertahankan ilusi "satu yang terlihat = satu yang jalan" dengan mematikan pekerjaan background — persis perilaku yang diminta untuk diubah. Bertentangan dengan keputusan 2. |
| Lock/antrean satu run di server | Menjamin tidak ada paralel sama sekali; hanya masuk akal sebagai fallback bila SDK terbukti serial. Keputusan 6 mengatur gerbangnya — tidak dipasang spekulatif sekarang. |
| Polling status semua sesi secara berkala | Ditolak di ADR-009 dengan alasan yang sama: kalah cepat dari event stream dan membuang request. Daftar sesi sekarang kecil (batas 500/workspace di milestone 12) tetapi polling tetap tidak perlu karena stream sudah membawa transisi keadaan. |

## Konsekuensi

- (+) Dua pekerjaan agent bisa berjalan bersamaan tanpa refactor layout: user kirim prompt di sesi A, pindah ke sesi B, dan A selesai di background — pola yang sama dengan AI apps lain yang berpindah chat tanpa mematikan generasi.
- (+) Perubahan menyentuh permukaan kecil: indikator sidebar + penegasan jalur switch-away/switch-back, memakai fondasi milestone 8–9. Kontrak `/api/*` lama tidak berubah.
- (+) Session persisten (SQLite) membuat jaminan ini tidak rapuh terhadap reload: yang hilang saat reload hanya tampilan, bukan run-nya.
- (−) Biaya dan throttling provider menjadi dua kali lipat selama dua run hidup bersamaan; ini konsekuensi yang diterima dan dinyatakan, bukan dikendalikan server di milestone ini.
- (−) Dua agent di workspace yang sama bisa bertabrakan pada file yang sama dan pada snapshot revert; milestone ini mendokumentasikan risiko, bukan mencegahnya secara teknis.
- (−) Session background yang menunggu permission bisa diam lama — kini terlihat lewat indikator, tetapi tetap tanggung jawab user untuk membukanya dan menjawab.
- (−) Indikator "sedang berjalan" di sidebar adalah state turunan dari stream + pemulihan transisi; pada reconnect ia harus selaras lagi secepat jalur busy milestone 9, tidak ada jaminan instan mutlak di luar momen transisi tersebut.

## Keputusan terbuka

1. **Kemampuan paralel SDK embedded — gerbang verifikasi pertama.** Yield task 1 harus membuktikan dua prompt untuk session berbeda benar-benar maju bersamaan (bukan sekadar dua-duanya diterima lalu antre diam-diam di dalam SDK), dan abort satu tidak mengganggu yang lain. Bila ternyata serial per proses, keputusan milestone direvisi di dokumen ini sebelum implementasi diteruskan.
2. **Peringatan dua run di workspace yang sama.** Bentuknya (teks README saja vs banner/penanda di baris sesi) diputuskan saat task 2/5 dikerjakan, berdasarkan betapa murahnya sinyal workspace dari data sesi yang sudah ada; bukan syarat selesai bila ternyata mengganggu.
3. **Cara memulihkan indikator untuk seluruh daftar saat muat awal.** `session/active` yang ada bersifat per-`sessionID`; memeriksa tiap sesi satu-satu pada daftar besar bisa menjadi banyak request. Bila pengukuran saat implementasi menunjukkan pola per-sesi tidak cukup, opsi endpoint batch boleh diusulkan sebagai perubahan terpisah — bukan ditambahkan spekulatif di ADR ini.
4. **Ambang jaminan di atas dua.** Milestone ini menjamin dua run bersamaan; apakah lima atau lima belas didukung dengan baik adalah urusan batas provider/SDK yang diukur bila nyata dipakai, bukan target desain sekarang.
