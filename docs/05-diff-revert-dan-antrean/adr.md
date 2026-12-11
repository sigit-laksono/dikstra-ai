# ADR-005 — Panel Changes, revert, dan antrean inbox sebagai fitur React di atas API yang sama

- Status: Diadopsi — 2026-12-11
- Milestone: 5 — Diff, revert, dan antrean

## Konteks

- Tiga fitur lanjutan di UI lama yang mengandalkan endpoint khusus:
  - **Session diff + revert**: tombol Changes membuka panel perubahan file satu sesi dari `GET /api/diff`; tombol Revert per pesan user melakukan stage/commit/clear lewat `/api/revert/stage|commit|clear`, dengan prompt kembali ke composer saat staged.
  - **Antrean saat busy**: pesan yang dikirim saat agent berjalan masuk inbox (`/api/inbox`, `/api/inbox/cancel`, `/api/inbox/delivery`) dan tampil sebagai chip "Antre" di atas composer sampai terkirim menjadi bubble user biasa.
- Ketiganya adalah stateful dan terikat waktu (staged revert bisa tertinggal saat reload; inbox bisa berubah karena event SSE) — pola yang di React harus digambar ulang sebagai state sinkron terhadap server, bukan DOM.

## Keputusan

1. Panel Changes memakai komponen panel/drawer bawaan Astryx (atau section collapsible di shell) dengan baris file collapsible; patch dirender dengan `CodeBlock`. Data dari `GET /api/diff` apa adanya.
2. Revert dipertahankan sebagai alur dua tahap persis seperti lama: stage langsung memutar balik file + percakapan secara sementara (prompt muncul kembali di composer), Commit menguncinya, Batalkan memulihkannya. Mengirim prompt baru saat staged mengunci rollback. Bar status revert memakai `Banner` bawaan.
3. Antrean inbox ditampilkan sebagai chip/status di atas composer memakai status bawaan `ChatComposer` bila memungkinkan; batal per item via `/api/inbox/cancel`. Saat item terkirim (event delivery / pesan muncul di history), chip digantikan bubble user biasa seperti perilaku lama.
4. State staged-revert dan inbox selalu disinkronkan dari server saat load sesi dan saat event terkait tiba — jangan mempercayai state lokal semata, agar reload tidak meninggalkan UI bohong.
5. Catatan lama tetap berlaku dan didokumentasikan di UI bila relevan: snapshot diff/revert OpenCode hanya berfungsi di folder Git repository.

## Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Memotong fitur diff/revert/antrean dari migrasi | Fitur-fitur ini sudah menjadi bagian dari cara kerja sehari-hari (terdokumentasi di README app); membuangnya adalah regresi produk. |
| Menyimpan state revert/antrean hanya di lokal | Reload akan menampilkan state yang salah; server adalah sumber kebenaran. |
| Modal terpisah untuk Changes | Panel samping/section lebih cocok untuk pekerjaan yang dibandingkan sambil melihat thread. |

## Konsekuensi

- (+) Panel dan bar status konsisten secara visual dengan sisa UI (komponen bawaan yang sama).
- (+) Sinkronisasi server-first menghilangkan kelas bug "UI menampilkan state basi setelah reload".
- (−) Interaksi tiga arah (thread × composer × server) membuat milestone ini padat kasus tepi: staged lalu kirim prompt, inbox deliver saat pindah sesi, revert setelah reload.
- (−) Panel Changes memakan slot shell yang disiapkan sejak milestone 2 — bentuk finalnya baru bisa dikunci di sini.

## Lanjutan

Detail eksekusi di [task.md](task.md). Milestone berikutnya: [Hardening dan cutover](../06-hardening-dan-cutover/adr.md).
