# Dikstra Web — Frontend React + Astryx

Folder ini satu-satunya frontend Dikstra (Vite + React 19 + TypeScript + Astryx `theme-neutral` bawaan, tanpa custom theme/token override). Riwayat migrasinya: `docs/` di root workspace (milestone 1–6; cutover selesai di milestone 6 — UI vanilla lama sudah dihapus dari working tree, versi terakhirnya hanya ada di penanda rollback Git pra-cutover).

Versi Astryx di-pin exact di `package.json` (core, theme-neutral, CLI: `0.7.23`; `@stylexjs/stylex`: `0.19.2`) dan terkunci di `package-lock.json`. Jangan longgarkan jadi `^`/`~` — Astryx masih Beta, upgrade dilakukan sadar per versi (lihat `docs/06-hardening-dan-cutover/`). Folder ini diinstall/dikunci pakai npm (bukan Bun) — lihat catatan di bawah; backend di `app/` tetap Bun seperti semula.

## Menjalankan

Butuh dua terminal: backend Bun (port `3000`) dan Vite dev server (port `5173`, proxy `/api/*` termasuk SSE `/api/events` ke Bun).

Terminal 1 — backend (dari `app/`):

```powershell
bun run dev      # bun run --watch server.ts
```

Terminal 2 — frontend dev (dari `app/web/`):

```powershell
npm install      # JANGAN bun install di Windows ARM64: binding Rolldown-nya salah arsitektur (x64), vite build gagal. npm memasang yang arm64 dengan benar.
bun run dev      # vite (npm run dev juga bisa)
```

Buka `http://localhost:5173` untuk UI baru saat dev. Request API lewat proxy Vite.

## Build produksi

Dari `app/web/`:

```powershell
bun run build    # tsc + vite build -> app/web/dist/
```

Lalu dari `app/`:

```powershell
bun run start    # bun run server.ts, port 3000
```

`server.ts` menyajikan `app/web/dist/` (index + aset) sebagai satu-satunya frontend. Bila `dist/` belum ada, root membalas 404 berisi arahan menjalankan build — tidak ada lagi UI fallback. Perilaku backend dan semua route `/api/*` tidak berubah.

## CLI Astryx

```powershell
bun run astryx --help
bun run astryx component Button
bun run astryx doctor
```

`AGENTS.md` di folder ini berisi panduan Astryx hasil `astryx init` — baca sebelum menambah komponen. Setup styling/tema yang berlaku: `reset.css` + `astryx.css` di `src/main.tsx`, theme dari module generated `src/astryx-themes.ts` (hasil `astryx theme add neutral`; jangan edit manual, regenerate lewat CLI).
