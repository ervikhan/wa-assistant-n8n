# Panduan Pasang & Pakai — Asisten Pribadi WhatsApp

Isi folder:
| File | Fungsi |
|---|---|
| `schema.sql` | Membuat database `wa_assistant` + 5 tabel + pengingat absen awal |
| `wa-assistant.json` | Workflow n8n siap import (hasil `node build.js`) |
| `src/*.js` | Sumber kode node Code (edit di sini, lalu build ulang) |
| `test/sim.js` | Uji logika lokal tanpa DB/jaringan: `node test/sim.js` |
| `ARSITEKTUR.md`, `SYSTEM_PROMPT.md` | Penjelasan desain & prompt |

Urutan pemasangan: **1 DB → 2 Credential n8n → 3 Import workflow → 4 Aktifkan webhook WAHA → 5 Uji.**

---

## 1. Database (<SERVER>)
1. Jalankan `schema.sql` di MySQL `<IP_SERVER>:3308` memakai user admin.
2. Buat user khusus untuk n8n. Hapus komentar di bagian bawah `schema.sql`, lalu ganti `<PASSWORD_KUAT>`:
   ```sql
   CREATE USER 'wa_assistant'@'<IP_N8N>' IDENTIFIED BY '<PASSWORD_KUAT>';
   GRANT SELECT, INSERT, UPDATE, DELETE ON wa_assistant.* TO 'wa_assistant'@'<IP_N8N>';
   ```
3. **Troubleshooting DB:** kalau n8n ditolak (`Access denied for 'wa_assistant'@'172.x.x.x'`), berarti koneksi terlihat dari IP gateway docker. Lihat host yang dipakai user lain dengan `SELECT user,host FROM mysql.user;`, lalu buat user dengan host yang sesuai.

## 2. Credential di n8n
Buat di **n8n → Credentials → Add credential**:
| Nama credential | Tipe | Isi |
|---|---|---|
| `WA Assistant DB` | MySQL | Host `<IP_SERVER>`, Port `3308`, Database `wa_assistant`, User `wa_assistant`, Password (dari langkah 1) |
| `OpenClaw Gateway` | Header Auth | Name `Authorization`, Value = `Bearer <token>` — token = `OPENCLAW_GATEWAY_TOKEN` di `/path/to/openclaw/.env` (<SERVER>) |
| `Gemini API Key` | Header Auth | Name `x-goog-api-key`, Value = API key AI Studio (hanya dipakai bila `OTAK: 'gemini'`) |
| `WAHA API Key` | Header Auth | Name `X-Api-Key`, Value = `WAHA_API_KEY` dari `/path/to/waha/.env` |
| `WAHA Webhook Secret` | Header Auth | Name `X-Webhook-Secret`, Value = string acak baru (simpan, dipakai di langkah 4) |

## 3. Import workflow
1. n8n → **Workflows → Import from File** → pilih `wa-assistant.json`.
2. Buka node berikut dan pilih credential yang sesuai (di JSON tertulis `CHANGE_ME`):
   - **Webhook WAHA** → `WAHA Webhook Secret`
   - **Ambil Konteks**, **Simpan**, **Ambil Pengingat**, **Perbarui Jadwal** → `WA Assistant DB`
   - **OpenClaw** → `OpenClaw Gateway`
   - **Gemini**, **Gemini Cadangan** → `Gemini API Key` (biarkan bila tidak dipakai)
   - **Kirim Balasan**, **Kirim Langsung**, **Kirim Pengingat** → `WAHA API Key`
3. Buka node **Konfigurasi** dan ganti `GANTI_NOMOR_HP_ERVIK` dengan nomor pribadi Ervik, format `62812...` tanpa `+`. Cek juga `WAHA_SESSION` (harus sama dengan nama sesi di dashboard WAHA) dan `MODELS`.
4. **Save** → **Publish/Activate**.

## 4. Aktifkan webhook di WAHA
Di <SERVER> (`/path/to/waha/.env`), webhook sedang dimatikan (diberi prefiks `#DISABLED-until-n8n# `). Aktifkan kembali dan samakan secret-nya dengan credential `WAHA Webhook Secret`:
```
WHATSAPP_HOOK_URL=https://n8n.example.com/webhook/wa-assistant
WHATSAPP_HOOK_EVENTS=message
WHATSAPP_HOOK_CUSTOM_HEADERS=X-Webhook-Secret:<secret yang sama>
```
Lalu jalankan `cd /path/to/waha && sudo docker compose up -d`. Sesi tetap tersambung, tidak perlu scan ulang.

Webhook yang diatur lewat env berlaku untuk semua sesi. Jangan isi webhook lagi di form sesi dashboard, nanti pesan terkirim dobel. Dobel pun tetap aman karena ada `processed_messages`, tapi boros.

## 5. Uji
Kirim dari HP pribadi ke nomor bot:
1. `halo` → bot membalas.
2. `catat: nama wifi lantai 3 Kantor-Staff` → "✅ dicatat".
3. `apa nama wifi lantai 3?` → bot menjawab dari catatan.
4. `ingatkan 3 menit lagi minum air` → 3 menit kemudian pengingat masuk.
5. `pengingat apa saja?` → muncul pengingat absen berangkat (Sen–Jum 10:00) dan pengingat lain.

**Bot tidak membalas?** Cek n8n → Executions:
- **Tidak ada eksekusi sama sekali** → webhook WAHA belum aktif atau URL/secret salah (cek `docker logs waha`, cari 401/404).
- **Ada eksekusi tapi berhenti di Router (0 item)** → nomor tidak cocok. Buka input node Router dan lihat `payload.from`. Kalau berakhiran `@lid`, salin angka di depan `@lid` ke kolom `lid` di `CONFIG.USERS`.
- **Error di node MySQL** → periksa credential DB atau firewall (`<NAMA_FIREWALL_RULE>` mengizinkan <IP_N8N>).
- **Error di Kirim Balasan** → periksa credential `WAHA API Key` dan `WAHA_SESSION`.

## 6. Pemakaian sehari-hari
| Mau apa | Contoh pesan |
|---|---|
| Mencatat | "catat: …", "simpan ide: …", "tugas: kirim laporan ke Pak Umam" |
| Mencari catatan | "apa password router?" (kalau dicatat), "catatan soal <SERVER> apa saja?" |
| Pengingat sekali | "ingatkan besok jam 9 rapat", "30 menit lagi ingatkan angkat jemuran" |
| Pengingat rutin | "tiap Senin jam 8 ingatkan laporan mingguan" |
| Lihat / ubah / hapus | "pengingat apa saja?", "ubah pengingat rapat jadi jam 10", "hapus pengingat minum obat" |
| Jeda absen | "matikan pengingat absen" / "aktifkan lagi pengingat absen" |
| Melatih bot | "jangan pakai emoji banyak-banyak", "panggil aku Mas" → jadi pelajaran permanen |

Lihat atau hapus pelajaran lewat SQL: `SELECT * FROM self_improvement_logs;` (set `aktif=0` untuk menonaktifkan).

## 7. Mengubah kode
1. Edit file di `src/`.
2. `node test/sim.js` (harus semua ✅).
3. `node build.js` → menghasilkan `wa-assistant.json`.
4. Di n8n, import sebagai workflow baru, pilih ulang credential, nonaktifkan workflow lama, lalu aktifkan yang baru. Untuk perubahan kecil, cukup edit node Code-nya langsung di n8n.

## 8. Perawatan
- Tabel `chat_history` dan `processed_messages` terus bertambah. Bersihkan sesekali:
  ```sql
  DELETE FROM chat_history WHERE created_at < NOW() - INTERVAL 90 DAY;
  DELETE FROM processed_messages WHERE created_at < NOW() - INTERVAL 7 DAY;
  ```
- Pindah ke Gemini berbayar: aktifkan billing di AI Studio dan pasang budget alert. Model bisa diganti di `CONFIG.MODELS`.
- Kalau HP bot lama tidak membuka WhatsApp (±14 hari), sesi bisa terputus. Scan ulang QR di dashboard WAHA, lalu perbarui `WAHA_SESSION` kalau nama sesinya berubah.


## 9. Otak AI: OpenClaw (sejak 2026-12-09)
- `CONFIG.OTAK = 'openclaw'` (default): node **Pakai OpenClaw?** → **OpenClaw** (`POST {OPENCLAW_URL}/v1/chat/completions`, timeout 90 dtk) → **Proses Jawaban**.
- Ganti `OTAK: 'gemini'` untuk kembali ke Gemini langsung (jalur lama tetap ada, tanpa ubah node).
- OpenClaw dipanggil **stateless** (tanpa field `user`); memori percakapan tetap dari MySQL `chat_history` (12 terakhir), sama seperti alur Gemini.
- Model asli diatur di OpenClaw (`openclaw.json` → `agents.defaults.model`), saat ini `bykitsune/claude-haiku-4.5` + fallback `claude-haiku-5.5`.
- OpenClaw di <SERVER> `<IP_SERVER>:18789`, hanya bisa diakses n8n (<IP_N8N>) & PC Ervik (<IP_PC>) — firewall `<NAMA_FIREWALL_RULE>`.
- Biaya ±50–57 rb token/pesan (±Rp40/pesan dengan Haiku 4.5 di ByKitsune; ±21 rb token di antaranya disuntik ByKitsune).

## 10. Mode chat (sejak 2026-12-09, khusus OTAK openclaw)
Atur `MODE_CHAT` di node **Konfigurasi**:
- `'longgar'` (default): ngobrol bebas seperti Claude/Gemini (jawaban boleh panjang, kode, dll.) + pengingat/catatan tetap otomatis dari kalimat biasa ("ingatkan besok jam 7 …"). AI menulis teks biasa; aksi dikirim di blok ```aksi [...]``` di akhir (dibuang sebelum dikirim ke WA).
- `'murni'`: chat murni. Pengingat/catatan HANYA lewat perintah: `/ingat …`, `/catat …` (juga `/hapus`, `/ubah`, `/jeda`, `/jadwal`, `/reminder`, `/pengingat`, `/catatan`, `/ingatkan`).
- Batas panjang balasan: 12.000 karakter (OpenClaw), 3.500 (Gemini).
- Blok kode ``` tidak diubah oleh formatter WA.
