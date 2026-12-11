# Milestone 6 — Hardening dan cutover

- ADR: [adr.md](adr.md)
- Tujuan: membuktikan UI React + Astryx setara dengan UI lama pada build produksi, lalu menjadikannya satu-satunya frontend.

## Prasyarat

- Milestone 1–5 selesai dan Definition of Done masing-masing terpenuhi.

## Tugas

### Parity checklist (semua harus tercentang sebelum cutover)

- [ ] Chat streaming teks + tool call yang bisa di-expand (input/output/error/metadata/durasi) + blok thinking + tombol Stop
- [ ] Kartu approval once/always/reject, termasuk yang pending saat reload
- [ ] Riwayat setelah reload (session terakhir dari localStorage, render ulang dari `/api/messages`)
- [ ] Daftar session + chat baru + arsip/pulihkan + hapus dengan konfirmasi menyebut judul
- [ ] Composer: pilih agent (Build/Plan), model, variant — berlaku untuk sesi baru dan sesi aktif
- [ ] Markdown lengkap di balasan (heading, tabel, code fence, dst.)
- [ ] Antrean saat busy (chip Antre, batal, terkirim jadi bubble normal)
- [ ] Lampiran: klik/drag & drop/paste, batas 10 file @ 15 MB, chip + label/thumbnail di bubble (termasuk setelah reload)
- [ ] @mention file workspace dengan picker keyboard, validasi server (tolak di luar workspace)
- [ ] Context window: pill ring persen + popover rincian, refresh pada momen yang sama seperti lama
- [ ] Workspaces: tambah via path/dialog folder, grup per folder, chat baru di folder terpilih, @mention mengikuti workspace
- [ ] Panel Changes + revert dua tahap (stage/commit/cancel, prompt kembali ke composer)
- [ ] Banner reconnect saat SSE putus dan pemulihan langkah setelah tersambung

### Hardening

- [ ] Uji mode terang dan gelap (system) pada semua layar utama; tidak ada teks tak terbaca di mode mana pun
- [ ] Sapuan aksesibilitas: seluruh alur utama bisa dengan keyboard, fokus terlihat, `prefers-reduced-motion` dihormati komponen
- [ ] Uji responsif lebar kecil (navigasi terlipat, composer tetap bisa dipakai)
- [ ] Uji build produksi dari bersih: hapus `dist/`, `bun run build`, jalankan `bun run start`, semua alur utama jalan tanpa Vite dev server
- [ ] Periksa ukuran aset hasil build (`dist/`) dan pastikan tidak ada aset raksasa yang tidak disengaja; tidak ada request ke CDN eksternal
- [ ] Pastikan tidak ada flag fallback UI lama yang tertinggal di kode

### Cutover

- [ ] Buat penanda rollback (commit/penanda versi) terakhir yang masih berisi UI vanilla
- [ ] Hapus `app/public/index.html` dan cabang fallback-nya di `server.ts`; static serving hanya ke `app/web/dist/`
- [ ] Tulis ulang `app/README.md`: stack baru, cara jalan dev/prod, struktur folder, daftar fitur — hapus deskripsi implementasi vanilla lama
- [ ] Perbarui link/keterangan dokumentasi (folder `docs/` ini menjadi rujukan sejarah migrasi)
- [ ] Uji smoke test terakhir pada build produksi yang persis sama dengan yang akan dipakai sehari-hari
- [ ] Catat versi Astryx yang ter-pin di README dan tetapkan ritme pemeriksaan changelog berikutnya

## Definition of Done

- [ ] Parity checklist tercentang semua, diuji pada build produksi (bukan hanya Vite dev)
- [ ] UI vanilla hilang dari working tree; `bun run start` langsung menyajikan app React + Astryx
- [ ] `app/README.md` menggambarkan stack dan cara jalan baru secara akurat
- [ ] Penanda rollback tercatat dan bisa dipakai bila ditemukan regresi kritis pasca-cutover

## Catatan / risiko

- Jangan hapus UI lama sebelum smoke test produksi hijau. Urutan di atas sengaja menaruh penghapusan di akhir.
- Bila regresi kritis ditemukan setelah penanda rollback dibuat, rollback ke penanda tersebut lalu perbaiki di UI React — jangan menghidupkan kembali UI vanilla di working tree.
