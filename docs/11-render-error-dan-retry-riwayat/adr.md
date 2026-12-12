# ADR-011 — Error run dan retry provider dirender dari riwayat/stream

- Status: Diusulkan — 2026-12-12
- Milestone: 11 — Render error dan retry riwayat
- Task: [task.md](task.md)
- Prasyarat urutan: milestone 9 selesai — `entriesFromHistory` sudah diekstrak sebagai fungsi murni dan teruji di sana; milestone ini menambah perilaku render di atasnya, bukan mengekstrak ulang.
- Asal: pecahan dari ADR-008 lama "Stabilitas stream dan riwayat" (isu audit 4–15) yang dipecah menjadi milestone 8–12 sebelum commit baseline. Keputusan di dokumen ini adalah dua butir keputusan 5 dari ADR lama, ditambah tugas C-3 lama (ukur payload riwayat), tanpa perubahan substansi.

## Konteks

Dua jalur render di `Thread.tsx` yang hilang:

1. **`msg.error` pada riwayat diabaikan** (`Thread.tsx:302–362`, tipe `SessionMessage.error` di `api.ts`). Entry live `session.execution.failed` hanya ada selama stream; setelah reload halaman, run yang gagal tampil tanpa error sama sekali — atau, bila kelak ditambah polos, berisiko dobel dengan entry live saat replay.
2. **Event retry provider tidak dirender** (`Thread.tsx:1039`). Saat provider mencoba ulang, layar tampak diam padahal run sedang menunggu — pengguna tidak bisa membedakan "sedang retry" dari "macet".

Terkait keduanya: reload mengambil seluruh riwayat termasuk lampiran base64 sampai ±15 MB/file. Sebelum mempertimbangkan pemuatan bertahap, ukurannya perlu diketahui — dan bentuk event retry yang sebenarnya harus ditangkap dari bukti, bukan ditebak dari nama field.

## Keputusan

1. **`msg.error` riwayat dirender sebagai entry error berkunci stabil** (ADR lama keputusan 5). Untuk pesan assistant dengan `msg.error`, `entriesFromHistory` menambahkan entry error dengan key `error:<msg.id>` setelah part-nya. Entry live `execution.failed` memakai key stabil dari `data.messageID` bila ada, supaya replay setelah reload tidak menggandakan error yang sama.
2. **Status retry provider adalah baris status sesaat, bukan entry permanen** (ADR lama keputusan 5). Render sebagai baris status ("Mencoba ulang ke-N: <message>") di dekat area busy, dibersihkan oleh event teks/tool berikutnya dan oleh `execution.succeeded/failed/idle`. Bentuk event sebenarnya ditangkap dulu dari log server / definisi tipe event SDK sebelum menulis kode render.
3. **Payload riwayat diukur sebelum dioptimasi** (tugas C-3 lama). Ukur payload `GET /api/messages` untuk sesi berlampiran besar dan periksa opsi limit/cursor di SDK `message.list`; hanya bila didukung dan ukurannya nyata, implementasikan pemuatan bertahap. Bila tidak didukung, tutup dengan catatan keterbatasan terukur — bukan refactor berspekulasi.

## Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Pagination/pemuatan bertahap riwayat sekarang | Optimasi untuk skala yang belum terbukti dan SDK-nya belum tentu mendukung. Ukur dulu (keputusan 3), baru eskalasi bila angka menuntut. |
| Menebak bentuk event retry dari nama field | Field yang salah = fitur tidak pernah tampil atau crash saat event tak terduga tiba. Bukti dari satu event asli / tipe SDK dulu. |

## Konsekuensi

- (+) Run yang gagal tetap menampilkan errornya setelah reload, sekali dan di tempat yang sama.
- (+) Retry provider terlihat sebagai status sesaat, sehingga run yang menunggu bisa dibedakan dari run yang macet.
- (−) Ukuran payload riwayat berat tetap ada bila SDK tidak mendukung limit/cursor; diterima sebagai keterbatasan terukur, bukan diselesaikan di milestone ini.

## Keputusan terbuka

1. **Pagination riwayat pesan** — bila pengukuran task 3 menunjukkan payload nyata besar dan SDK mendukung limit/cursor, pemuatan bertahap menjadi kandidat milestone lanjutan; bila tidak mendukung, diterima dan dicatat sebagai keterbatasan terukur.
