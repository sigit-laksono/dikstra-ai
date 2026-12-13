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
| 13 | Dua session berjalan bersamaan di background | [adr.md](13-dua-session-background/adr.md) | [task.md](13-dua-session-background/task.md) |
| 14 | Web search dan penanganan form | [adr.md](14-websearch-dan-form/adr.md) | [task.md](14-websearch-dan-form/task.md) |
| 15 | Mode Read Only & Full Access (fase 1: label) | [adr.md](15-readonly-fullaccess/adr.md) | [task.md](15-readonly-fullaccess/task.md) |
| 16 | Menu Pengaturan (fase 1) | [adr.md](16-menu-pengaturan/adr.md) | [task.md](16-menu-pengaturan/task.md) |
| 17 | Pengaturan Models (halaman Preferences, fase awal) | [adr.md](17-pengaturan-models/adr.md) | [task.md](17-pengaturan-models/task.md) |
| 18 | Providers & Models mengikuti SDK | [adr.md](18-providers-models-sdk/adr.md) | [task.md](18-providers-models-sdk/task.md) |

Status per 2026-12-12: **milestone 1–6 selesai**; milestone 7 sudah dikerjakan (guard CSRF + validasi path masuk di commit `8665412`; sisa keputusan default `DIKSTRA_ASK_SHELL` dan verifikasi UI penuh tercatat di catatan eksekusinya). Milestone 8 selesai (pump server pulih sendiri + validasi input), milestone 9 selesai (stream client dan riwayat), milestone 10 selesai (Composer satu instance, mention urutan teks, pencarian file async+cache, feedback gagal), milestone 11 selesai (render error riwayat, status retry provider sesaat, payload riwayat terukur tanpa pagination — cursor SDK didukung tetapi skala nyata belum menuntut), dan milestone 12 selesai (sesi arsip tampil benar + batas daftar 500/workspace tanpa irisan 100, hapus workspace dari UI, request daftar/diff ter-dedupe: buka sesi 1×`/api/diff`, satu gelombang `/api/sessions`). Dengan ini seluruh rangkaian milestone 1–12 selesai dan tidak ada milestone berikutnya yang direncanakan; pekerjaan lanjutan dibuka lewat ADR baru di folder milestone berikutnya. Milestone 13 dibuka lewat ADR-013 (dua session paralel di background, dilihat satu-satu via sidebar — opsi B yang dipilih pengguna) atas permintaan 2026-12-12; statusnya **dieksekusi dan selesai 2026-12-12** (gerbang verifikasi paralel lolos di server nyata; indikator sidebar per sesi menyusul di milestone yang sama — lihat Catatan eksekusi milestone 13). Milestone 14 dibuka lewat ADR-014 (websearch selalu gagal `Web search cancelled` karena dialog pemilihan provider berupa form tidak pernah ditangani frontend Dikstra; bukti durasi ±60 detik dari riwayat sesi) atas permintaan 2026-12-12; statusnya **dieksekusi sebagian 2026-12-12**: tahap 1 selesai dan terverifikasi (preset `"websearch.provider": "random"` di config global pengguna; `websearch` completed ±1 detik via Exa keyless tanpa dialog — lihat Catatan eksekusi milestone 14), sedangkan tahap 2 (permukaan form generik di Dikstra, termasuk tool `question`) adalah pekerjaan lanjutan yang disengaja. Milestone 15 dibuka lewat ADR-015 (picker mode fase 1: label ramah **Read Only**/**Full Access** di atas agent OpenCode `plan`/`build` apa adanya, default sesi baru Read Only, tanpa perubahan server) atas diskusi 2026-12-12; statusnya **dieksekusi dan selesai 2026-12-12** — pengetatan harfiah ruleset dan mode tengah Workspace Write adalah fase berikutnya lewat ADR baru. Milestone 16 dibuka lewat ADR-016 (menu Pengaturan fase 1 ramping — Tampilan, Model & Provider, Izin & Keamanan, Server — cakupan global saja, model default disimpan di store server sendiri `data/settings.json` dan `DIKSTRA_MODEL` dicabut, `DIKSTRA_ASK_SHELL` tetap saklar server read-only di UI; API tulis `config.*` SDK hanya mendukung `shell`/`agents.*.model`, field lain tidak disentuh fase ini) atas diskusi 2026-12-12; statusnya **dieksekusi dan selesai 2026-12-12** (spike SDK terverifikasi, panel Pengaturan empat bagian jalan di server+build baru — model default menu terbukti diterapkan ke sesi baru lalu dikosongkan lagi saat verifikasi, `DIKSTRA_MODEL` dicabut, izin shell tetap read-only; lihat Catatan eksekusi milestone 16). Milestone 17 dibuka lewat ADR-017 atas koreksi konsep pengguna 2026-12-12 (menu Pengaturan Drawer empat bagian milestone 16 disupersede: halaman penuh ala Preferences OpenCode Desktop dengan nav kiri, mulai simple dari Models saja; keputusan backend ADR-016 tetap berlaku) — statusnya **dieksekusi dan selesai 2026-12-12** (lihat Catatan eksekusi milestone 17). Milestone 18 dibuka lewat ADR-018 atas double-check SDK 2026-12-12 (halaman Providers per-connection integration/credential + connect API key, halaman Models ala desktop: title generation model via patch `agents.title.model` + visibility via config `disabled`, dan model default bermigrasi dari `data/settings.json` ke root `model` config global lewat writer JSONC aman — spike di salinan config asli membuktikan komentar utuh) — statusnya **dieksekusi dan selesai 2026-12-12** (lihat Catatan eksekusi milestone 18). Migrasi frontend tuntas — `bun run start` menyajikan build React + Astryx dari `app/web/dist/`; UI vanilla hanya tersimpan di penanda rollback Git pra-cutover (lihat catatan eksekusi milestone 6).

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
