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

Status per 2026-12-12: **milestone 1–6 selesai**. Migrasi frontend tuntas — `bun run start` menyajikan build React + Astryx dari `app/web/dist/`; UI vanilla hanya tersimpan di penanda rollback Git pra-cutover (lihat catatan eksekusi milestone 6).

## Prinsip yang berlaku di semua milestone

- `DESIGN.md` lama **dihapus** dan tidak lagi mengikat. Aturan visual mengikuti **bawaan Astryx** (theme-neutral), bukan token custom.
- Backend `app/server.ts` dan semua endpoint `/api/*` tidak ditulis ulang. Perubahan di server hanya soal static serving hasil build frontend.
- Cutover selesai di milestone 6: UI vanilla lama (`app/public/index.html`) dihapus dari working tree dan hanya hidup di penanda rollback Git pra-cutover. Folder `docs/` ini adalah rujukan sejarah migrasi; frontend produksi adalah build React + Astryx di `app/web/`.
- Versi Astryx di-pin exact (status Beta 0.7.x) — core, theme, CLI, dan StyleX mengikuti versi yang sama.
- Urutan milestone bersifat berurutan: milestone berikutnya baru mulai setelah Definition of Done milestone sebelumnya terpenuhi.

## Cara menambah milestone baru

1. Buat folder `docs/<nomor-dua-digit>-<slug-judul>/`.
2. Tulis `adr.md` (keputusan) sebelum implementasi.
3. Tulis `task.md` sebagai checklist yang dicentang selama eksekusi.
4. Tambahkan barisnya ke tabel di atas.
