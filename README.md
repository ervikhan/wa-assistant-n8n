# WA Assistant (n8n)

Asisten pribadi di WhatsApp yang berjalan di atas **n8n**. Bot ini bisa ngobrol bebas, mencatat dan mencari catatan, serta membuat pengingat (sekali, berulang, dan pengingat absen harian), semuanya lewat chat biasa.

> Repo ini versi yang sudah disamarkan: nomor, IP, domain, dan path diganti placeholder seperti `628XXXXXXXXXX`, `<IP_SERVER>`, `n8n.example.com`. Sesuaikan dengan lingkungan Anda.

## Fitur
- **Catatan & pengetahuan.** Simpan, cari (FULLTEXT ngram, cocok untuk Bahasa Indonesia), ubah, dan hapus lewat kalimat biasa.
- **Pengingat.** Sekali atau berulang, waktu dihitung dalam WIB. Pengingat absen berangkat Senin sampai Jumat jam 10:00 memakai teks acak tanpa AI.
- **Otak AI ganda.** Pilih **OpenClaw** (default, OpenAI-compatible) atau **Gemini** langsung dengan model cadangan.
- **Dua mode chat.** `longgar` untuk ngobrol bebas dengan aksi otomatis, atau `murni` untuk perintah eksplisit (`/ingat`, `/catat`, dan lainnya).
- **Self-improvement.** Koreksi dan preferensi pengguna disimpan sebagai pelajaran, lalu disertakan di prompt berikutnya.
- **Aman.**
  - AI hanya mengeluarkan aksi JSON, tidak bisa menjalankan SQL bebas.
  - Semua teks dikirim sebagai literal hex.
  - Satu transaksi per pesan.
  - Whitelist nomor.
  - Anti balasan ganda dan anti-loop.

## Cara kerja
```
HP ──WA──► WAHA (GOWS) ──webhook──► n8n ──► OpenClaw / Gemini
                                     │
                                     ├──► MySQL (catatan, pengingat, riwayat, pelajaran)
                                     └──► WAHA sendText (balasan)
```
- **Alur 1 (pesan masuk):** Router → Ambil Konteks (MySQL) → OpenClaw/Gemini → Proses Jawaban → Simpan → Kirim Balasan.
- **Alur 2 (tiap menit):** Cek pengingat jatuh tempo → Perbarui jadwal → Kirim pengingat.

Penjelasan lengkap ada di [ARSITEKTUR.md](ARSITEKTUR.md).

## Prasyarat
- [n8n](https://n8n.io) (diuji di versi 2.47.7)
- [WAHA](https://waha.devlike.pro) dengan sesi WhatsApp yang sudah tersambung
- MySQL 8 (parser ngram untuk FULLTEXT)
- Salah satu dari:
  - gateway OpenClaw (OpenAI-compatible), atau
  - API key Google AI Studio (Gemini)
- Node.js, hanya untuk build dan tes

## Isi repo
| Path | Fungsi |
|---|---|
| `schema.sql` | Membuat database `wa_assistant`, 5 tabel, dan pengingat absen awal |
| `wa-assistant.json` | Workflow n8n siap import (26 node), hasil `node build.js` |
| `src/*.js` | Sumber kode node Code, edit di sini |
| `paste-n8n/*.js` | Versi siap tempel untuk node Code tertentu di n8n |
| `build.js` | Membangun `wa-assistant.json` dari `src/` |
| `test/sim.js` | Uji logika lokal tanpa DB atau jaringan |
| [PANDUAN.md](PANDUAN.md) | Panduan pasang dan pakai |
| [ARSITEKTUR.md](ARSITEKTUR.md) | Arsitektur dan keputusan desain |
| [SYSTEM_PROMPT.md](SYSTEM_PROMPT.md) | Penjelasan susunan system prompt |

## Pemasangan singkat
1. **Database.** Jalankan `schema.sql`, lalu buat user khusus (bagian bawah file, ganti `<PASSWORD_KUAT>`).
2. **Credential n8n.** Buat lima credential: `WA Assistant DB`, `OpenClaw Gateway`, `Gemini API Key`, `WAHA API Key`, `WAHA Webhook Secret`.
3. **Import** `wa-assistant.json`, pilih ulang credential di tiap node (di JSON masih `CHANGE_ME`).
4. **Konfigurasi.** Edit node **Konfigurasi**: nomor di `USERS`, `WAHA_URL`, `WAHA_SESSION`, `OTAK`, `MODE_CHAT`.
5. **Webhook WAHA.** Arahkan `WHATSAPP_HOOK_URL` ke `https://<n8n-anda>/webhook/wa-assistant`, `WHATSAPP_HOOK_EVENTS=message`, dan header `X-Webhook-Secret` yang sama dengan credential.
6. **Aktifkan** workflow, lalu kirim `halo` ke nomor bot.

Langkah rinci, troubleshooting, dan contoh pemakaian ada di [PANDUAN.md](PANDUAN.md).

## Contoh pemakaian
| Mau apa | Contoh pesan |
|---|---|
| Mencatat | `catat: nama wifi lantai 3 Kantor-Staff` |
| Mencari | `apa nama wifi lantai 3?` |
| Pengingat sekali | `ingatkan besok jam 9 rapat` |
| Pengingat rutin | `tiap Senin jam 8 ingatkan laporan mingguan` |
| Lihat atau ubah | `pengingat apa saja?`, `hapus pengingat minum obat` |
| Melatih bot | `panggil aku Mas` |

Pada mode `murni`, gunakan perintah: `/ingat`, `/catat`, `/hapus`, `/ubah`, `/jeda`, `/jadwal`.

## Pengembangan
```bash
node test/sim.js   # semua cek harus lulus
node build.js      # menghasilkan wa-assistant.json
```
Edit kode di `src/`, jalankan tes, lalu build ulang dan import ke n8n.

## Batasan
- Hanya pesan teks. Gambar, suara, dan dokumen belum didukung.
- Pencarian catatan berbasis kata, belum semantik atau embedding.
- Tier gratis Gemini punya kuota harian terbatas, dan datanya boleh dipakai Google untuk training.

## Keamanan
- Jangan commit credential, API key, atau isi `.env`. Semua rahasia disimpan di **Credentials n8n**.
- Batasi akses WAHA dan OpenClaw hanya dari jaringan internal (firewall).
- Bot hanya merespons nomor yang terdaftar di `CONFIG.USERS`.
