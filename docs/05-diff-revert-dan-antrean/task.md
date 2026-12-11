# Milestone 5 — Diff, revert, dan antrean

- ADR: [adr.md](adr.md)
- Tujuan: panel Changes, alur revert dua tahap, dan antrean pesan saat busy berfungsi penuh di UI React, termasuk setelah reload.

## Prasyarat

- Milestone 2 (shell), 3 (composer), dan 4 (thread) selesai.

## Tugas

### Panel Changes

- [x] Tombol Changes di TopNav aktif setelah sesi ada; badge/meta jumlah file berubah hadir bila sesi punya perubahan
- [x] Panel menampilkan daftar file dari `GET /api/diff`: status added/modified/deleted, ringkasan +/−, patch yang bisa di-expand per berkas (`CodeBlock`)
- [x] Refresh manual panel, tutup panel, dan keadaan kosong ("tidak ada perubahan") memakai `EmptyState` bawaan
- [x] Panel bisa dibuka/ditutup tanpa kehilangan posisi thread dan tanpa memicu ulang sesi

### Revert

- [x] Tombol Revert di tiap pesan user: stage via `/api/revert/stage`, prompt pesan itu kembali ke composer, bar status staged tampil (`Banner`)
- [x] Commit revert (`/api/revert/commit`) mengunci rollback; Batalkan (`/api/revert/clear`) memulihkan file + percakapan
- [x] Mengirim prompt baru saat staged mengunci rollback (perilaku lama)
- [x] State staged dipulihkan dari server saat sesi dibuka/reload (sinkron dari data sesi), bukan dari memori lokal
- [x] Kasus folder non-Git: error server ditampilkan apa adanya dengan penjelasan langkah berikutnya

### Antrean inbox

- [x] Kirim pesan saat run berjalan: pesan masuk antrean, tampil sebagai chip "Antre" di atas composer dengan tombol batal (`/api/inbox/cancel`)
- [x] Daftar inbox dimuat dari `GET /api/inbox` saat sesi dibuka dan diperbarui oleh event terkait
- [x] Saat item terkirim: chip hilang, pesan muncul sebagai bubble user biasa di thread (ID antrean melekat ke bubble yang benar, termasuk untuk pesan yang sempat reload)
- [x] Pembatalan menghapus chip dan memberitahu server; composer kembali bisa dipakai normal
- [x] Stop di tengah run: perilaku antrean setelah abort mengikuti server (pesan antrean tidak terkirim diam-diam tanpa jejak)

### Verifikasi kasus tepi

- [x] Stage revert → reload halaman → state staged masih benar dan bisa di-commit/dibatalkan
- [x] Kirim antrean → pindah sesi lain → kembali → chip antrean sesi asal tetap benar
- [x] Buka panel Changes pada sesi tanpa perubahan dan pada sesi dengan banyak berkas berubah

## Definition of Done

- [x] Semua skenario di atas lolos melawan API yang sama, tanpa perubahan kontrak
- [x] Tidak ada state revert/antrean yang hanya hidup di memori lokal — reload selalu sinkron ke server
- [x] Panel Changes, bar revert, dan chip antrean semuanya memakai komponen Astryx bawaan (tanpa styling custom yang mengarang ulang)

## Catatan / risiko

- Urutan pengerjaan disarankan: antrean (menyatu dengan composer milestone 3–4) → Changes → revert (paling banyak kasus tepi).
- Jangan ubah semantik stage/commit/clear di server; bila UI React menemukan ketidakjelasan semantiknya, selesaikan dengan membaca `server.ts`, bukan menebak.

## Catatan eksekusi (2026-12-12)

- **Struktur**: `api.ts` ditambah tipe `DiffFile`/`StagedRevert` (field `revert` pada `SessionSummary` kini bertipe, bukan `unknown`) dan klien `fetchDiff`/`stageRevert`/`clearRevert`/`commitRevert`/`cancelInbox`. State inbox + staged revert hidup di hook `useThread` (`Thread.tsx`) bersama riwayat: `inboxItems` (ternormalisasi `{id, text, files}`), `stagedRevert`, daftar `userMessageIDs` untuk rentang diff. Event `session.inbox.*` dan `session.revert.*` ditangani segera di routing SSE (tidak ditahan selama muat riwayat); `setBusy(false)` me-refresh inbox dari server. `entriesFromHistory` menerima messageID staged dan **memotong riwayat di pesan target** selama staged (perilaku lama). `Composer.tsx`: chip antrean, kunci revert sebelum kirim, injeksi draft. `App.tsx`: tombol Changes + panel + bar revert + sinkronisasi. `app/server.ts` dan `app/public/index.html` tidak disentuh.
- **Panel Changes** (`App.tsx`): tombol TopNav aktif bila sesi ada dan tidak busy, `endContent` berisi `Badge` ringkasan `n · +a −d`. Panel memakai `Drawer` non-modal (`hasScrim={false}`, kanan, lebar 460) dengan `DrawerHeader` (judul, subjudul ringkasan, tombol **Muat ulang**, tombol tutup bawaan) — halaman belakang tetap interaktif sehingga posisi thread tidak berubah dan sesi tidak dimuat ulang saat buka/tutup. Baris berkas = `Collapsible` dengan `Badge` status A/M/D (success/warning/error), path, `+a −d` (+ catatan "(patch dipotong)"), isi patch `CodeBlock` `language="diff"` dipotong 50.000 karakter seperti lama. Keadaan kosong memakai `EmptyState` ("Tidak ada perubahan"); gagal fetch menampilkan `Banner` error di panel dan data lama dipertahankan. `refreshDiff` dipicu saat panel dibuka, Muat ulang manual, riwayat selesai dimuat, run selesai (busy→idle), staged berubah, dan daftar pesan user berubah — selalu dilewati saat busy (perilaku lama).
- **Deviasi rentang diff**: kode lama hanya mengirim `from` (pesan user pertama) dengan komentar "pertama → terakhir", tetapi terverifikasi live SDK mengembalikan **satu turn saja** untuk parameter tunggal (`from` saja = turn pesan itu; tanpa parameter = turn terakhir). Di React rentang non-staged = `from` pesan user pertama → `to` pesan user terakhir; selama staged tetap `from` pertama → `to` user sebelum target (target jadi pesan pertama → diff kosong), sama seperti cabang staged lama.
- **Revert**: tombol "↩ Revert ke sebelum pesan ini" di bawah bubble user (reveal hover/fokus pola resmi `useContainerReveal`; hanya untuk bubble terkonfirmasi; nonaktif saat busy/staged; loading saat stage). Stage = `POST /api/revert/stage {files:true}` → bar `Banner` warning "Rollback sementara" di footer (di atas composer, selalu terlihat) berisi ringkasan file + tombol **Commit revert**/**Batalkan**; prompt pesan target dikembalikan ke composer hanya bila composer kosong lalu difokuskan (efek `draftCommand` di Composer). Commit = `POST /api/revert/commit` lalu riwayat dimuat ulang (potongan kini permanen di server) + banner "Revert diterapkan." Clear = `POST /api/revert/clear`, mengosongkan draft composer hanya bila isinya masih teks staged yang sama, banner "Revert dibatalkan — keadaan sebelum revert dipulihkan.", riwayat pulih penuh. **Kirim saat staged mengunci dulu**: composer memanggil `commitStagedRevertCore` sebelum `POST /api/prompt`; gagal → error composer "Gagal mengunci revert sebelum mengirim: …" dan draft/lampiran dipulihkan (tidak melanjutkan kirim). State staged selalu disinkronkan dari server — effect `syncStagedFromSession` membaca `SessionSummary.revert` setiap daftar sesi berubah, ditambah event SSE `session.revert.staged/cleared/committed` (termasuk dari tab lain); perubahan target memuat ulang riwayat agar potongan benar. Folder non-Git: kegagalan stage menampilkan error server apa adanya, ditambah penjelasan Git bila teks error menyebut git; catatan "Diff & revert file hanya berfungsi di folder Git repository." permanen di panel Changes.
- **Antrean**: kirim saat busy membuat chip di atas composer — `Badge` "Antre" + `Token` per item (label teks pesan, fallback daftar lampiran seperti lama; tombol × bawaan Token membatalkan). Alur: respons `POST /api/prompt` (delivery queue) langsung meng-upsert chip dari `inboxID` + metadata lampiran, lalu daftar disegarkan dari `GET /api/inbox`; event `session.inbox.enqueued/cancelled` memperbarui daftar (termasuk dari tab lain); daftar juga dimuat bersama riwayat saat sesi dibuka dan disegarkan setiap run selesai. Batal = `POST /api/inbox/cancel` lalu chip dihapus (gagal → banner, chip tetap). Delivered = chip dihapus dan riwayat dimuat ulang sehingga pesan tampil sebagai bubble user biasa dengan ID/ lampiran persis server (bukan bubble lokal tempelan). **Stop saat antrean ada**: perilaku mengikuti server — terverifikasi live server membuang item inbox saat interrupt (inbox kosong, tidak ada bubble, tidak terkirim diam-diam); chip hilang lewat refresh daftar, sama seperti UI lama.
- **Verifikasi yang dijalankan** (browser nyata origin Vite 5173 + build produksi 3100, backend 3000 yang sama):
  - `bun run build` hijau (setelah perbaikan rentang diff + satu fix balapan); `astryx doctor --built dist` lolos tanpa fail. Self-check: tidak ada `<div>`/hex/`style` inline di file baru/diubah (hanya dua `<span>` pola reveal resmi yang sudah ada sejak milestone 2).
  - Sesi uji sekali-pakai di Default workspace (repo Git): P1 membuat `m5-a.txt`, P2 membuat `m5-b.txt` — badge Changes langsung terisi lalu panel menampilkan **2 file · +2 −0**, patch ter-expand rapi di `CodeBlock`; tutup/buka panel tanpa kehilangan thread; **Muat ulang** manual bekerja.
  - Revert P2: bar tampil ("1 file dikembalikan (+0 −1 dibatalkan)"), file B terhapus di disk, riwayat terpotong di P1, prompt P2 kembali ke composer, badge menyempit ke 1 file. **Reload** → bar + potongan tetap (dari ringkasan sesi server). **Batalkan** → file B + riwayat pulih, draft ikut bersih, banner sukses. Stage lagi → **kirim prompt staged** → bar hilang seketika, revert terkunci di server (`revert` null), file B dibuat ulang oleh run baru.
  - Antrean: run `Start-Sleep 45` + file C; Q1 antre → chip tampil dan tercatat di `GET /api/inbox` (`delivery:"queue"`) → **batal** via × → chip + server kosong, run tetap jalan. Q2 antre → **pindah ke sesi Greeting** (bar staged Greeting yang memang tertinggal di server tampil benar, thread terpotong, panel Changes-nya `EmptyState` — tidak disentuh commit/clear-nya) → kembali ke sesi uji: chip Q2 tetap benar dari server → run selesai, Q2 delivered jadi bubble normal dan dijawab; **reload** → bubble antrean tetap tepat satu. Uji Stop: antre Q3 saat sleep berjalan → **Stop** → server membuang Q3 (tidak ada di riwayat), chip hilang, inbox kosong.
  - Build produksi di port 3100 (backend kedua) termuat tanpa error konsol.
  - Pembersihan: sesi uji dihapus (jumlah sesi kembali 6), file `m5-a.txt`/`m5-b.txt`/`m5-c.txt` dihapus dari `app/workspace`, tab verifikasi dan server uji (3100/5173) dimatikan; sesi "Greeting" milik pengguna beserta staged revert-nya tidak diubah (messageID revert sama sebelum/sesudah).
- **Catatan jujur**: `CodeBlock language="diff"` tampil mono polos (tidak mewarnai baris +/− seperti CSS lama) — patch tetap terbaca penuh, pewarnaan per baris sengaja tidak diporting karena akan butuh styling custom. Perilaku server saat Stop (item antrean dibuang tanpa jejak di riwayat) adalah semantik server yang sama dengan UI lama; UI mengikutinya lewat refresh daftar, bukan menambal dari memori lokal.
- Bundle JS ~1,49 MB (gzip ~478 kB) setelah Drawer/Collapsible/CodeBlock masuk (warning ukuran Vite saja; code-splitting tetap milestone 6).
