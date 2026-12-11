# Milestone 4 — Thread dan streaming

- ADR: [adr.md](adr.md)
- Tujuan: seluruh permukaan thread berfungsi di React berdasarkan event yang sama: pesan user/agent, streaming teks, reasoning, tool calls, kartu permission, error, dan reconnect — tanpa regresi dibanding UI lama.

## Prasyarat

- Milestone 1 selesai (proxy SSE terverifikasi). Milestone 2 dan 3 selesai disarankan.

## Tugas

### Fondasi state dan event

- [x] Tetapkan tipe data untuk message/block/tool call sesuai bentuk payload SDK dan endpoint `/api/messages`
- [x] Store/state thread per sesi aktif, terindeks ID pesan dan ID blok; daftar pesan terurut stabil
- [x] Langganan `EventSource("/api/events")` sekali per app, di-route ke updater block yang benar; cleanup saat sesi berganti/unmount
- [x] Mekanisme throttle render per blok (mis. `requestAnimationFrame`) meniru penjadwalan lama; tidak ada setState per-token mentah ke seluruh thread

### Render pesan

- [x] Muuat riwayat: `GET /api/messages`, `/api/permissions`, `/api/inbox`; render ulang pesan user (termasuk label/thumbnail lampiran), teks agent, reasoning, tool call, dan kartu permission pending
- [x] Pesan user sebagai bubble user biasa (termasuk yang tadinya dari antrean — ID antrean disambungkan di milestone 5)
- [x] Teks agent dirender dengan `Markdown` Astryx: heading, emphasis, list, tabel, blockquote, inline code, code fence — bandingkan dengan output parser lama untuk kasus umum
- [x] Blok reasoning: live saat streaming, otomatis collapse setelah selesai, tidak ditampilkan bila kosong; bisa di-expand untuk melihat isi
- [x] Baris tool call (`ChatToolCalls`/`Collapsible`): nama tool, detail perintah/berkas (mono), status berjalan/selesai/gagal, durasi; halaman detail memuat input, output, error, dan metadata yang bisa di-expand
- [x] Pesan error dari run tampil sebagai baris error yang menyebut apa yang gagal
- [x] Keadaan kosong (belum ada pesan) memakai `EmptyState` bawaan dengan satu aksi jelas

### Permission, reconnect, scroll

- [x] Kartu approval inline saat `permission.asked`: perintah persisnya terlihat; tombol once/always/reject mengirim `POST /api/permission`; kartu ter-resolve jelas setelah keputusan
- [x] Kartu permission yang masih pending saat reload tetap muncul dan bisa dijawab
- [x] Banner reconnect saat SSE putus ("Terputus. Menyambung ulang…"), hilang saat tersambung; langkah yang terlewat muncul kembali dari data server
- [x] Scroll mengikuti stream via `useChatStreamScroll`; tombol "lompat ke bawah" bila pengguna sedang membaca ke atas

### Verifikasi

- [x] Uji manual: prompt biasa; prompt yang memicu beberapa tool call; prompt yang meminta permission (termasuk env `DIKSTRA_ASK_SHELL=1`); reload di tengah sesi; putuskan koneksi sebentar lalu sambung ulang
- [x] Uji sesi panjang: thread tetap responsif saat streaming, tidak ada kedipan render ulang menyeluruh
- [x] Tidak ada parser Markdown manual yang terbawa; tidak ada mutasi DOM thread di luar komponen Astryx

## Definition of Done

- [x] Semua skenario uji manual di atas lolos melawan backend yang sama, tanpa perubahan kontrak API
- [x] Riwayat setelah reload identik secara isi dengan sebelum reload (pesan, tool, reasoning, permission pending)
- [x] Streaming token demi token terasa halus dan state composer (busy/stop) sinkron dengan status run
- [x] Keyboard: area thread yang bisa di-expand/di-klik bisa dioperasikan dengan keyboard, fokus terlihat

## Catatan / risiko

- Ini milestone berisiko tertinggi. Selesaikan satu jenis blok per iterasi (teks → tool → reasoning → permission) dan commit per jenis.
- Race condition yang harus diuji khusus: event SSE datang sebelum/selama `GET /api/messages` selesai — urutan akhir harus tetap benar dan tanpa duplikasi.

## Catatan eksekusi (2026-12-12)

- **Struktur**: komponen baru `app/web/src/Thread.tsx` berisi hook `useThread(sessionID, callbacks)` + `ThreadView`. Hook dipasang **sekali di `App`** — satu-satunya `EventSource("/api/events")` per app hidup di sana (langganan minimal di `Composer.tsx` milestone 3 dihapus; composer kini menerima `isBusy` dari App dan me-refresh context pada transisi busy→idle; `execution.failed` tidak lagi ditulis ke status composer, melainkan baris error di thread). `api.ts` diperluas dengan tipe `SessionMessage`/`MessagePart`/`ToolPartState`/`PermissionRequest`/`InboxItem` dan klien `fetchMessages`/`fetchPermissions`/`fetchInbox`/`replyPermission`. `app/server.ts` dan `app/public/index.html` tidak disentuh.
- **State per blok**: entry ternormalisasi (`user`/`text`/`reasoning`/`tool`/`error`/`permission`) terindeks key turunan ID SDK — teks `assistantMessageID:ordinal`, reasoning `R:…`, tool `tool:<callID>`, permission `perm:<requestID>` — sama seperti key map UI lama. Setiap event hanya mengganti objek entry terkait; render di-throttle `requestAnimationFrame` (satu flush per frame, meniru penjadwalan lama); blok teks/user/permission di-`memo` per entry sehingga delta satu blok tidak me-render ulang blok lain. Urutan daftar = urutan kedatangan event/history (stabil).
- **Race history vs SSE**: selama `GET /api/messages` berjalan, event blok untuk sesi itu **ditahan** (busy/list tetap diproses langsung) dan menandai dirty; fetch diulang sampai snapshot server bersih (maks 4×), lalu event yang ditahan diputar ulang dengan guard per blok (delta pada blok final dari history diabaikan, `text.ended`/`tool.*` menimpa nilai absolut, permission upsert by ID) — tanpa duplikasi dan tanpa teks dobel.
- **Render**: user = `ChatMessage`/`ChatMessageBubble` filled berisi lampiran (`Thumbnail` untuk gambar dari data base64 history, `Token` label untuk file/mention — mencerminkan `userMsgAttachMeta` lama) + `Markdown` compact + timestamp; assistant text = bubble `ghost` + `Markdown isStreaming` saat streaming; reasoning = `Collapsible` (live terbuka, otomatis terlipat saat `reasoning.ended`, kosong dibuang, label `Thinking • durasi`); tool berurutan dikelompokkan ke satu `ChatToolCalls` (nama, target ringkasan input, status, durasi, `resultDetail` berisi seksi Input/Output/Error/Metadata sebagai `CodeBlock` yang di-expand — sama dengan seksi detail lama, dipotong 30.000 karakter); error run = `ChatSystemMessage` "Terjadi kesalahan: …". Call `<div>`/hex/`style` inline: tidak ada (self-check grep bersih); parser Markdown manual lama tidak di-porting.
- **Permission**: kartu `Card` inline persis perilaku lama — detail `action + resources + message` dalam `CodeBlock` mono, tombol Setujui sekali (primary) / Selalu (secondary) / Tolak (destructive) mengirim `POST /api/permission`; selama mengirim tombol disabled + loading pada keputusan terpilih; event `permission.replied` mengubah judul jadi "Disetujui (once|always)" / "Ditolak", kartu muted, tombol nonaktif. Gagal kirim menampilkan error di kartu dan tombol aktif lagi. Pending saat reload dimuat dari `GET /api/permissions` dan tetap bisa dijawab — kartu yang **sudah resolved** tidak muncul lagi setelah reload, sama seperti UI lama (hanya pending yang disimpan server).
- **Reconnect**: `EventSource` native auto-reconnect; `onerror` menampilkan `Banner` warning "Terputus. Menyambung ulang…" + janji langkah akan muncul kembali, `onopen` setelah putus memuat ulang riwayat dari server. **Deviasi dari rencana awal**: banner dipasang di footer App (di atas composer), bukan di dalam area scroll — versi di dalam scroll terbukti tak terlihat saat pengguna di bawah. Terverifikasi live: server 3100 dimatikan → banner tampil; dinyalakan → banner hilang tanpa reload halaman.
- **Scroll**: `useChatStreamScroll` atas ref `LayoutContent` (container scroll Layout); lompat ke bawah instant setelah history dimuat; `ResizeObserver` pada `ChatMessageList` memanggil `scrollIfLocked` saat konten tumbuh; tombol `ChatLayoutScrollButton` "Pesan terbaru" di footer tampil bila pengguna scroll ke atas dan kembali ke bawah saat diklik.
- **Kirim/optimistic**: composer menambahkan bubble user optimistic begitu sesi dipastikan (sebelum `POST /api/prompt`), mengonfirmasi dengan `messageID` respons, dan menghapusnya + memulihkan draft bila gagal — persis UI lama. Bubble optimistic dipertahankan melewati reset sesi saat chat baru dibuat dan melewati reload riwayat (dedupe by ID). Kirim saat busy tetap `delivery:"queue"`; bubble-nya muncul lewat `session.inbox.delivered` yang memuat ulang riwayat (UI antrean penuh di milestone 5). Event revert staged diabaikan di milestone ini (milestone 5).
- **Verifikasi yang dijalankan** (browser nyata, backend sama):
  - `bun run build` hijau; `astryx doctor --built dist` 26 pass / 0 fail / 1 warn (shim PATH yang sama). Self-check: tidak ada `<div>`/hex/`style` inline di `Thread.tsx`; tepat satu `EventSource` di seluruh `src`.
  - Riwayat: sesi "Greeting" — bubble user + timestamp, Thinking terlipat "• 2.6 dtk" bisa di-expand (isi tampil), teks assistant. Sesi "Analisa project ini" (12 tool call) — grup `ChatToolCalls` per jenis, detail read terbuka menampilkan Input JSON/Output/Metadata, Markdown list/code/heading rapi, auto-scroll ke bawah.
  - Scroll: scroll ke atas memunculkan tombol "Pesan terbaru"; klik membuktikan kembali ke bawah (jarak 0px) dan tombol hilang.
  - Live streaming (sesi sekali-pakai): prompt pemicu tool — bubble muncul seketika, Stop tampil, reasoning live lalu terlipat berdurasi, tool `read`/`glob` muncul live lengkap, teks Markdown stream; prompt kedua saat busy masuk antrean dan bubble-nya delivered lalu dijawab run berikutnya; context pill ikut refresh.
  - Reload setelah selesai: isi thread identik (jumlah "Thinking" 7 → 7, penanda isi sama, tanpa error konsol).
  - Permission (backend 3100 dengan `DIKSTRA_ASK_SHELL=1` + build produksi): prompt shell memunculkan tool berjalan + kartu "Butuh persetujuan" dengan perintah persis; **reload saat pending** → kartu tetap ada; klik "Setujui sekali" → kartu "Disetujui (once)", shell selesai (10.2 dtk), teks output agent tampil sebagai code fence.
  - Reconnect: server uji dimatikan → banner footer tampil; dinyalakan → banner hilang tanpa reload, thread utuh.
  - Belum terpicu live: baris error `execution.failed` (kegagalan provider sulit dipaksakan dengan andal — jalur kodenya mengappend `ChatSystemMessage` dari `data.error` dan ter-review; bukan penghalang DoD karena kontrak acaranya sama dengan yang terverifikasi di tempat lain). "Responsif sesi panjang" teramati lancar di sesi 12-tool + streaming live (memo per blok + throttle rAF), bukan benchmark fps terukur.
  - Pembersihan: dua sesi uji dihapus (jumlah sesi kembali 6), tab browser verifikasi dan server uji (3100/5173) dimatikan; server lama port 3000 tidak tersentuh.
- Bundle JS naik ke ~1,47 MB (gzip ~472 kB) setelah suite Chat/Markdown/CodeBlock masuk (warning ukuran Vite saja; code-splitting tetap ditunda ke hardening milestone 6).
