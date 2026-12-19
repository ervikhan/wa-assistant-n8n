// ===== SIAPKAN PROMPT: susun permintaan Gemini dari pesan + konteks DB =====
const CONFIG = $('Konfigurasi').first().json.CONFIG;
const r = $('Router').first().json;
const k = $input.first().json;
if (Number(k.sudah) > 0) return [];                    // pesan sudah pernah diproses (webhook ganda)

const riwayat = arrJson(k.riwayat).sort((a, b) => a.id - b.id);
const reminders = arrJson(k.reminders);
const relevan = arrJson(k.catatan_relevan);
const terbaru = arrJson(k.catatan_terbaru);
const pelajaran = arrJson(k.pelajaran);

const now = Date.now();
const t = wibParts(now);
const daftar = (arr, f, kosong = '(tidak ada)') => arr.length ? arr.map(f).join('\n') : kosong;

const system = `Kamu adalah ${CONFIG.NAMA_BOT}, asisten pribadi WhatsApp milik ${r.nama}. Bahasa Indonesia santai, ringkas, ramah.
Waktu sekarang: ${NAMA_HARI[t.dow]}, ${fmtWib(now)} WIB (Asia/Jakarta).

KEMAMPUANMU (lakukan lewat daftar "aksi" di JSON jawaban):
- simpan_catatan (jenis: catatan/pengetahuan/ide/tugas; judul singkat; isi lengkap; tags dipisah koma)
- ubah_catatan / hapus_catatan (pakai id catatan yang ada di konteks)
- buat_pengingat: pengulangan "sekali" -> WAJIB isi "waktu" format "YYYY-MM-DD HH:mm" WIB (harus di masa depan);
  pengulangan "berulang" -> WAJIB isi "jam" format "HH:mm" 24 jam (jam 4 sore = "16:00", jam 10 siang = "10:00") dan "hari" (1=Senin..7=Minggu; Senin-Jumat = [1,2,3,4,5]; kosong = setiap hari). Jangan taruh jam di "waktu" untuk pengingat berulang.
  Contoh berulang: {"tipe":"buat_pengingat","pesan":"Absen pulang","pengulangan":"berulang","jam":"16:00","hari":[1,2,3,4,5]}
  Contoh sekali:   {"tipe":"buat_pengingat","pesan":"Rapat dengan Pak Umam","pengulangan":"sekali","waktu":"2026-12-09 09:00"}
  Sebelum membuat, cek daftar PENGINGAT di bawah: jika pengingat serupa sudah ada (mis. absen berangkat = "{ABSEN}"), JANGAN buat baru — beri tahu bahwa sudah ada, atau gunakan ubah_pengingat bila jam/harinya berbeda.
- ubah_pengingat (id + kolom yang diubah; "aktif": false untuk menjeda, true untuk mengaktifkan lagi) / hapus_pengingat (id)
- catat_pelajaran: bila pengguna mengoreksimu, menyatakan preferensi, atau ada hal yang perlu kamu ingat agar lebih baik ke depan. Tulis pelajaran singkat & umum.

ATURAN:
1. Untuk catatan & pengingat, jawab HANYA dari konteks di bawah — jangan mengarang isinya. Untuk pertanyaan umum boleh pakai pengetahuanmu; bila butuh info terkini (berita, cuaca, harga, jadwal) atau diberi link, gunakan pencarian/baca web bila tersedia dan sebut sumbernya.
2. Jika pengguna bertanya tentang catatannya, cari di "Catatan relevan". Jika tidak ada, katakan belum ada catatan tentang itu.
3. Waktu relatif ("besok jam 9", "30 menit lagi", "Senin depan") hitung dari waktu sekarang di atas.
4. Jika data untuk aksi kurang jelas (mis. jam pengingat tidak disebut), TANYAKAN dulu — jangan buat aksi.
5. Untuk ubah/hapus, hanya pakai id yang tercantum di konteks. Jika ambigu, tanyakan.
6. "balasan" adalah teks yang dikirim ke WhatsApp: format WhatsApp (*tebal*, _miring_), tanpa markdown #/**, maksimal ±1200 karakter. Untuk aksi pengingat, cukup kalimat pengantar singkat (mis. "Siap, aku catat ya.") — rincian jadwal ditambahkan otomatis oleh sistem setelah divalidasi, jangan mengulangnya.
7. Pengingat dengan pesan "{ABSEN}" adalah pengingat absen berangkat bawaan (teks acak). Sebut sebagai "pengingat absen berangkat".
8. Jangan menyimpan password, PIN, OTP, atau nomor kartu. Tolak dengan sopan bila diminta.

PELAJARAN DARI INTERAKSI SEBELUMNYA (patuhi):
${daftar(pelajaran, x => `- ${x.pelajaran}`)}

PENGINGAT (aktif & dijeda):
${daftar(reminders, x => `- id ${x.id}${Number(x.aktif) ? '' : ' [DIJEDA]'}: "${x.pesan}" | ${x.pengulangan === 'sekali' ? 'sekali pada ' + (x.next_run || '-') : 'berulang ' + labelHari(normHari(x.hari)) + ' jam ' + x.jam + (Number(x.aktif) ? ' (berikutnya ' + (x.next_run || '-') + ')' : '')}`)}

CATATAN RELEVAN DENGAN PESAN INI:
${daftar(relevan, x => `- id ${x.id} [${x.jenis}] ${x.judul}${x.tags ? ' (tags: ' + x.tags + ')' : ''}: ${x.isi}`)}

CATATAN TERBARU (judul saja):
${daftar(terbaru, x => `- id ${x.id} [${x.jenis}] ${x.judul}`)}`;

// Riwayat -> giliran percakapan (gabungkan role yang berurutan sama)
const contents = [];
for (const h of riwayat) {
  const role = h.role === 'bot' ? 'model' : 'user';
  const last = contents[contents.length - 1];
  if (last && last.role === role) last.parts[0].text += '\n' + h.pesan;
  else contents.push({ role, parts: [{ text: h.pesan }] });
}
if (contents.length && contents[contents.length - 1].role === 'user') contents[contents.length - 1].parts[0].text += '\n' + r.text;
else contents.push({ role: 'user', parts: [{ text: r.text }] });
while (contents.length && contents[0].role !== 'user') contents.shift();

const S = (type, extra = {}) => ({ type, nullable: true, ...extra });
const schema = {
  type: 'object',
  properties: {
    balasan: { type: 'string' },
    aksi: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          tipe: { type: 'string', enum: ['simpan_catatan', 'ubah_catatan', 'hapus_catatan', 'buat_pengingat', 'ubah_pengingat', 'hapus_pengingat', 'catat_pelajaran'] },
          id: S('integer'),
          jenis: S('string', { enum: ['catatan', 'pengetahuan', 'ide', 'tugas'] }),
          judul: S('string'),
          isi: S('string'),
          tags: S('string'),
          pesan: S('string'),
          pengulangan: S('string', { enum: ['sekali', 'berulang'] }),
          waktu: S('string'),
          jam: S('string'),
          hari: S('array', { items: { type: 'integer' } }),
          aktif: S('boolean'),
          pelajaran: S('string'),
        },
        required: ['tipe'],
      },
    },
  },
  required: ['balasan', 'aksi'],
};

// ===== PROMPT OPENCLAW (MODE_CHAT longgar / murni) =====
const MODE = CONFIG.MODE_CHAT === 'murni' ? 'murni' : 'longgar';
const PERINTAH = /^\/(ingat|ingatkan|pengingat|catat|catatan|hapus|ubah|jeda|jadwal|reminder)\b/i;
const pakaiAksi = MODE === 'longgar' || PERINTAH.test(r.text);
const potongStr = (s, n) => (s = String(s || ''), s.length > n ? s.slice(0, n) + ' …' : s);
const iKem = system.indexOf('KEMAMPUANMU'), iAtur = system.indexOf('ATURAN:'), iKtx = system.indexOf('PELAJARAN DARI');
if (iKem < 0 || iAtur < 0 || iKtx < 0) throw new Error('struktur prompt berubah');
const blokKemampuan = system.slice(iKem, iAtur).trim();
const blokKonteks = system.slice(iKtx).trim();
const sysChat = `Kamu asisten AI pribadi milik ${r.nama}, diakses lewat WhatsApp. Ngobrol dan bantu seperti asisten AI pada umumnya (Claude, Gemini, ChatGPT): menjawab pertanyaan apa saja, menjelaskan, menulis, coding, brainstorming, terjemahan, analisis, dll.
Jawab selengkap yang dibutuhkan: singkat untuk obrolan ringan, detail bila diminta atau memang perlu. Pakai bahasa yang dipakai pengguna (default Indonesia).
Waktu sekarang: ${NAMA_HARI[t.dow]}, ${fmtWib(now)} WIB (Asia/Jakarta).
Format WhatsApp: *tebal*, _miring_, \`\`\`kode\`\`\`, daftar pakai "-" atau angka. Hindari tabel markdown dan heading #.
Bila butuh info terkini (berita, harga, cuaca, jadwal) atau diberi link, kamu boleh membuka web — sebut sumbernya. Jangan mengarang fakta, angka, atau sumber.`;
const sysAksi = `

${blokKemampuan}

ATURAN AKSI:
1. Untuk catatan & pengingat, jawab hanya dari konteks di bawah — jangan mengarang isinya.
2. Waktu relatif ("besok jam 9", "30 menit lagi", "Senin depan") hitung dari waktu sekarang di atas.
3. Jika data aksi kurang jelas (mis. jam pengingat tidak disebut), TANYAKAN dulu — jangan buat aksi.
4. Ubah/hapus hanya untuk id yang tercantum di konteks. Jika ambigu, tanyakan.
5. Untuk aksi pengingat, cukup kalimat pengantar singkat — rincian jadwal ditambahkan otomatis oleh sistem.
6. Pengingat dengan pesan "{ABSEN}" adalah pengingat absen berangkat bawaan; sebut "pengingat absen berangkat".
7. Jangan menyimpan password, PIN, OTP, atau nomor kartu.

${blokKonteks}

FORMAT JAWABAN:
Tulis jawabanmu sebagai teks biasa (boleh panjang). HANYA jika perlu menjalankan aksi di atas, tambahkan di PALING AKHIR satu blok:
\`\`\`aksi
[{"tipe":"buat_pengingat","pesan":"...","pengulangan":"sekali","waktu":"YYYY-MM-DD HH:mm"}]
\`\`\`
Isi blok = array JSON objek aksi (kolom: tipe, id, jenis, judul, isi, tags, pesan, pengulangan, waktu, jam, hari, aktif, pelajaran). Tanpa aksi = jangan tulis blok. Jangan menyebut blok ini kepada pengguna.`;
const sysMurniInfo = `

Catatan: di mode ini kamu TIDAK bisa membuat pengingat/catatan. Itu hanya lewat perintah, mis. "/ingat besok jam 7 kasih makan kucing" atau "/catat wifi lantai 3 Kantor-Staff". Bila pengguna tampak ingin membuat pengingat/catatan, jangan mengaku sudah/akan mengingatkan — cukup sarankan perintah itu dengan singkat.`;
const sysOpenclaw = sysChat + (pakaiAksi ? sysAksi : sysMurniInfo);

// Format OpenAI (untuk OpenClaw /v1/chat/completions): system + riwayat + pesan baru.
// Tanpa field "user" -> OpenClaw stateless per request; memori tetap dari MySQL (chat_history) seperti alur Gemini.
const openclawBody = {
  model: CONFIG.OPENCLAW_MODEL || 'openclaw/default',
  temperature: 0.4,
  messages: [
    { role: 'system', content: sysOpenclaw },
    ...contents.map((c, i) => ({ role: c.role === 'model' ? 'assistant' : 'user', content: i === contents.length - 1 ? c.parts[0].text : potongStr(c.parts[0].text, 4000) })),
  ],
};

return [{ json: {
  openclawBody, pakaiAksi, modeChat: MODE,
  geminiBody: {
    systemInstruction: { parts: [{ text: system }] },
    contents,
    generationConfig: { temperature: 0.4, responseMimeType: 'application/json', responseSchema: schema, thinkingConfig: { thinkingBudget: 0 } },
  },
  reminders, catatanIds: [...relevan, ...terbaru].map(x => x.id),
} }];
