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
