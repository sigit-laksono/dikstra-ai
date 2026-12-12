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

- [x] `entriesFromHistory`: untuk pesan assistant dengan `msg.error`, tambahkan entry error dengan key stabil `error:<msg.id>` setelah part-nya.
- [x] Entry live `session.execution.failed` (baris 937) memakai key stabil dari `data.messageID` bila ada, supaya replay setelah reload tidak menggandakan error yang sama.
- [x] Verifikasi: picu run gagal, reload → error tetap tampil sekali di tempat yang sama.

### Task 2 — Isu 13: status retry provider (`Thread.tsx:1039`)

- [x] Tangkap dulu bentuk event retry yang sebenarnya (log satu event dari server saat provider retry / dari definisi tipe event SDK) — jangan menebak nama field. Catat bentuknya di Catatan eksekusi.
- [x] Render sebagai baris status sesaat ("Mencoba ulang ke-N: <message>") di dekat area busy; bersihkan pada event teks/tool berikutnya dan pada `execution.succeeded/failed/idle`.
- [x] Verifikasi manual sebisa mungkin; bila retry provider tidak bisa dipicu lokal, verifikasi lewat injeksi event di uji unit.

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

**2026-12-12 — Task 1 (isu 12) selesai, dengan penyesuaian strategi key dari bukti runtime.** Probe bentuk event di SDK terpasang 2.5.1: skema `Execution.Failed` di `@opencode/schema` adalah `{...Base, error}` dengan `Base = {sessionID}` — payload `session.execution.failed` runtime **tidak membawa `messageID`/`assistantMessageID`** sama sekali, jadi bullet “dari `data.messageID` bila ada” tidak bisa dipakai apa adanya. Strategi penggantinya: klien melacak `assistantMessageID` dari event teks/reasoning run yang sedang berjalan (`currentAssistantRef` di `useThread`, dibersihkan pada `execution.started/succeeded/interrupted`, `session.idle`/status idle, dan ganti sesi) dan entry live memakai key `error:<assistantID>` yang sama dengan key riwayat; pembersihan ref untuk `failed` sengaja di `applyEntryEvent` (bukan `handleEvent`) supaya replay event yang ditahan pasca-snapshot tetap menurunkan ID dari event teks yang diputar lebih dulu. Bila run gagal sebelum part pertama (ref kosong), dipakai fallback sekuens lama plus guard teks identik agar replay tidak menggandakan. Sisi riwayat murni: `entriesFromHistory` menambah entry `error:<msg.id>` setelah part pesan assistant ber-`msg.error` (`errorToText` yang sudah ada menangani bentuk `SessionStructuredError` SDK). Verifikasi unit/hook (ruang lingkup jujur seperti M9–M10 — pemicuan gagal provider nyata di browser tidak dijalankan di sesi ini): (1) `Thread.test.ts` — urutan key `[msg:u1, a1:0, error:a1, error:a2, a3:0]`, pesan tanpa part tetap ber-error, pesan sukses tanpa entry error; (2) hook live — `execution.failed` setelah teks memakai `error:ma1`, lalu reload via reconnect dengan snapshot ber-error tetap tepat satu entry di posisi setelah teksnya; (3) hook replay — teks + failed yang ditahan selama muat diterapkan atas snapshot ber-error tanpa dobel; (4) hook fallback — failed tanpa part tampil sekali dengan key sekuens dan event identik kedua tidak menggandakan. Suite total 26/26 hijau.

**2026-12-12 — Task 2 (isu 13) selesai; bentuk event dari bukti situs emisi SDK, bukan tebakan.** Bentuk yang terbukti: `session.retry.scheduled` dengan `data {sessionID, assistantMessageID, attempt, at, error}` — situs emisinya ditemukan di runner retry `@opencode/core` terpasang (`src/session/runner/retry.ts`: `bus.publish(RetryScheduled, {sessionID, assistantMessageID, attempt, at, error})` tepat sebelum `Effect.sleep` selama delay), dan cocok dengan tipe `SessionRetryScheduled` di client SDK. Bentuk kedua, varian `retry` pada `data.status` di event `session.status` (`{type:"retry", attempt, message, action?, next}` dari `@opencode/schema/session-status-event`), bentuknya terdokumentasi di tipe tetapi **situs emisinya tidak ditemukan** di dist JS core/server/client terpasang — cabang ini ditangani defensif di handler `session.status` yang memang sudah ada (sebelumnya hanya `busy`/`idle`), dicatat apa adanya di sini. Render: state sesaat `retryStatus {attempt, message}` di `useThread` (bukan entry daftar), ditampilkan `ThreadView` sebagai baris `Text` supporting di bawah daftar pesan — “Mencoba ulang ke-N: <message>” (sufiks pesan hilang bila kosong). Retry dianggap busy (run sedang menunggu). Pembersihan: event `session.text.*`/`session.tool.*` berikutnya di `applyEntryEvent` (reasoning ikut dibersihkan karena delta-nya juga tanda provider sudah merespons — dicatat sebagai perluasan sadar dari bunyi task), transisi `session.status` busy/idle, `execution.started/succeeded/failed/interrupted`, `session.idle`, dan ganti sesi; filter sesi lain M9 tetap berlaku sebelum semua jalur ini. Verifikasi: retry provider nyata tidak bisa dipicu andal secara lokal, jadi lewat injeksi unit hook sesuai fallback task — `session.retry.scheduled` tampil + busy + bukan entry error, bersih oleh teks, oleh tool, oleh terminal; varian `session.status` tampil dan bersih oleh busy/idle; retry sesi lain tidak bocor dan ganti sesi membersihkan. Suite 29/29 hijau, `bun run build` hijau, `astryx doctor --built dist` 0 fail (26 pass, 1 warn lingkungan lama), lint hanya dua warning `only-export-components` pre-existing di `Thread.tsx`.
