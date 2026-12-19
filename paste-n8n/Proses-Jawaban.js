// ===== LIB UMUM (dipakai beberapa node Code) =====
const WIB = 7 * 3600 * 1000;
const NAMA_HARI = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const p2 = n => String(n).padStart(2, '0');

// Pecah waktu (ms epoch) menjadi komponen WIB. dow: 1=Senin ... 7=Minggu
function wibParts(ms) {
  const d = new Date(ms + WIB);
  const w = d.getUTCDay();
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), H: d.getUTCHours(), M: d.getUTCMinutes(), dow: w === 0 ? 7 : w };
}
const fmtWib = ms => { const t = wibParts(ms); return `${t.y}-${p2(t.m)}-${p2(t.d)} ${p2(t.H)}:${p2(t.M)}`; };

// 'YYYY-MM-DD HH:mm' (WIB) -> ms epoch; null bila tidak valid (mis. 31 Februari)
function parseWib(s) {
  const m = String(s || '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2})[:.](\d{2})/);
  if (!m) return null;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - WIB;
  if (isNaN(ms) || fmtWib(ms) !== `${m[1]}-${p2(m[2])}-${p2(m[3])} ${p2(m[4])}:${m[5]}`) return null;
  return ms;
}
// 'H:mm' / 'HH.mm' -> 'HH:mm'; null bila tidak valid
function parseJam(s) {
  const m = String(s || '').trim().match(/^(\d{1,2})[:.](\d{2})(?::\d{2})?$/);
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return p2(m[1]) + ':' + m[2];
}
// Ambil jam 'HH:mm' dari nilai pertama yang terbaca: '10', '10.00', '10:00', '16:30:00', '2026-12-09 16:00'
function ambilJam(...vals) {
  for (const v of vals) {
    if (v === null || v === undefined || v === '') continue;
    const s = String(v).trim();
    let m = s.match(/(?:^|[ T])(\d{1,2})[:.](\d{2})(?::\d{2})?$/);
    if (m && +m[1] <= 23 && +m[2] <= 59) return p2(m[1]) + ':' + m[2];
    m = s.match(/^(\d{1,2})$/);
    if (m && +m[1] <= 23) return p2(m[1]) + ':00';
  }
  return null;
}
// Label tanggal-jam singkat, mis. 'Rabu 09-12 16:00'
const labelWaktu = ms => { const t = wibParts(ms); return `${NAMA_HARI[t.dow]} ${p2(t.d)}-${p2(t.m)} ${p2(t.H)}:${p2(t.M)}`; };
// daftar hari (array / '1,2,3') -> array unik terurut 1..7; kosong = setiap hari
function normHari(h) {
  const a = (Array.isArray(h) ? h : String(h ?? '').split(',')).map(x => Number(String(x).trim())).filter(x => Number.isInteger(x) && x >= 1 && x <= 7);
  const u = [...new Set(a)].sort((x, y) => x - y);
  return u.length ? u : [1, 2, 3, 4, 5, 6, 7];
}
function labelHari(hari) {
  const s = hari.join(',');
  if (s === '1,2,3,4,5,6,7') return 'setiap hari';
  if (s === '1,2,3,4,5') return 'Senin–Jumat';
  if (s === '6,7') return 'Sabtu–Minggu';
  return hari.map(x => NAMA_HARI[x]).join(', ');
}
// Kemunculan berikutnya (jam 'HH:mm' WIB, pada hari tertentu) yang > afterMs
function nextRun(jam, hari, afterMs) {
  const [H, M] = jam.split(':').map(Number);
  const t = wibParts(afterMs);
  for (let i = 0; i <= 8; i++) {
    const ms = Date.UTC(t.y, t.m - 1, t.d + i, H, M) - WIB;
    if (ms > afterMs && hari.includes(wibParts(ms).dow)) return ms;
  }
  return null;
}

// ---- SQL aman: semua teks dikirim sebagai literal hex utf8mb4 ----
// Tidak ada kutip/titik koma/$/{{ }} mentah di SQL -> kebal injeksi & aman untuk node MySQL n8n
function hexUtf8(s) {
  s = String(s).replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');
  let h = '';
  for (const ch of s) {
    const c = ch.codePointAt(0);
    const b = c < 0x80 ? [c]
      : c < 0x800 ? [0xC0 | c >> 6, 0x80 | c & 63]
      : c < 0x10000 ? [0xE0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63]
      : [0xF0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63];
    for (const x of b) h += x.toString(16).padStart(2, '0');
  }
  return h;
}
const sq = s => (s === null || s === undefined) ? 'NULL' : `_utf8mb4 X'${hexUtf8(s)}'`;
const sInt = n => { const v = Number(n); if (!Number.isInteger(v) || v <= 0) throw new Error('id tidak valid'); return String(v); };

// Hasil kolom JSON dari MySQL bisa berupa objek atau string
function arrJson(v) {
  if (v === null || v === undefined) return [];
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return []; } }
  return Array.isArray(v) ? v.filter(x => x !== null) : [];
}

// Query konteks: 1 baris berisi riwayat, pengingat aktif, catatan relevan, catatan terbaru, pelajaran
function sqlKonteks(userId, teks) {
  const U = sq(userId);
  const Q = sq(String(teks).slice(0, 300));
  return [
    'SELECT',
    `(SELECT JSON_ARRAYAGG(JSON_OBJECT('id',id,'role',role,'pesan',pesan)) FROM (SELECT id,role,pesan FROM chat_history WHERE user_id=${U} ORDER BY id DESC LIMIT 12) h) AS riwayat,`,
    `(SELECT JSON_ARRAYAGG(JSON_OBJECT('id',id,'pesan',pesan,'pengulangan',pengulangan,'jam',TIME_FORMAT(jam,'%H:%i'),'hari',hari,'aktif',aktif,'next_run',DATE_FORMAT(next_run,'%Y-%m-%d %H:%i'))) FROM (SELECT * FROM reminders WHERE user_id=${U} ORDER BY aktif DESC, next_run LIMIT 40) r) AS reminders,`,
    `(SELECT JSON_ARRAYAGG(JSON_OBJECT('id',id,'jenis',jenis,'judul',judul,'isi',LEFT(isi,700),'tags',tags)) FROM (SELECT id,jenis,judul,isi,tags FROM notes_knowledge WHERE user_id=${U} AND MATCH(judul,isi,tags) AGAINST(${Q} IN NATURAL LANGUAGE MODE) ORDER BY MATCH(judul,isi,tags) AGAINST(${Q} IN NATURAL LANGUAGE MODE) DESC LIMIT 5) n) AS catatan_relevan,`,
    `(SELECT JSON_ARRAYAGG(JSON_OBJECT('id',id,'jenis',jenis,'judul',judul)) FROM (SELECT id,jenis,judul FROM notes_knowledge WHERE user_id=${U} ORDER BY id DESC LIMIT 8) t) AS catatan_terbaru,`,
    `(SELECT JSON_ARRAYAGG(JSON_OBJECT('id',id,'pelajaran',pelajaran)) FROM (SELECT id,pelajaran FROM self_improvement_logs WHERE user_id=${U} AND aktif=1 ORDER BY id DESC LIMIT 15) l) AS pelajaran`,
  ].join(' ');
}

// Markdown umum -> format WhatsApp
function formatWa(s) {
  // Ubah markdown -> format WA, tapi JANGAN sentuh isi blok kode ``` (komentar #, ** dsb. tetap utuh)
  return String(s || '').split(/(```[\s\S]*?```)/g).map((bag, i) => i % 2 ? bag : bag
    .replace(/\*\*(.+?)\*\*/gs, '*$1*')
    .replace(/__(.+?)__/gs, '_$1_')
    .replace(/~~(.+?)~~/gs, '~$1~')
    .replace(/^#{1,6}\s+(.+)$/gm, '*$1*')
    .replace(/\n{3,}/g, '\n\n')).join('').trim();
}
const potong = (s, n = 3500) => s.length > n ? s.slice(0, n - 2) + '\n…' : s;
// ===== AKHIR LIB UMUM =====

// ===== LIB GEMINI: baca respons HTTP (fullResponse + neverError) & pesan error (format WA) =====
function bacaGemini(j) {
  if (!j) return { ok: false, status: 0, err: null };
  if (j.error && j.statusCode === undefined) return { ok: false, status: 0, err: j.error };
  let body = j.statusCode !== undefined ? j.body : j;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = { error: { message: body.slice(0, 300) } }; } }
  const status = j.statusCode !== undefined ? Number(j.statusCode) : (body && body.error ? Number(body.error.code) || 500 : 200);
  if (status >= 200 && status < 300 && body && !body.error) return { ok: true, status, data: body };
  return { ok: false, status, err: (body && body.error) || { message: 'HTTP ' + status } };
}
function pesanErrorGemini(g, pakaiCadangan) {
  const e = g.err || {};
  const raw = JSON.stringify(e);
  const cad = pakaiCadangan ? ' (model cadangan juga sudah dicoba)' : '';
  if (g.status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(raw)) {
    if (/PerDay/i.test(raw)) return `⏳ *Kuota harian Gemini habis*${cad}. Pulih otomatis sekitar pukul 14.00–15.00 WIB. Pengingat tetap berjalan normal.`;
    const m = raw.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
    return `⏳ Terlalu banyak permintaan ke Gemini${cad}. Coba lagi sekitar *${m ? Math.max(5, Math.ceil(+m[1])) : 60} detik* lagi.`;
  }
  if (g.status === 503 || g.status === 500 || /UNAVAILABLE|overloaded/i.test(raw)) return `⚠️ Server Gemini sedang sibuk${cad}. Coba lagi sebentar lagi ya.`;
  if (g.status === 400 && /API key|API_KEY/i.test(raw)) return '⚠️ API key Gemini tidak valid. Periksa credential "Gemini API Key" di n8n.';
  if (g.status === 404) return `⚠️ Model Gemini tidak tersedia${cad}. Ganti nama model di node *Konfigurasi* (MODELS).`;
  if (g.status === 0) return '⚠️ Tidak bisa terhubung ke Gemini (jaringan/timeout). Coba lagi sebentar lagi.';
  return `⚠️ Gemini mengembalikan error ${g.status || ''}${cad}. ${String(e.message || '').slice(0, 200)}`;
}
// ---- OpenClaw (OpenAI-compatible) ----
// Ubah respons OpenClaw menjadi bentuk yang sama dengan bacaGemini: {ok, status, data:{candidates:[{content:{parts:[{text}]}}]}}
function bacaOpenclaw(j) {
  if (!j) return { ok: false, status: 0, err: null, sumber: 'openclaw' };
  if (j.error && j.statusCode === undefined) return { ok: false, status: 0, err: j.error, sumber: 'openclaw' };
  let body = j.statusCode !== undefined ? j.body : j;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = { error: { message: body.slice(0, 300) } }; } }
  const status = j.statusCode !== undefined ? Number(j.statusCode) : (body && body.error ? 500 : 200);
  const teks = body && body.choices && body.choices[0] && body.choices[0].message ? String(body.choices[0].message.content || '') : '';
  if (status >= 200 && status < 300 && teks.trim()) return { ok: true, status, teks, data: { candidates: [{ content: { parts: [{ text: ambilJsonTeks(teks) }] } }] }, sumber: 'openclaw' };
  return { ok: false, status: status || 0, err: (body && body.error) || { message: 'HTTP ' + status + (teks ? '' : ' (jawaban kosong)') }, sumber: 'openclaw' };
}
// Ambil objek JSON pertama dari teks model (buang ```json ... ``` / teks pengantar)
function ambilJsonTeks(t) {
  t = String(t || '').trim();
  const f = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (f) t = f[1].trim();
  if (t.startsWith('{')) return t;
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  return a >= 0 && b > a ? t.slice(a, b + 1) : t;
}
// Pisahkan teks balasan & aksi. Mendukung: (1) teks + blok ```aksi [...]``` di akhir, (2) JSON lama {"balasan","aksi"}, (3) teks biasa.
function parseBalasanAksi(t) {
  t = String(t || '').trim();
  const re = /```aksi\s*([\s\S]*?)```/gi;
  let m, last = null;
  while ((m = re.exec(t))) last = m;
  if (last) {
    let aksi = [], err = null;
    try { const v = JSON.parse(last[1].trim()); aksi = Array.isArray(v) ? v : (v && Array.isArray(v.aksi) ? v.aksi : [v]); }
    catch (e) { err = 'perintah aksi dari AI tidak terbaca'; }
    return { balasan: (t.slice(0, last.index) + t.slice(last.index + last[0].length)).trim(), aksi, err };
  }
  const j = ambilJsonTeks(t);
  if (/^\{[\s\S]*"balasan"[\s\S]*\}$/.test(j)) {
    try { const v = JSON.parse(j); if (typeof v.balasan === 'string') return { balasan: v.balasan, aksi: Array.isArray(v.aksi) ? v.aksi : [], err: null }; } catch (e) { /* teks biasa */ }
  }
  return { balasan: t, aksi: [], err: null };
}
function pesanErrorOpenclaw(g) {
  const raw = JSON.stringify(g.err || {});
  if (g.status === 401 || g.status === 403) return '⚠️ Token OpenClaw ditolak. Periksa credential "OpenClaw Gateway" di n8n.';
  if (g.status === 429 || /quota|rate.?limit/i.test(raw)) return '⏳ Otak AI sedang kena batas kuota. Coba lagi beberapa menit lagi ya. Pengingat tetap berjalan normal.';
  if (g.status === 0) return '⚠️ Tidak bisa terhubung ke OpenClaw (jaringan/timeout). Coba lagi sebentar lagi.';
  return `⚠️ OpenClaw mengembalikan error ${g.status || ''}. ${String((g.err || {}).message || '').slice(0, 200)}`;
}
const cadanganDipakai = nama => { try { return !!$(nama).first(); } catch (e) { return false; } };
// ===== AKHIR LIB GEMINI =====

// ===== PROSES JAWABAN AI: validasi aksi -> SQL (1 transaksi) + teks balasan =====
const CONFIG = $('Konfigurasi').first().json.CONFIG;
const r = $('Router').first().json;
const ctx = $('Siapkan Prompt').first().json;
const pakaiOpenclaw = CONFIG.OTAK === 'openclaw';
const pakaiCadangan = !pakaiOpenclaw && cadanganDipakai('Gemini Cadangan');
const g = pakaiOpenclaw ? bacaOpenclaw($input.first().json) : bacaGemini($input.first().json);
const U = sq(r.userId);
const now = Date.now();

// Riwayat & penanda pesan selalu disimpan, termasuk saat Gemini gagal
const sqlDasar = [
  `INSERT IGNORE INTO processed_messages (message_id, user_id) VALUES (${sq(r.messageId)}, ${U})`,
  `INSERT INTO chat_history (user_id, role, pesan) VALUES (${U}, 'user', ${sq(r.text)})`,
];
const BATAS = pakaiOpenclaw ? 12000 : 3500;   // WA mendukung pesan panjang; mode chat boleh panjang
const selesai = (balasan, sqlAksi = []) => {
  balasan = potong(formatWa(balasan), BATAS);
  const sql = [...sqlDasar, ...sqlAksi, `INSERT INTO chat_history (user_id, role, pesan) VALUES (${U}, 'bot', ${sq(balasan)})`];
  return [{ json: { chatId: r.chatId, balasan, sql: sql.join(';\n') + ';' } }];
};

if (!g.ok) return selesai(pakaiOpenclaw ? pesanErrorOpenclaw(g) : pesanErrorGemini(g, pakaiCadangan));

let out, errAksi = null;
if (pakaiOpenclaw) {
  const pa = parseBalasanAksi(g.teks);
  const izinAksi = ctx.pakaiAksi !== false;            // mode murni tanpa perintah -> aksi diabaikan
  out = { balasan: pa.balasan, aksi: izinAksi ? pa.aksi : [] };
  if (izinAksi && pa.err) errAksi = pa.err;
  if (!out.balasan && !out.aksi.length) return selesai('⚠️ Maaf, jawabanku tadi kosong. Coba kirim ulang pesannya ya.');
} else {
  try {
    const teks = (g.data.candidates?.[0]?.content?.parts || []).map(x => x.text || '').join('');
    out = JSON.parse(teks);
  } catch (e) {
    return selesai('⚠️ Maaf, jawabanku tadi tidak terbaca. Coba kirim ulang pesannya ya.');
  }
}

const remIds = new Set((ctx.reminders || []).map(x => Number(x.id)));
const catIds = new Set((ctx.catatanIds || []).map(Number));
const sqlAksi = [], gagal = errAksi ? [errAksi] : [], ok = [];
const str = (v, n) => (v === null || v === undefined) ? '' : String(v).trim().slice(0, n);

for (const a of (Array.isArray(out.aksi) ? out.aksi : []).slice(0, 10)) {
  try {
    switch (a.tipe) {
      case 'simpan_catatan': {
        const isi = str(a.isi, 5000), judul = str(a.judul, 200) || isi.slice(0, 60);
        if (!isi) throw new Error('isi catatan kosong');
        const jenis = ['catatan', 'pengetahuan', 'ide', 'tugas'].includes(a.jenis) ? a.jenis : 'catatan';
        sqlAksi.push(`INSERT INTO notes_knowledge (user_id, jenis, judul, isi, tags, hash) VALUES (${U}, ${sq(jenis)}, ${sq(judul)}, ${sq(isi)}, ${sq(str(a.tags, 300))}, SHA2(${sq(isi)}, 256)) ON DUPLICATE KEY UPDATE judul=VALUES(judul), tags=VALUES(tags)`);
        break;
      }
      case 'ubah_catatan': {
        const id = Number(a.id);
        if (!catIds.has(id)) throw new Error(`catatan id ${a.id} tidak dikenal`);
        const set = [];
        if (str(a.judul, 200)) set.push(`judul=${sq(str(a.judul, 200))}`);
        if (str(a.isi, 5000)) set.push(`isi=${sq(str(a.isi, 5000))}`, `hash=SHA2(${sq(str(a.isi, 5000))}, 256)`);
        if (a.tags !== null && a.tags !== undefined) set.push(`tags=${sq(str(a.tags, 300))}`);
        if (['catatan', 'pengetahuan', 'ide', 'tugas'].includes(a.jenis)) set.push(`jenis=${sq(a.jenis)}`);
        if (!set.length) throw new Error('tidak ada perubahan catatan');
        sqlAksi.push(`UPDATE notes_knowledge SET ${set.join(', ')} WHERE id=${sInt(id)} AND user_id=${U}`);
        break;
      }
      case 'hapus_catatan': {
        const id = Number(a.id);
        if (!catIds.has(id)) throw new Error(`catatan id ${a.id} tidak dikenal`);
        sqlAksi.push(`DELETE FROM notes_knowledge WHERE id=${sInt(id)} AND user_id=${U}`);
        break;
      }
      case 'buat_pengingat': {
        const pesan = str(a.pesan, 500);
        if (!pesan) throw new Error('pesan pengingat kosong');
        // berulang bila disebut, atau bila ada daftar hari tapi tidak ada tanggal lengkap
        const berulang = a.pengulangan === 'berulang' || (a.pengulangan !== 'sekali' && Array.isArray(a.hari) && a.hari.length > 0 && !parseWib(a.waktu));
        if (berulang) {
          const jam = ambilJam(a.jam, a.waktu);
          if (!jam) throw new Error(`pengingat "${pesan}": jamnya belum jelas (sebutkan jam, mis. 16:00)`);
          const hari = normHari(a.hari);
          const kembar = (ctx.reminders || []).find(x => x.pengulangan === 'berulang' && String(x.pesan).trim().toLowerCase() === pesan.toLowerCase() && x.jam === jam && normHari(x.hari).join(',') === hari.join(','));
          if (kembar) { ok.push(`ℹ️ Pengingat "${pesan}" (${labelHari(hari)} ${jam}) sudah ada sebelumnya`); break; }
          const nr = nextRun(jam, hari, now);
          sqlAksi.push(`INSERT INTO reminders (user_id, pesan, pengulangan, jam, hari, next_run) VALUES (${U}, ${sq(pesan)}, 'berulang', ${sq(jam + ':00')}, ${sq(hari.join(','))}, ${sq(fmtWib(nr))})`);
          ok.push(`✅ Pengingat "${pesan}" — ${labelHari(hari)} jam ${jam} (pertama: ${labelWaktu(nr)})`);
        } else {
          const ms = parseWib(a.waktu);
          if (!ms) throw new Error(`pengingat "${pesan}": waktunya belum jelas (sebutkan tanggal & jam)`);
          if (ms <= now) throw new Error(`pengingat "${pesan}": waktu ${a.waktu} sudah lewat`);
          sqlAksi.push(`INSERT INTO reminders (user_id, pesan, pengulangan, next_run) VALUES (${U}, ${sq(pesan)}, 'sekali', ${sq(fmtWib(ms))})`);
          ok.push(`✅ Pengingat "${pesan}" — ${labelWaktu(ms)} WIB`);
        }
        break;
      }
      case 'ubah_pengingat': {
        const id = Number(a.id);
        const lama = (ctx.reminders || []).find(x => Number(x.id) === id);
        if (!lama) throw new Error(`pengingat id ${a.id} tidak dikenal`);
        const set = [];
        if (str(a.pesan, 500)) set.push(`pesan=${sq(str(a.pesan, 500))}`);
        const pengulangan = a.pengulangan || lama.pengulangan;
        if (pengulangan === 'berulang') {
          const jam = ambilJam(a.jam, a.waktu, lama.jam);
          if (!jam) throw new Error(`jam pengingat id ${id} belum jelas`);
          const hari = (a.hari && a.hari.length) ? normHari(a.hari) : normHari(lama.hari);
          set.push(`pengulangan='berulang'`, `jam=${sq(jam + ':00')}`, `hari=${sq(hari.join(','))}`, `next_run=${sq(fmtWib(nextRun(jam, hari, now)))}`);
        } else if (a.waktu) {
          const ms = parseWib(a.waktu);
          if (!ms || ms <= now) throw new Error(`waktu "${a.waktu}" tidak valid / sudah lewat`);
          set.push(`pengulangan='sekali'`, `next_run=${sq(fmtWib(ms))}`);
        }
        if (a.aktif === true || a.aktif === false) set.push(`aktif=${a.aktif ? 1 : 0}`);
        if (!set.length) throw new Error('tidak ada perubahan pengingat');
        sqlAksi.push(`UPDATE reminders SET ${set.join(', ')} WHERE id=${sInt(id)} AND user_id=${U}`);
        break;
      }
      case 'hapus_pengingat': {
        const id = Number(a.id);
        if (!remIds.has(id)) throw new Error(`pengingat id ${a.id} tidak dikenal`);
        sqlAksi.push(`DELETE FROM reminders WHERE id=${sInt(id)} AND user_id=${U}`);
        break;
      }
      case 'catat_pelajaran': {
        const pel = str(a.pelajaran, 500);
        if (!pel) throw new Error('pelajaran kosong');
        sqlAksi.push(`INSERT INTO self_improvement_logs (user_id, pemicu, pelajaran) VALUES (${U}, ${sq(str(r.text, 500))}, ${sq(pel)})`);
        break;
      }
      default:
        throw new Error(`aksi "${a.tipe}" tidak dikenal`);
    }
  } catch (e) {
    gagal.push(e.message);
  }
}

let balasan = str(out.balasan, BATAS) || '👍';
if (gagal.length && pakaiOpenclaw && !sqlAksi.length && !ok.length && balasan.length > 300) {
  // Jawaban chat panjang + aksi gagal: pertahankan jawaban, tambahkan peringatan
  balasan += '\n\n⚠️ *Tidak tersimpan:*\n' + gagal.map(x => '- ' + x).join('\n');
} else if (gagal.length) {
  // Jangan kirim klaim "sudah dibuat" dari AI bila ada yang gagal: tampilkan hasil nyata dari kode
  balasan = [
    ok.length ? '*Berhasil:*\n' + ok.join('\n') : '',
    '⚠️ *Tidak tersimpan:*\n' + gagal.map(x => '- ' + x).join('\n'),
    'Coba kirim ulang dengan keterangan yang lebih jelas ya.',
  ].filter(Boolean).join('\n\n');
} else if (ok.length) {
  balasan += '\n\n' + ok.join('\n');
}
return selesai(balasan, sqlAksi);
