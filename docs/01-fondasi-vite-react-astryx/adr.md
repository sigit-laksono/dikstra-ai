# ADR-001 — Fondasi: Vite + React 19 + TypeScript + Astryx, backend Bun tetap

- Status: Diadopsi — 2026-12-11
- Milestone: 1 — Fondasi Vite + React + Astryx

## Konteks

- Frontend sekarang adalah satu file vanilla `app/public/index.html` (±3.800 baris: CSS + HTML + JS dalam satu IIFE), disajikan langsung oleh `Bun.serve` di `app/server.ts`.
- Targetnya migrasi ke design system Astryx (`@astryxdesign/core`), yang komponennya adalah komponen **React 19 + TypeScript** dengan styling StyleX yang sudah di-ship sebagai pre-built CSS/JS.
- Backend sudah rapi: `server.ts` (Bun + `@opencode/sdk` embedded) mengekspos `/api/*` dan SSE `/api/events`. Tidak ada alasan menulis ulangnya.

## Keputusan

1. Frontend baru dibuat sebagai app **Vite + React 19 + TypeScript** di `app/web/`, terpisah dari `app/public/index.html` lama.
2. Astryx dipasang dari npm dengan versi di-pin exact:
   - `@astryxdesign/core`, `@astryxdesign/theme-neutral`, `@stylexjs/stylex` (peer)
   - `@astryxdesign/cli` sebagai dev dependency pada versi yang sama dengan core
3. Setup Astryx mengikuti jalur resmi Vite: import CSS (fonts → reset → astryx.css → theme.css) dan `<Theme theme={neutralTheme} mode="system">`. **Tidak ada Vite plugin, PostCSS, atau Babel config tambahan.**
4. Theme yang dipakai adalah **theme-neutral bawaan** (Figtree, ikon Lucide). Tidak ada custom theme dan tidak ada token override — aturan visual lama (`DESIGN.md`) sudah dihapus dan digantikan default Astryx.
5. `astryx init` dijalankan sekali di awal proyek untuk menyimpan panduan Astryx ke `AGENTS.md`.
6. Alur dev: Vite dev server di depan, semua request `/api/*` (termasuk SSE `/api/events`) di-proxy ke Bun (`localhost:3000`). Alur prod: `bun run build` menghasilkan `app/web/dist/`, lalu `server.ts` menyajikan `dist/` secara statis; route `/api/*` tidak berubah.

## Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| CDN no-build (importmap esm.sh + htm di HTML lama) | Hanya cocok untuk spike/prototipe: ergonomi `htm` buruk untuk app sebesar ini, bergantung CDN eksternal, tanpa type-safety. |
| Next.js | Server sudah Bun + SDK embedded; SSR tidak memberi manfaat untuk app internal single-page seperti ini, dan menambah lapisan routing/server kedua. |
| Tetap vanilla + porting CSS Astryx | Komponen Astryx adalah komponen React — tidak bisa dipakai tanpa React. |
| Custom theme Astryx meniru `DESIGN.md` lama | Sudah diputuskan ditinggalkan; user memakai aturan bawaan repo. |

## Konsekuensi

- (+) Backend nyaris tidak tersentuh: perubahan di `server.ts` hanya pada static serving.
- (+) Setup Astryx kecil: pre-built CSS/JS, tanpa plugin build tambahan.
- (+) UI lama tetap jalan sebagai fallback selama migrasi (milestone 1–5), jadi tidak ada momen "app mati total".
- (−) Ada build step baru (`dev` dua proses: Bun + Vite) dan prasyarat Node ≥ 22.13 untuk CLI Astryx (mesin saat ini: Node v24, Bun 1.4.4 — aman).
- (−) Astryx masih Beta (0.7.x): versi wajib di-pin exact dan changelog dipantau; upgrade dilakukan sadar, bukan otomatis.

## Lanjutan

Detail eksekusi di [task.md](task.md). Milestone berikutnya: [Shell dan navigasi](../02-shell-dan-navigasi/adr.md).
