# Milestone 11 — Render error dan retry riwayat

- ADR: [adr.md](adr.md)
- Milestone sebelumnya: [10 — Composer dan file mention](../10-composer-dan-file-mention/task.md)
- Milestone berikutnya: [12 — Sesi arsip, workspace, dan request](../12-sesi-arsip-workspace-dan-request/task.md)
- Tujuan: riwayat menampilkan apa yang stream tampilkan — error run tidak hilang setelah reload (isu 12), retry provider terlihat sebagai status sesaat (isu 13) — dan berat payload riwayat terukur sebelum ada yang mengoptimalkannya secara berspekulasi (C-3 lama).

## Prasyarat

- Milestone 9 selesai (`entriesFromHistory` sudah diekstrak sebagai fungsi murni dan teruji di sana; milestone ini menambah perilaku render di atasnya dan tidak mengekstrak ulang).
- Fondasi Vitest dari milestone 9 tersedia untuk verifikasi injeksi event pada isu 13.

## Pola eksekusi

Error riwayat (task 1) murni di jalur render yang sudah ada. Retry (task 2) wajib dimulai dari bukti bentuk event, bukan tebakan. Pengukuran payload (task 3) penutup investigasi.

### Task 1 — Isu 12: error run di riwayat (`Thread.tsx:281`, `api.ts` `SessionMessage.error`)

- [ ] `entriesFromHistory`: untuk pesan assistant dengan `msg.error`, tambahkan entry error dengan key stabil `error:<msg.id>` setelah part-nya.
- [ ] Entry live `session.execution.failed` (baris 937) memakai key stabil dari `data.messageID` bila ada, supaya replay setelah reload tidak menggandakan error yang sama.
- [ ] Verifikasi: picu run gagal, reload → error tetap tampil sekali di tempat yang sama.

### Task 2 — Isu 13: status retry provider (`Thread.tsx:1039`)

- [ ] Tangkap dulu bentuk event retry yang sebenarnya (log satu event dari server saat provider retry / dari definisi tipe event SDK) — jangan menebak nama field. Catat bentuknya di Catatan eksekusi.
- [ ] Render sebagai baris status sesaat ("Mencoba ulang ke-N: <message>") di dekat area busy; bersihkan pada event teks/tool berikutnya dan pada `execution.succeeded/failed/idle`.
- [ ] Verifikasi manual sebisa mungkin; bila retry provider tidak bisa dipicu lokal, verifikasi lewat injeksi event di uji unit.

### Task 3 — Reload riwayat berat (C-3 lama)

- [ ] Ukur payload `GET /api/messages` untuk sesi dengan lampiran besar (catat angka di Catatan eksekusi).
- [ ] Periksa opsi limit/cursor di SDK `message.list`; hanya bila didukung dan ukurannya nyata, implementasikan pemuatan bertahap. Bila tidak didukung, tutup tugas ini dengan catatan keterbatasan terukur — bukan refactor berspekulasi.

## Definition of Done

- [ ] Isu 12 dan 13 terverifikasi per tugasnya: error run tampil sekali setelah reload; retry tampil sesaat lalu bersih oleh event berikutnya.
- [ ] Payload riwayat terukur dan tercatat; keputusan pagination dinyatakan eksplisit (implementasi bertahap, atau keterbatasan terukur) di Catatan eksekusi.
- [ ] `npm test` hijau (termasuk injeksi event retry bila dipakai); `bun run build` hijau; lint bersih di file yang disentuh.

## Catatan / risiko

- Risiko utama task 2 adalah menebak nama field event retry; bukti event asli / tipe SDK adalah langkah pertama yang wajib, bukan asumsi.
- Task 3 hanya investigasi: hasil ukur yang kecil atau SDK tanpa cursor adalah hasil yang sah dan menutup tugas, bukan alasan refactor pemuatan.

## Catatan eksekusi

_(Diisi selama eksekusi: bentuk event retry hasil tangkapan, angka ukur payload `GET /api/messages`, dukungan limit/cursor SDK, dan skenario yang lolos/gagal per tugas.)_
