# System Prompt

Sumber asli ada di `src/prompt.js` (variabel `system`). Prompt dirakit ulang di setiap pesan dengan data terbaru dari DB. Mengubah file ini **tidak** berpengaruh ke bot: ubah `src/prompt.js`, lalu jalankan `node build.js` dan import ulang, atau edit node **Siapkan Prompt** di n8n.

## Susunan
1. **Identitas & waktu.** Nama bot, nama pengguna, waktu sekarang (hari + `YYYY-MM-DD HH:mm` WIB).
2. **Kemampuan (aksi):** `simpan_catatan`, `ubah_catatan`, `hapus_catatan`, `buat_pengingat`, `ubah_pengingat`, `hapus_pengingat`, `catat_pelajaran`.
3. **Aturan:**
   - jangan mengarang isi catatan;
   - waktu relatif dihitung dari waktu sekarang;
   - tanya dulu kalau data kurang;
   - ubah/hapus hanya pakai id yang ada di konteks;
   - format WhatsApp (`*tebal*`, `_miring_`), ±1200 karakter;
   - `{ABSEN}` = pengingat absen berangkat;
   - tolak menyimpan password/PIN/OTP.
4. **Pelajaran** dari interaksi sebelumnya (tabel `self_improvement_logs`, aktif).
5. **Pengingat**, aktif maupun dijeda, lengkap dengan id dan jadwal.
6. **Catatan relevan** dengan pesan (FULLTEXT, maks 5, isi dipotong 700 karakter).
7. **Catatan terbaru** (judul saja, 8).

Setelah system prompt: 12 riwayat chat terakhir (`chat_history`) sebagai giliran `user`/`model`, lalu pesan baru.

## Format jawaban (responseSchema)
```json
{
  "balasan": "teks WhatsApp untuk pengguna",
  "aksi": [
    { "tipe": "buat_pengingat", "pesan": "Rapat", "pengulangan": "sekali", "waktu": "2026-12-09 09:00" },
    { "tipe": "buat_pengingat", "pesan": "Minum obat", "pengulangan": "berulang", "jam": "08:00", "hari": [1,2,3,4,5] },
    { "tipe": "simpan_catatan", "jenis": "pengetahuan", "judul": "WiFi lt 3", "isi": "...", "tags": "wifi,kantor" },
    { "tipe": "catat_pelajaran", "pelajaran": "Hemat emoji" }
  ]
}
```
Setiap aksi divalidasi di node **Proses Jawaban**. Aksi yang tidak valid (waktu lampau, id tak dikenal, jam salah) tidak dijalankan, dan alasannya ditambahkan di akhir balasan.

## Contoh pesan
- "catat: password wifi tamu ada di meja resepsionis" → `simpan_catatan`
- "apa nama wifi lantai 3?" → dijawab dari catatan relevan
- "ingatkan besok jam 9 rapat dengan Pak Umam" → `buat_pengingat` sekali
- "tiap Senin jam 8 ingatkan bikin laporan mingguan" → `buat_pengingat` berulang `[1]`
- "pengingat apa saja?" → dijawab dari daftar pengingat
- "liburkan pengingat absen minggu ini" → `ubah_pengingat` `aktif:false` (aktifkan lagi lewat chat)
- "jangan panggil aku 'kak'" → `catat_pelajaran`
