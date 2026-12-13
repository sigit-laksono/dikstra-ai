# ADR-015 — Picker mode fase 1: Read Only (default sesi baru) & Full Access, label di atas agent OpenCode apa adanya

- Status: Diterima — 2026-12-12 (dieksekusi 2026-12-12; lihat Catatan eksekusi di task.md)
- Milestone: 15 — Mode Read Only & Full Access (fase 1: label frontend)
- Task: [task.md](task.md)
- Prasyarat urutan: milestone 1–14 selesai. Keputusan terkait: ADR-007 (permissions ditentukan server, klien tidak boleh melonggarkannya), ADR-014 (form consent — beda mekanisme dari permission, tidak disentuh milestone ini).

## Konteks

Picker mode di composer Dikstra hari ini menampilkan nama agent mentah OpenCode: **Build** dan **Plan**. Dua istilah ini bahasa internal ekosistem coding-agent — buat pemakai umum ia tidak menjawab pertanyaan sebenarnya: *"agent ini boleh ngapain ke file dan komputer saya?"*

Diskusi 2026-12-12 berangkat dari referensi UI sejenis (dropdown tiga tingkat ala IDE: `Read Only`, `Workspace Write`, `Full access`, dengan ikon perisai dan centang pada pilihan aktif) dan menyimpulkan bertahap:

1. Mode yang mudah dipahami menang atas nama agent — label yang bicara akibat (boleh/tidak mengubah apa pun), bukan peran internal.
2. **Workspaces Write ditunda**: nilai tengah itu baru bermakna bila aturan shell-nya diputusin (shell itu satu action untuk semua perintah — tidak ada metadata yang membedakan perintah baca seperti `git status` dari perintah tulis/sistem seperti `rm`; mengklasifikasi dari teks perintah itu rapuh terhadap rantai perintah, alias, dan script). Tanpa keputusan itu, Workspace Write dan Full Access tidak bisa dibedakan secara jujur.
3. **Default sesi baru dibalik jadi Read Only**: Full Access berarti pengguna menerima semua konsekuensi (edit file dan menjalankan perintah apa pun tanpa ditanya), jadi harus dipilih secara sadar — bukan warisan diam-diam dari sesi sebelumnya.
4. Yang sudah ada di OpenCode: agent `plan` memang read-only untuk edit file proyek (plugin plan di core: `edit * → deny`, hanya folder plan OpenCode yang boleh ditulis; `question → allow`), dan agent `build` memang mirip full access (aturan dasar semua agent: `* → allow` dengan pengecualian baca file `.env` yang `ask`). Keduanya adalah agent `primary` bawaan, dan Dikstra memang sudah menyerahkannya lewat `agent.list` SDK.

## Keputusan

1. **Fase 1 = pemetaan label di frontend saja, mengikuti pola SDK apa adanya.** Picker mode menampilkan `plan` sebagai **Read Only** dan `build` sebagai **Full Access** (bahasa Inggris dipertahankan sesuai keputusan diskusi 2026-12-12). ID internal tetap `plan`/`build` di seluruh API, database, dan prompt — tidak ada perubahan server, endpoint baru, overlay permission, atau migrasi data. Agent primary lain dari config pengguna (bila ada) tetap tampil dengan nama SDK-nya tanpa pemetaan.
2. **Default sesi baru: Read Only.** Memuat halaman tanpa sesi, dan setiap transisi ke "Chat baru", picker mulai dari `plan`. Pilihan mode yang dipilih eksplisit sebelum pesan pertama sebuah sesi baru dihormati untuk sesi itu; chat baru berikutnya reset lagi ke Read Only. Konsekuensinya persistensi pilihan agent di `localStorage` (`dikstra.agent`) **dihapus**: pilihan lama memang tidak boleh mewariskan mode sesi baru. Model/variant tetap persisten seperti sebelumnya — keputusan ini hanya menyentuh agent.
3. **Sesi lama tidak berubah maknanya.** Mode yang tampil pada sesi aktif selalu diturunkan dari agent tersimpan sesi itu (`plan` → Read Only, `build` → Full Access) lewat sinkronisasi picker yang sudah ada. Ganti mode di tengah sesi tetap jalur lama: `POST /api/agent` → `switchAgent`, hanya saat tidak busy.
4. **Urutan dan ikon mengikuti referensi:** Read Only lebih dulu, Full Access kedua, agent lain sesudahnya; ikon perisai lokal (centang untuk Read Only, tanda seru untuk Full Access) di opsi dropdown dan di trigger picker. Deskripsi satu baris per mode berbahasa Inggris menyertai opsi (`plan`: eksplorasi/rencana tanpa edit file proyek; `build`: edit file dan jalankan perintah tanpa bertanya).
5. **Dua penyederhanaan label dicatat jujur, bukan disembunyikan:** (a) Read Only (= plan) masih mengizinkan shell menurut aturan dasar OpenCode dan masih boleh menulis folder plan OpenCode di luar workspace; (b) Full Access (= build) masih meminta approval untuk membaca `*.env`. Label fase 1 menjanjikan hal yang paling dipedulikan pengguna awam — *tidak mengutak-atik file proyek* lawan *bebas mengutak-atik* — bukan kesamaan harfiah dengan ruleset di bawahnya. Pengetatan harfiah (shell-deny di Read Only, mode tengah Workspace Write, endpoint mode untuk overlay di tengah sesi) adalah pekerjaan fase berikutnya yang diputusin lewat ADR baru setelah kebijakan shell-nya jelas.
6. **Tidak ada perubahan kontrak `/api/*` dan tidak ada perubahan `server.ts`.** Milestone ini frontend (`Composer.tsx`, `icons.tsx`) + test + dokumentasi saja.

## Alternatif yang ditolak

| Alternatif | Alasan ditolak |
|---|---|
| Tiga mode sekaligus (Read Only / Workspace Write / Full Access) | Workspace Write tidak bisa dibedakan dari Full Access tanpa keputusan kebijakan shell (ask vs allow vs allowlist perintah baca) — dan klasifikasi perintah shell per teks itu rapuh. Dua mode dulu; mode tengah disisipkan belakangan tanpa migrasi (enum lokal frontend). |
| Fase 1 sekalian harfiah: overlay server (shell deny di Read Only) + endpoint mode | Overlay hanya dipasang saat sesi lahir (`sessions.create`), sedangkan ganti agent di tengah sesi adalah jalur yang hidup hari ini — dua jalur itu akan berperilaku beda untuk sesi yang lahir Full Access lalu diganti ke Read Only. Membuat keduanya konsisten butuh verifikasi semantik `sessions.update({ permissions })` (mengganti vs menumpuk, ruleset kosong, urutan menang lawan saved-rule) — layak dikerjakan, tapi itu pekerjaan fase berikutnya, bukan tambalan untuk sekadar ganti label. |
| Mengganti nama agent di server/config (agent kustom bernama Read Only) | Membuat definisi agent sendiri berarti prompt, aturan, dan perilaku menyimpang dari bawaan SDK yang dipakai klien lain (TUI/Desktop membaca nama aslinya) dan menyentuh database sesi lama. Pemetaan tampilan di frontend mencapai tujuan yang sama tanpa divergensi. |
| Default tetap Full Access + persistensi pilihan seperti sekarang | Mewariskan mode paling permisif ke sesi baru secara diam-diam bertentangan dengan maksud default-aman yang diputusin di diskusi; pengguna harus memilih Full Access secara sadar per sesi baru. |
| Dialog konfirmasi khusus saat memilih Full Access | Gesekan ekstra yang belum tentu dibaca; ikon tanda seru + deskripsi opsi + pilihan eksplisit sudah merupakan sinyal persetujuan untuk fase 1. Boleh dikunjungi lagi bila perilaku nyata menunjukkannya perlu. |

## Konsekuensi

- (+) Pemakai awam langsung paham posisi sesi dari label picker: Read Only (aman, default) lawan Full Access (bebas, dipilih sadar). Istilah Build/Plan tidak lagi perlu dijelaskan.
- (+) Perubahan sekecil mungkin: satu pemetaan label + default + ikon di frontend. Perilaku agent, permission, dan sesi lama tidak berubah; risiko regresi terbatas pada permukaan picker.
- (+) Default sesi baru yang aman menutup kelas kecelakaan "sesi baru mewarisi mode bebas sesi lama" — sejalan dengan semangat ADR-007 (policy milik operator, bukan warisan diam-diam), tanpa menyentuh machinery server-nya.
- (−) Label tidak harfiah pada dua titik yang didokumentasikan di keputusan 5 — pengguna teknis yang membaca tool call shell di sesi Read Only akan melihat shell tetap jalan. Ini utang sadar fase 2, bukan pelanggaran diam-diam.
- (−) Friksi baru yang disengaja: pekerjaan edit pada sesi baru kini mensyaratkan satu geseran picker ke Full Access. Mitigasinya mode aktif selalu terlihat di composer, dan penolakan edit oleh Plan menjelaskan dirinya sendiri lewat pesan error tool.
- (−) Pilihan agent tidak lagi persisten antar-sesi — pengguna yang selalu bekerja Full Access menggeser picker tiap chat baru sampai fase berikutnya memutuskan kebijakan yang lebih baik.

## Keputusan terbuka

1. **Workspace Write**: aturan shell-nya (ask semua / allow / allowlist perintah baca), cakupan edit (hanya workspace vs external ask), dan apakah ia jadi default menggantikan Read Only — diputusin lewat ADR fase 2.
2. **Pengetatan harfiah Read Only**: shell deny dan edit deny total via overlay server, termasuk verifikasi semantik `sessions.update({ permissions })` untuk ganti mode di tengah sesi (mengganti vs menumpuk, ruleset kosong untuk Full Access, precedence lawan pengecualian folder plan dan saved `always`).
3. **Konfirmasi eksplisit Full Access**: apakah memilihnya perlu popover persetujuan terpisah, atau cukup label+ikon+deskripsi seperti fase 1 — diputusin dari perilaku nyata.
4. **Agent primary kustom pengguna** di luar build/plan tetap tampil nama SDK-nya; bila kelak ada agent kustom yang dominan dipakai, pemetaan labelnya diputusin tersendiri, bukan ditambah spekulatif sekarang.

## Bukti analisis (2026-12-12)

- Definisi bawaan di core terpasang: skema `Agent.Info.default` (`@opencode/schema` `agent.js`) memberi semua agent `* → allow` dengan `read *.env* → ask` (kecuali `*.env.example` allow) — inilah arti harfiah Full Access fase 1. Plugin `opencode.plan` (`src/plugin/plan.ts` di `@opencode/core`) menambah `question → allow`, `edit * → deny`, `edit <home>/.opencode/plan/* → allow`, plus instruksi selected/unselected — inilah arti harfiah Read Only fase 1.
- Picker Dikstra: `agentsList` dari `GET /api/agents` (server memfilter agent `primary` tak-tersembunyi dari `agent.list` SDK), fallback `build`/`plan` di `Composer.tsx`; pilihan persisten di `localStorage["dikstra.agent"]`; sinkronisasi dari `sessionAgent` ringkasan sesi; ganti di tengah sesi lewat `POST /api/agent` (`sessions.switchAgent`) hanya saat tidak busy; sesi baru dibuat dengan agent terpilih (`createSession`).
- Dukungan UI: opsi `Selector` Astryx 0.7.23 menerima `icon` dan `description` per opsi serta `startIcon` pada trigger; katalog ikon Astryx tidak berisi ikon perisai, sehingga dipakai komponen SVG lokal mengikuti pola `icons.tsx` yang sudah ada.
- SDK terpasang mengekspos `sessions.update({ permissions })` dan event `session.permissions` (client SDK generated) — dicatat sebagai bahan fase 2, sengaja tidak dipakai di fase 1.
