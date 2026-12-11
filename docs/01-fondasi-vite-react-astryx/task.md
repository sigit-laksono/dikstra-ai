# Milestone 1 — Fondasi Vite + React + Astryx

- ADR: [adr.md](adr.md)
- Tujuan: app Vite + React 19 + TS + Astryx jalan end-to-end (dev dan prod) di atas backend Bun yang sekarang, tanpa mengubah API.

## Prasyarat

- Node ≥ 22.13 dan Bun terpasang (terpenuhi di mesin saat ini).
- `app/server.ts` lama masih bisa dijalankan seperti biasa sebagai fallback.

## Tugas

- [x] Scaffold Vite + React + TypeScript di `app/web/`
- [x] Install pinned exact: `@astryxdesign/core`, `@astryxdesign/theme-neutral`, `@stylexjs/stylex`, `react`/`react-dom` ≥ 19; dev: `@astryxdesign/cli` (versi sama dengan core)
- [x] Jalankan `astryx init` sekali, commit panduan yang ditulisnya ke `AGENTS.md`/`CLAUDE.md`
- [x] Tambah 4 import CSS Astryx pada urutan yang benar (fonts theme-neutral → reset → astryx.css → theme.css)
- [x] Bungkus app dengan `<Theme theme={neutralTheme} mode="system">` di entry
- [x] Konfigurasi Vite: dev server frontend + proxy `/api/*` (termasuk `/api/events` untuk SSE) ke Bun `localhost:3000`
- [x] Halaman smoke-test minimal: satu `Button`/`Card` Astryx tampil benar di light dan dark (mode system)
- [x] Ubah `server.ts`: sajikan `app/web/dist/` (index + aset) bila build ada; pertahankan fallback ke `public/index.html` lama bila belum ada build; route `/api/*` tidak diubah
- [x] Dokumentasikan dua cara jalan di `app/web/README.md`: dev (Bun + Vite) dan prod (`bun run build` lalu `bun run start` di `app/`)
- [x] Pastikan `bun.lock`/`package-lock` mencatat versi exact (tidak ada `^`/`~` untuk paket Astryx)

## Definition of Done

- [x] `bun run build` di `app/web/` sukses tanpa error
- [x] Mode dev: Vite menyajikan UI baru, request `/api/sessions` dan SSE `/api/events` lewat proxy berhasil
- [x] Mode prod: `bun run start` di `app/` menyajikan hasil build dari `dist/`
- [x] UI lama masih bisa diakses sebagai fallback dan perilaku backend tidak berubah
- [x] Tidak ada custom theme/token override — murni default theme-neutral

## Catatan / risiko

- SSE lewat proxy Vite harus diverifikasi eksplisit (streaming, bukan buffering) — ini fondasi milestone 4.
- Jika `astryx init` menulis file yang bertabrakan dengan instruksi agen yang ada, gabungkan secara manual, jangan timpa membabi buta.

## Catatan eksekusi (2026-12-11)

- **Theme wiring mengikuti jalur resmi generated module** (bukan 4 import tulisan tangan): `astryx theme add neutral` menghasilkan `app/web/src/astryx-themes.ts` yang mengimpor `fonts.css` + `theme.css` dari `@astryxdesign/theme-neutral/built`, dan `main.tsx` mengimpor `reset.css` + `astryx.css` lalu `<Theme theme={themes[defaultThemeSlug]} mode="system">`. Tetap murni default neutral — tanpa custom theme/token, tanpa Vite plugin/PostCSS/Babel.
- **`astryx init` menulis `AGENTS.md` + `GEMINI.md` di `app/web/`** (tidak ada file agen yang tertimpa; belum di-commit karena folder kerja saat ini bukan git repository).
- **`app/web/` diinstall/dikunci pakai npm (`package-lock.json`), bukan Bun.** Di mesin ini (Windows ARM64), `bun install` memasang binding Rolldown `win32-x64` yang salah arsitektur sehingga `vite build` gagal `Cannot find native binding`; npm memasang `win32-arm64` dengan benar. `bun run build` / `bun run dev` tetap berfungsi di atas `node_modules` hasil npm. Backend `app/` tidak berubah — tetap Bun.
- **TypeScript scaffold (7.0.2 native) diganti pin `5.9.3`**: versi native-nya gagal resolve binding `win32-arm64` di mesin ini.
- Versi ter-pin: `@astryxdesign/core`/`theme-neutral`/`cli` `0.7.23`, `@stylexjs/stylex` `0.19.2`, `react`/`react-dom` `19.3.1`.
- Verifikasi yang dijalankan: `bun run build` hijau; `bun run astryx doctor --built dist` 26 pass / 0 fail / 1 warn (warn soal shim `astryx` di PATH — pemakaian lewat script `bun run astryx` tidak terpengaruh); instance prod test di port 3100 menyajikan `dist/index.html` + aset dan `/api/sessions` tetap 200; tanpa `dist/`, server yang sama jatuh ke UI vanilla lama (fallback terbukti); dev Vite di 5173 mem-proxy `/api/sessions` dan SSE `/api/events` secara streaming (`server.connected` + ping langsung sampai). Server lama di port 3000 yang sedang berjalan tidak disentuh — restart manual diperlukan untuk memuat kode `server.ts` baru.
