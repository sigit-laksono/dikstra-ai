# Docs — Migrasi Frontend ke Astryx

Struktur dokumentasi per fase/milestone. Setiap folder milestone berisi:

- `adr.md` — Architecture Decision Record: konteks, keputusan, alternatif yang ditolak, konsekuensi.
- `task.md` — checklist eksekusi dan definisi selesai (Definition of Done) milestone tersebut.

## Milestone

| # | Milestone | ADR | Task |
|---|---|---|---|
| 1 | Fondasi Vite + React + Astryx | [adr.md](01-fondasi-vite-react-astryx/adr.md) | [task.md](01-fondasi-vite-react-astryx/task.md) |
| 2 | Shell dan navigasi | [adr.md](02-shell-dan-navigasi/adr.md) | [task.md](02-shell-dan-navigasi/task.md) |
| 3 | Composer dan picker | [adr.md](03-composer-dan-picker/adr.md) | [task.md](03-composer-dan-picker/task.md) |
| 4 | Thread dan streaming | [adr.md](04-thread-dan-streaming/adr.md) | [task.md](04-thread-dan-streaming/task.md) |
| 5 | Diff, revert, dan antrean | [adr.md](05-diff-revert-dan-antrean/adr.md) | [task.md](05-diff-revert-dan-antrean/task.md) |
| 6 | Hardening dan cutover | [adr.md](06-hardening-dan-cutover/adr.md) | [task.md](06-hardening-dan-cutover/task.md) |
| 7 | Hardening keamanan lokal | [adr.md](07-hardening-keamanan-lokal/adr.md) | [task.md](07-hardening-keamanan-lokal/task.md) |
| 8 | Pump server dan validasi input | [adr.md](08-pump-server-dan-validasi-input/adr.md) | [task.md](08-pump-server-dan-validasi-input/task.md) |
| 9 | Stream client dan riwayat | [adr.md](09-stream-client-dan-riwayat/adr.md) | [task.md](09-stream-client-dan-riwayat/task.md) |
| 10 | Composer dan file mention | [adr.md](10-composer-dan-file-mention/adr.md) | [task.md](10-composer-dan-file-mention/task.md) |
| 11 | Render error dan retry riwayat | [adr.md](11-render-error-dan-retry-riwayat/adr.md) | [task.md](11-render-error-dan-retry-riwayat/task.md) |
| 12 | Sesi arsip, workspace, dan request | [adr.md](12-sesi-arsip-workspace-dan-request/adr.md) | [task.md](12-sesi-arsip-workspace-dan-request/task.md) |

Status per 2026-12-12: **milestone 1–6 selesai**; milestone 7 sudah dikerjakan (guard CSRF + validasi path masuk di commit `8665412`; sisa keputusan default `DIKSTRA_ASK_SHELL` dan verifikasi UI penuh tercatat di catatan eksekusinya). Milestone 8 selesai (pump server pulih sendiri + validasi input), milestone 9 selesai (stream client dan riwayat), milestone 10 selesai (Composer satu instance, mention urutan teks, pencarian file async+cache, feedback gagal), milestone 11 selesai (render error riwayat, status retry provider sesaat, payload riwayat terukur tanpa pagination — cursor SDK didukung tetapi skala nyata belum menuntut), dan milestone 12 selesai (sesi arsip tampil benar + batas daftar 500/workspace tanpa irisan 100, hapus workspace dari UI, request daftar/diff ter-dedupe: buka sesi 1×`/api/diff`, satu gelombang `/api/sessions`). Dengan ini seluruh rangkaian milestone 1–12 selesai dan tidak ada milestone berikutnya yang direncanakan; pekerjaan lanjutan dibuka lewat ADR baru di folder milestone berikutnya. Migrasi frontend tuntas — `bun run start` menyajikan build React + Astryx dari `app/web/dist/`; UI vanilla hanya tersimpan di penanda rollback Git pra-cutover (lihat catatan eksekusi milestone 6).

## Prinsip yang berlaku di semua milestone

- `DESIGN.md` lama **dihapus** dan tidak lagi mengikat. Aturan visual mengikuti **bawaan Astryx** (theme-neutral), bukan token custom.
- Backend `app/server.ts` dan semua endpoint `/api/*` tidak ditulis ulang. Perubahan di server hanya soal static serving hasil build frontend — kecuali milestone 7 (hardening keamanan) dan 8–12 (pecahan stabilitas stream/riwayat), yang memang menyentuh `server.ts`/`useThread` tanpa mengubah kontrak endpoint lama untuk klien sah.
- Cutover selesai di milestone 6: UI vanilla lama (`app/public/index.html`) dihapus dari working tree dan hanya hidup di penanda rollback Git pra-cutover. Folder `docs/` ini adalah rujukan sejarah migrasi; frontend produksi adalah build React + Astryx di `app/web/`.
- Versi Astryx di-pin exact (status Beta 0.7.x) — core, theme, CLI, dan StyleX mengikuti versi yang sama.
- Urutan milestone bersifat berurutan: milestone berikutnya baru mulai setelah Definition of Done milestone sebelumnya terpenuhi.

## Cara menambah milestone baru

1. Buat folder `docs/<nomor-dua-digit>-<slug-judul>/`.
2. Tulis `adr.md` (keputusan) sebelum implementasi.
3. Tulis `task.md` sebagai checklist yang dicentang selama eksekusi.
4. Tambahkan barisnya ke tabel di atas.
