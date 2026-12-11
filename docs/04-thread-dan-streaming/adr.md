# ADR-004 — Thread memakai komponen Chat/Markdown Astryx dengan state per-block untuk SSE

- Status: Diadopsi — 2026-12-11
- Milestone: 4 — Thread dan streaming

## Konteks

- Thread lama dibangun dengan mutasi DOM imperatif: blok teks, blok reasoning, dan baris tool dibuat/di-update per event SSE (`/api/events`) dengan penjadwalan render, expand/collapse manual, dan kartu permission inline.
- Astryx menyediakan komponen untuk pola ini: `ChatMessageList`, `ChatMessage`/`ChatMessageBubble`/`ChatMessageMetadata`, `ChatToolCalls`, `ChatSystemMessage`, `useChatStreamScroll`, ditambah `Markdown` dan `CodeBlock` bawaan (menggantikan parser Markdown manual ±140 baris di UI lama).
- Aturan lama yang mewajibkan "timeline, bukan gelembung chat" sudah dihapus bersama `DESIGN.md`; memakai komponen Chat bawaan diterima.

## Keputusan

1. Thread dirender dengan state React yang dinormalisasi per pesan dan per blok (teks, reasoning, tool call), diindeks berdasarkan ID dari event SDK. Pembaruan delta SSE hanya menyentuh blok terkait — daftar pesan tidak di-render ulang seluruhnya setiap token.
2. Render blok teks memakai `Markdown` Astryx; blok perintah/output memakai `CodeBlock`/`Code` bawaan. Parser Markdown manual tidak di-porting.
3. Tool call memakai `ChatToolCalls` bila polanya cocok; detail input/output/error/metadata dan durasi tampil dalam area yang bisa di-expand (`Collapsible`). Reasoning/thinking memakai blok collapsible yang live saat streaming lalu terlipat otomatis, seperti perilaku lama — reasoning kosong dari provider tidak ditampilkan.
4. Kartu approval permission tetap **inline di thread** (bukan modal), memakai `Card` + `Button` bawaan, untuk aksi `permission.asked` (once/always/reject) termasuk yang pending saat halaman di-reload.
5. Reconnect dan error memakai `ChatSystemMessage`/`Banner` bawaan; banner "terputus, menyambung ulang" tetap memuat janji bahwa langkah akan muncul kembali (event tersimpan di gateway/server).
6. Scrolling mengikuti hook resmi `useChatStreamScroll` (scroll anchoring saat stream), bukan deteksi posisi manual.
7. Riwayat setelah reload dipulihkan dari `GET /api/messages` (+ `/api/permissions` untuk kartu pending), dirender ulang dari data yang sama persis dengan streaming live.

## Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Porting mutasi DOM imperatif lama | Membatalkan manfaat React dan komponen Chat Astryx. |
| Satu state string raksasa untuk seluruh thread | Setiap delta akan me-render ulang seluruh thread — lambat dan boros untuk sesi panjang. |
| Tetap memakai parser Markdown manual | Astryx sudah menyediakan `Markdown`; memelihara dua parser tidak masuk akal. |
| Modal approval | Perilaku lama (dan konteks kerja agent) menuntut kartu inline di dalam run. |

## Konsekuensi

- (+) Perilaku mikro thread (metadata status, stream scroll, expand tool) sebagian besar dari library/database komponen.
- (+) Riwayat dan live streaming memakai jalur render yang sama — tidak ada dua implementasi seperti di kode lama.
- (−) Ini milestone tersulit: memetakan event SSE SDK ke update state per-block yang efisien, termasuk race antara history load dan event yang datang belakangan.
- (−) Penyesuaian performa perlu diuji dengan sesi panjang/transkrip besar, bukan hanya percakapan pendek.

## Lanjutan

Detail eksekusi di [task.md](task.md). Milestone berikutnya: [Diff, revert, dan antrean](../05-diff-revert-dan-antrean/adr.md).
