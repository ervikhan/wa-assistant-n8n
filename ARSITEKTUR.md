# Arsitektur — Asisten Pribadi WhatsApp

```
 HP Ervik ──WA──► Nomor bot (Ervik Bot)
                     │  (linked device)
                     ▼
   WAHA (GOWS) — <SERVER> <IP_SERVER>:3000  [LAN only, API key]
                     │ webhook POST (header X-Webhook-Secret)
                     ▼
   n8n  https://n8n.example.com/webhook/wa-assistant
     ├─ Alur 1 (pesan masuk): Router → Ambil Konteks (MySQL) → OpenClaw (default) / Gemini (+cadangan)
     │                         → Proses Jawaban → Simpan (1 transaksi) → Kirim Balasan (WAHA sendText)
     └─ Alur 2 (tiap menit):  Cek pengingat jatuh tempo → Perbarui jadwal → Kirim Pengingat
                     │
                     ▼
   MySQL 8 `wa_assistant` — <SERVER> <IP_SERVER>:3308 (container mariadb8)
```

## Komponen
| Komponen | Lokasi | Catatan |
|---|---|---|
| WAHA | `/path/to/waha` (docker compose) | engine GOWS, versi Core (1 sesi), port hanya `<IP_SERVER>:3000`, firewall `<NAMA_FIREWALL_RULE>` (<SUBNET_LAN>) |
| n8n | `n8n.example.com` (<IP_N8N>), versi 2.47.7 | 1 workflow, 24 node, semua logika di node Code (dibangun dari `src/`) |
| OpenClaw | <SERVER> `<IP_SERVER>:18789` (container `openclaw`) | Otak default sejak 2026-12-09. OpenAI-compatible `/v1/chat/completions`, model `bykitsune/claude-haiku-4.5`, plugin/tools dimatikan, stateless |
| Gemini | Google AI Studio (tier gratis) | `gemini-3.5-flash-lite` (utama), `gemini-2.5-flash` (cadangan bila 429/5xx/404). 1 panggilan per pesan |
| DB | `wa_assistant` di mariadb8 | 5 tabel, user khusus `wa_assistant` (hanya DB ini) |

## Keputusan desain
- **Tanpa node AI Agent / MySQL Tool.** Gemini dipanggil sekali per pesan dengan *structured output* (JSON: `balasan` + daftar `aksi`). Kode yang memvalidasi aksi lalu menyusun SQL. Hasilnya hemat kuota gratis (1 request per pesan; agent + tools biasanya 2–4 request), dan AI tidak bisa menjalankan SQL bebas.
- **Konteks diambil di depan (RAG sederhana):** 12 riwayat chat terakhir, semua pengingat, 5 catatan paling relevan (FULLTEXT ngram), 8 judul catatan terbaru, 15 pelajaran aktif. Semuanya dalam 1 query.
- **Ubah/hapus hanya untuk id yang ada di konteks**, dan selalu `AND user_id=...`.
- **SQL aman:** semua teks dikirim sebagai literal hex `_utf8mb4 X'..'`, jadi tidak ada kutip/`;`/`$`/`{{ }}` mentah yang bisa merusak query atau node MySQL n8n.
- **1 transaksi per pesan** (`queryBatching: transaction`). Kalau gagal, semua perubahan dibatalkan dan pengguna dikabari.
- **Anti balasan ganda:** tabel `processed_messages` (id pesan WA). **Anti-loop:** pesan `fromMe` diabaikan. **Whitelist:** hanya nomor di `CONFIG.USERS`. Grup, status, dan orang lain diabaikan tanpa balasan.
- **Self-improvement (versi hemat):** digabung ke panggilan yang sama. Gemini mengeluarkan aksi `catat_pelajaran` saat dikoreksi atau saat ada preferensi baru, lalu pelajaran aktif disertakan di prompt berikutnya.
- **Pengingat:** waktu dihitung di n8n dalam WIB dan disimpan sebagai `DATETIME` WIB (tidak bergantung pada zona waktu MySQL). Absen berangkat = pengingat berulang `{ABSEN}` Sen–Jum 10:00, dengan teks acak tanpa AI. Pengingat berulang yang telat > 3 jam (misalnya n8n sempat mati) dilewati dan dijadwal ulang.
- **Multi-user siap:** semua tabel punya `user_id`. Menambah pengguna cukup dengan menambah entri di `CONFIG.USERS`.

## Batasan saat ini
- Hanya pesan teks (gambar/suara/dokumen dibalas "baru bisa teks").
- Pencarian catatan berbasis kata (FULLTEXT), belum semantik/embedding.
- Tier gratis Gemini: data boleh dipakai Google untuk training, dan kuota harian terbatas.
