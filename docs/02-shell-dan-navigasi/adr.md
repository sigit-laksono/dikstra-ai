# ADR-002 — Shell memakai AppShell/SideNav/TopNav bawaan Astryx

- Status: Diadopsi — 2026-12-11
- Milestone: 2 — Shell dan navigasi

## Konteks

- Kerangka UI sekarang (di `public/index.html`): rail kiri 248px berisi header, tombol "Chat baru", grup workspace, daftar session dengan aksi arsip/hapus, toggle arsip; kolom kanan berisi header (crumb + tombol Changes), thread, dan composer bawah.
- Semua interaksi shell itu murni mengonsumsi endpoint yang sudah ada: `/api/sessions`, `/api/session/archive`, `/api/session/delete`, `/api/workspaces`, `/api/workspaces/pick`.
- DESIGN.md lama (ukuran rail 248px, top bar 56px, dll.) sudah dihapus; tidak ada lagi kewajiban ukuran custom.

## Keputusan

1. Shell dibangun dari komponen bawaan Astryx: `AppShell` sebagai layout utama, `SideNav` untuk rail kiri, `TopNav` untuk header kolom kanan. Slot konten diisi area thread (milestone 4) dan composer (milestone 3).
2. Daftar session dan grup workspace memakai komponen navigasi/list bawaan (`NavItem`, `List`/`Item`, `Collapsible` untuk grup workspace yang bisa dilipat, `IconButton` untuk aksi arsip/hapus, `Badge`/`Token` bila perlu penanda).
3. Form tambah workspace memakai `TextInput` + `Button` bawaan, memakai API yang sama (`POST /api/workspaces`, `POST /api/workspaces/pick`).
4. Tidak ada styling custom di luar slot/layout yang memang disediakan komponen. Jika sesuatu tidak pas, terima default Astryx — jangan swizzle di milestone ini.
5. State shell disimpan di state React app (session aktif, daftar per workspace, workspace terpilih, daftar terarsip), dengan `localStorage` untuk session terakhir seperti perilaku lama.

## Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Porting CSS rail lama ke React | Mempertahankan visual lama padahal keputusan migrasi adalah memakai default Astryx. |
| Layout custom div/flex manual | Mengulang pekerjaan yang sudah disediakan `AppShell`/`SideNav`/`TopNav` (termasuk perilaku mobile/responsif). |
| Router multi-halaman | App ini satu layar kerja (shell + thread + composer); routing tidak menambah nilai di fase ini. |

## Konsekuensi

- (+) Perilaku responsif/mobile dan keyboard navigation untuk navigasi didapat dari komponen bawaan.
- (+) Logika data shell (fetch session/workspace) adalah porting lurus dari kode lama — risiko rendah, cocok sebagai milestone pertama setelah fondasi.
- (−) Tampilan rail/header akan terasa berbeda dari versi lama (lebih "Astryx"). Ini disengaja dan diterima.
- (−) Slot `AppShell` untuk panel kanan (Changes) perlu diputuskan bentuknya di milestone 5 — placeholder kosong dulu di milestone ini.

## Lanjutan

Detail eksekusi di [task.md](task.md). Milestone berikutnya: [Composer dan picker](../03-composer-dan-picker/adr.md).
