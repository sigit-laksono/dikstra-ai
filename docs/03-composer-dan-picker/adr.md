# ADR-003 — Composer memakai suite ChatComposer Astryx, picker memakai Selector/DropdownMenu

- Status: Diadopsi — 2026-12-11
- Milestone: 3 — Composer dan picker

## Konteks

- Composer lama adalah komponen paling kaya fitur di UI sekarang: textarea auto-resize, tombol lampiran (klik, drag & drop, paste; maks 10 file @ 15 MB), chip lampiran, @mention file workspace dengan picker keyboard, picker agent (Build/Plan), model, dan variant/thinking, pill context-window dengan popover rincian, tombol Stop saat run berjalan, serta bar "chat baru akan dibuat di folder ini".
- Astryx menyediakan suite `Chat` yang dirancang untuk persis pola ini: `ChatComposer`, `ChatComposerInput` (token & trigger), `ChatSendButton`, status composer, `ChatPastedTextToken`, tokenized text untuk mention.
- Data picker berasal dari API yang sudah ada: `/api/agents`, `/api/models`, `/api/agent`, `/api/model`, `/api/context`, `/api/files`. Tidak ada perubahan kontrak API.

## Keputusan

1. Composer dibangun di atas `ChatComposer` + `ChatComposerInput` Astryx. Lampiran dan @mention file direpresentasikan sebagai **token** composer (bukan chip DOM manual seperti sekarang) — memakai mekanisme token/trigger bawaan.
2. Picker agent/model/variant memakai `Selector`/`DropdownMenu` bawaan dengan pencarian bila daftar model panjang. Mekanisme menu custom lama (open/close, klik luar, Escape) tidak di-porting.
3. Pill context-window memakai `Popover` bawaan dengan konten rincian dari `/api/context`; ring progres digambar ulang di dalam popover/pill memakai token warna Astryx.
4. State composer mengikuti status bawaan (`ChatComposerStatus`) untuk membedakan idle vs busy; pengiriman saat busy masuk antrean inbox (mekanisme penuhnya di milestone 5) dan tombol Stop mengirim `POST /api/abort`.
5. Batas lampiran (10 file, 15 MB/file) dan validasi server untuk @mention tetap ditegakkan di lapisan aplikasi/server seperti sekarang.
6. Perilaku keyboard dipertahankan: Enter kirim, Shift+Enter baris baru; navigasi picker @mention dengan ↑/↓ + Enter/Tab.

## Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Porting composer DOM lama apa adanya | Mengulang pekerjaan token/mention/paste/dictation yang sudah disediakan suite `Chat`. |
| `TextArea` + menu custom | Sama seperti di atas — suite `ChatComposer` adalah jalur resmi Astryx untuk pola ini. |
| Menyatu picker dengan TopNav | Keputusan lama menempatkan pemilih di toolbar composer; perilaku itu terbawa, hanya komponennya yang diganti. |

## Konsekuensi

- (+) Sebagian besar perilaku mikro composer (token rendering, paste sebagai token, trigger menu, keyboard) didapat dari library, bukan ditulis ulang.
- (+) Konsistensi visual composer dengan komponen Astryx lain terjaga otomatis.
- (−) API token/trigger `ChatComposerInput` harus dipelajari dari dokumentasi/CLI Astryx (`astryx component ChatComposerInput`) — ini titik belajar utama milestone ini.
- (−) Fitur bawaan yang tidak dibutuhkan (mis. dictation bila tidak dipakai) harus dipastikan tidak tampil; matikan lewat props resminya, bukan CSS hack.

## Lanjutan

Detail eksekusi di [task.md](task.md). Milestone berikutnya: [Thread dan streaming](../04-thread-dan-streaming/adr.md).
