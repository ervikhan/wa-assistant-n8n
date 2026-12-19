// Simulasi node Code dari wa-assistant.json (hasil build) dengan $-API tiruan. Tanpa DB/jaringan.
// Pakai: node test/sim.js
const fs = require('fs');
const assert = require('assert');
const wf = JSON.parse(fs.readFileSync(__dirname + '/../wa-assistant.json', 'utf8'));
const node = n => wf.nodes.find(x => x.name === n);
let outputs = {};
function run(name, input) {
  const fn = new Function('$input', '$', '"use strict";' + node(name).parameters.jsCode);
  const res = fn({ first: () => input[0], all: () => input }, n => {
    if (!outputs[n]) throw new Error(`Node '${n}' hasn't been executed`);
    return { first: () => outputs[n][0], all: () => outputs[n] };
  });
  outputs[name] = res;
  return res;
}
let lulus = 0;
const cek = (nama, f) => { try { f(); lulus++; console.log('✅', nama); } catch (e) { console.log('❌', nama, '\n   ', e.message); process.exitCode = 1; } };

// Siapkan konfigurasi dengan nomor uji
const konf = node('Konfigurasi').parameters.jsCode.replace(/nomor: '[0-9A-Z_]+'/, "nomor: '6281234567890'");
node('Konfigurasi').parameters.jsCode = konf;

const webhook = (payload, event = 'message') => [{ json: { headers: {}, body: { event, session: 's', payload } } }];
const pesan = (body, extra = {}) => webhook({ id: 'false_6281234567890@c.us_ABC' + Math.random(), from: '6281234567890@c.us', fromMe: false, body, hasMedia: false, timestamp: Date.now() / 1000, ...extra });
const gemOk = obj => [{ json: { statusCode: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] } } }];
const konteks = (o = {}) => [{ json: { riwayat: null, reminders: null, catatan_relevan: null, catatan_terbaru: null, pelajaran: null, sudah: 0, ...o } }];

function alurPesan(input, ctx, gem) {
  outputs = {};
  const k = run('Konfigurasi', input);
  if (!k[0].json.dariWebhook) return { jalur: 'jadwal' };
  const r = run('Router', k);
  if (!r.length) return { jalur: 'abaikan' };
  if (r[0].json.balasan) return { jalur: 'langsung', r: r[0].json };
  outputs['Ambil Konteks'] = ctx;
  const p = run('Siapkan Prompt', ctx);
  if (!p.length) return { jalur: 'duplikat' };
  const j = run('Proses Jawaban', gem);
  return { jalur: 'ai', r: r[0].json, p: p[0].json, j: j[0].json };
}

cek('Pemicu jadwal tidak masuk Router', () => {
  outputs = {};
  const k = run('Konfigurasi', [{ json: { timestamp: '2026-12-08T10:00:00+07:00', 'Day of week': 'Tuesday' } }]);
  assert.strictEqual(k[0].json.dariWebhook, false);
});
// ---- OpenClaw (OTAK = 'openclaw') ----
const ocOk = (text, status = 200) => [{ json: { statusCode: status, body: { choices: [{ message: { role: 'assistant', content: text } }], usage: { prompt_tokens: 1 } } } }];
cek('Konfigurasi default OTAK = openclaw + body OpenAI benar', () => {
  const a = alurPesan(pesan('halo'), konteks({ riwayat: [{ id: 1, role: 'user', pesan: 'U0' }, { id: 2, role: 'bot', pesan: 'B0' }] }), ocOk('{"balasan":"Halo!","aksi":[]}'));
  const b = a.p.openclawBody;
  assert.strictEqual(b.model, 'openclaw/default');
  assert.deepStrictEqual(b.messages.map(m => m.role), ['system', 'user', 'assistant', 'user']);
  assert.strictEqual(b.messages[3].content, 'halo');
  assert.match(b.messages[0].content, /FORMAT JAWABAN/);
  assert.ok(!('user' in b), 'tanpa field user -> stateless');
  assert.strictEqual(a.j.balasan, 'Halo!');
});
cek('OpenClaw: JSON terbungkus ```json + teks pengantar tetap terbaca & aksi jalan', () => {
  const a = alurPesan(pesan('ingatkan besok jam 7 kasih makan Mochi'), konteks(),
    ocOk('Oke!\n```json\n{"balasan":"Siap, aku catat ya.","aksi":[{"tipe":"buat_pengingat","pesan":"Kasih makan Mochi","pengulangan":"sekali","waktu":"2099-12-10 07:00"}]}\n```'));
  assert.match(a.j.sql, /INSERT INTO reminders/); assert.match(a.j.balasan, /Siap, aku catat ya\./); assert.match(a.j.balasan, /✅ Pengingat "Kasih makan Mochi"/);
});
cek('OpenClaw: 401 / 429 / timeout -> pesan error ramah, riwayat tetap disimpan', () => {
  let a = alurPesan(pesan('halo'), konteks(), [{ json: { statusCode: 401, body: { error: { message: 'Unauthorized' } } } }]);
  assert.match(a.j.balasan, /Token OpenClaw ditolak/); assert.match(a.j.sql, /processed_messages/);
  a = alurPesan(pesan('halo'), konteks(), [{ json: { statusCode: 429, body: { error: { message: 'upstream_quota_exhausted' } } } }]);
  assert.match(a.j.balasan, /batas kuota/);
  a = alurPesan(pesan('halo'), konteks(), [{ json: { error: { message: 'timeout of 90000ms exceeded' } } }]);
  assert.match(a.j.balasan, /Tidak bisa terhubung ke OpenClaw/);
});
cek('OpenClaw longgar: teks biasa panjang (kode) diteruskan apa adanya, tanpa aksi', () => {
  const panjang = 'Berikut contoh Python:\n```python\nprint("halo")\n```\n' + 'Penjelasan. '.repeat(400);
  const a = alurPesan(pesan('buatkan contoh kode python'), konteks(), ocOk(panjang));
  assert.ok(a.j.balasan.length > 4000, 'jawaban panjang tidak dipotong 3500');
  assert.match(a.j.balasan, /```python/); assert.ok(!/INSERT INTO reminders|notes_knowledge/.test(a.j.sql));
});
cek('OpenClaw longgar: teks + blok ```aksi``` -> aksi dijalankan, blok tidak dikirim ke WA', () => {
  const a = alurPesan(pesan('ingatkan besok jam 7 kasih makan Mochi'), konteks(),
    ocOk('Siap, aku ingatkan ya.\n\n```aksi\n[{"tipe":"buat_pengingat","pesan":"Kasih makan Mochi","pengulangan":"sekali","waktu":"2099-12-10 07:00"}]\n```'));
  assert.match(a.j.sql, /INSERT INTO reminders/); assert.ok(!/```aksi|buat_pengingat/.test(a.j.balasan));
  assert.match(a.j.balasan, /✅ Pengingat "Kasih makan Mochi"/);
  assert.match(a.p.openclawBody.messages[0].content, /KEMAMPUANMU/); assert.strictEqual(a.p.pakaiAksi, true);
  assert.ok(!/maksimal ±1200/.test(a.p.openclawBody.messages[0].content), 'batas 1200 karakter sudah dilepas');
});
cek('formatWa: isi blok kode tidak diubah, heading # di luar kode jadi tebal', () => {
  const a = alurPesan(pesan('kode'), konteks(), ocOk('## Judul\n```python\n# komentar\nx = 2**3\n```\n**tebal**'));
  assert.match(a.j.balasan, /^\*Judul\*/); assert.match(a.j.balasan, /# komentar\nx = 2\*\*3/); assert.match(a.j.balasan, /\*tebal\*$/);
});
cek('OpenClaw longgar: blok aksi rusak -> dilaporkan, tidak klaim tersimpan', () => {
  const a = alurPesan(pesan('ingatkan besok'), konteks(), ocOk('Siap!\n```aksi\n[{rusak\n```'));
  assert.match(a.j.balasan, /Tidak tersimpan/); assert.ok(!/INSERT INTO reminders/.test(a.j.sql));
});
cek('OpenClaw mode murni: tanpa perintah -> prompt tanpa aksi & aksi diabaikan', () => {
  const ori = node('Konfigurasi').parameters.jsCode;
  node('Konfigurasi').parameters.jsCode = ori.replace("MODE_CHAT: 'longgar'", "MODE_CHAT: 'murni'");
  try {
    let a = alurPesan(pesan('ingatkan besok jam 7 kasih makan Mochi'), konteks(),
      ocOk('Oke!\n```aksi\n[{"tipe":"buat_pengingat","pesan":"X","pengulangan":"sekali","waktu":"2099-12-10 07:00"}]\n```'));
    assert.strictEqual(a.p.pakaiAksi, false); assert.ok(!/KEMAMPUANMU/.test(a.p.openclawBody.messages[0].content));
    assert.match(a.p.openclawBody.messages[0].content, /\/ingat/); assert.ok(!/INSERT INTO reminders/.test(a.j.sql));
    a = alurPesan(pesan('/ingat besok jam 7 kasih makan Mochi'), konteks(),
      ocOk('Siap.\n```aksi\n[{"tipe":"buat_pengingat","pesan":"Kasih makan Mochi","pengulangan":"sekali","waktu":"2099-12-10 07:00"}]\n```'));
    assert.strictEqual(a.p.pakaiAksi, true); assert.match(a.j.sql, /INSERT INTO reminders/);
  } finally { node('Konfigurasi').parameters.jsCode = ori; }
});
cek('Koneksi workflow: Siapkan Prompt -> Pakai OpenClaw? -> OpenClaw/Gemini -> Proses Jawaban', () => {
  const c = wf.connections;
  assert.strictEqual(c['Siapkan Prompt'].main[0][0].node, 'Pakai OpenClaw?');
  assert.strictEqual(c['Pakai OpenClaw?'].main[0][0].node, 'OpenClaw');
  assert.strictEqual(c['Pakai OpenClaw?'].main[1][0].node, 'Gemini');
  assert.strictEqual(c['OpenClaw'].main[0][0].node, 'Proses Jawaban');
  assert.strictEqual(node('OpenClaw').credentials.httpHeaderAuth.name, 'OpenClaw Gateway');
});
// Jalur Gemini lama tetap jalan bila OTAK = 'gemini'
node('Konfigurasi').parameters.jsCode = node('Konfigurasi').parameters.jsCode.replace("OTAK: 'openclaw'", "OTAK: 'gemini'");

cek('Abaikan: fromMe, grup, orang asing, event lain', () => {
  assert.strictEqual(alurPesan(pesan('halo', { fromMe: true })).jalur, 'abaikan');
  assert.strictEqual(alurPesan(pesan('halo', { from: '120363@g.us' })).jalur, 'abaikan');
  assert.strictEqual(alurPesan(pesan('halo', { from: '628999@c.us' })).jalur, 'abaikan');
  assert.strictEqual(alurPesan(webhook({ id: 'x' }, 'session.status')).jalur, 'abaikan');
});
cek('Pesan media tanpa teks -> balasan langsung', () => {
  const a = alurPesan(pesan('', { hasMedia: true }));
  assert.strictEqual(a.jalur, 'langsung'); assert.match(a.r.balasan, /teks/);
});
cek('Pengirim format @lid dikenali lewat SenderAlt', () => {
  const a = alurPesan(pesan('halo', { from: '123456789@lid', _data: { Info: { SenderAlt: '6281234567890@s.whatsapp.net' } } }), konteks(), gemOk({ balasan: 'Halo!', aksi: [] }));
  assert.strictEqual(a.jalur, 'ai');
});
cek('Pesan duplikat (sudah diproses) berhenti', () => {
  assert.strictEqual(alurPesan(pesan('halo'), konteks({ sudah: 1 }), null).jalur, 'duplikat');
});
cek('SQL konteks aman dari injeksi (hex literal)', () => {
  const a = alurPesan(pesan("x'); DROP TABLE notes_knowledge; -- {{ $json }}"), konteks(), gemOk({ balasan: 'ok', aksi: [] }));
  const jahat = "x'); DROP TABLE notes_knowledge; -- {{ $json }}";
  assert.ok(!/DROP TABLE/.test(a.r.sqlKonteks) && !/DROP TABLE/.test(a.j.sql));
  assert.ok(a.r.sqlKonteks.includes(`X'${Buffer.from(jahat).toString('hex')}'`));
  assert.ok(a.j.sql.includes(`X'${Buffer.from(jahat).toString('hex')}'`));
  assert.ok(!/\{\{|\$json/.test(a.j.sql));
});
cek('Simpan catatan + chat history + processed', () => {
  const a = alurPesan(pesan('catat: wifi kantor lantai 3 namanya Kantor-Staff'), konteks(),
    gemOk({ balasan: '✅ **Dicatat**: wifi kantor', aksi: [{ tipe: 'simpan_catatan', jenis: 'pengetahuan', judul: 'WiFi kantor lt 3', isi: 'Nama WiFi lantai 3: Kantor-Staff', tags: 'wifi,kantor' }] }));
  assert.match(a.j.sql, /INSERT IGNORE INTO processed_messages/);
  assert.match(a.j.sql, /INSERT INTO notes_knowledge/);
  assert.strictEqual((a.j.sql.match(/INSERT INTO chat_history/g) || []).length, 2);
  assert.strictEqual(a.j.balasan, '✅ *Dicatat*: wifi kantor');   // ** -> *
});
cek('Pengingat sekali di masa depan -> next_run benar', () => {
  const besok = Date.now() + 26 * 3600e3;
  const t = new Date(besok + 7 * 3600e3).toISOString().slice(0, 10);
  const a = alurPesan(pesan('ingatkan besok jam 9 rapat'), konteks(),
    gemOk({ balasan: '✅ Oke', aksi: [{ tipe: 'buat_pengingat', pesan: 'Rapat', pengulangan: 'sekali', waktu: `${t} 09:00` }] }));
  assert.match(a.j.sql, new RegExp(`'sekali', _utf8mb4 X'${Buffer.from(t + ' 09:00').toString('hex')}'`));
});
cek('Pengingat waktu lampau / tidak valid -> ditolak dengan peringatan', () => {
  const a = alurPesan(pesan('ingatkan kemarin'), konteks(),
    gemOk({ balasan: 'Oke', aksi: [{ tipe: 'buat_pengingat', pesan: 'X', pengulangan: 'sekali', waktu: '2020-01-01 09:00' }, { tipe: 'buat_pengingat', pesan: 'Y', pengulangan: 'sekali', waktu: '2026-02-31 09:00' }] }));
  assert.ok(!/INSERT INTO reminders/.test(a.j.sql));
  assert.match(a.j.balasan, /Tidak tersimpan/); assert.match(a.j.balasan, /sudah lewat/); assert.match(a.j.balasan, /belum jelas/);
});
cek('Pengingat berulang Sen-Jum 08:00 + ubah/hapus hanya id yang dikenal', () => {
  const a = alurPesan(pesan('tiap hari kerja jam 8 minum obat; hapus pengingat 99; jeda pengingat 5'),
    konteks({ reminders: [{ id: 5, pesan: '{ABSEN}', pengulangan: 'berulang', jam: '10:00', hari: '1,2,3,4,5', aktif: 1, next_run: '2026-12-09 10:00' }] }),
    gemOk({ balasan: 'Siap', aksi: [
      { tipe: 'buat_pengingat', pesan: 'Minum obat', pengulangan: 'berulang', jam: '8.00', hari: [5, 1, 2, 3, 4, 4] },
      { tipe: 'hapus_pengingat', id: 99 },
      { tipe: 'ubah_pengingat', id: 5, aktif: false },
    ] }));
  assert.match(a.j.sql, new RegExp(`'berulang', _utf8mb4 X'${Buffer.from('08:00:00').toString('hex')}', _utf8mb4 X'${Buffer.from('1,2,3,4,5').toString('hex')}'`));
  assert.ok(!/DELETE FROM reminders/.test(a.j.sql));
  assert.match(a.j.sql, /UPDATE reminders SET .*aktif=0 WHERE id=5 AND user_id=/);
  assert.match(a.j.balasan, /id 99 tidak dikenal/); assert.match(a.j.balasan, /Berhasil:/);
});
cek('BUG 08-12: jam berulang ditaruh di "waktu" / format bebas -> tetap terbaca', () => {
  for (const [jam, waktu, harap] of [[null, '16:00', '16:00'], [null, '2026-12-09 16:00', '16:00'], ['16', null, '16:00'], ['4.30', null, '04:30'], ['16:00:00', null, '16:00']]) {
    const a = alurPesan(pesan('Ingatkan saya absen pulang setiap jam 4 sore hari senin sampai jumat'), konteks(),
      gemOk({ balasan: 'Siap', aksi: [{ tipe: 'buat_pengingat', pesan: 'Absen pulang', pengulangan: 'berulang', jam, waktu, hari: [1, 2, 3, 4, 5] }] }));
    assert.match(a.j.sql, new RegExp(`X'${Buffer.from(harap + ':00').toString('hex')}'`), `jam=${jam} waktu=${waktu}`);
    assert.ok(!/Tidak tersimpan/.test(a.j.balasan));
    assert.match(a.j.balasan, new RegExp(`Senin–Jumat jam ${harap}`));
  }
});
cek('Pengulangan kosong + ada hari -> dianggap berulang', () => {
  const a = alurPesan(pesan('tiap senin jam 8 laporan'), konteks(), gemOk({ balasan: 'Siap', aksi: [{ tipe: 'buat_pengingat', pesan: 'Laporan', pengulangan: null, jam: '08:00', hari: [1] }] }));
  assert.match(a.j.sql, /'berulang'/);
});
cek('Jam tidak ada sama sekali -> balasan TIDAK mengklaim berhasil', () => {
  const a = alurPesan(pesan('ingatkan absen pulang senin-jumat'), konteks(),
    gemOk({ balasan: '✅ Pengingat absen pulang sudah aktif!', aksi: [{ tipe: 'buat_pengingat', pesan: 'Absen pulang', pengulangan: 'berulang', hari: [1, 2, 3, 4, 5] }] }));
  assert.ok(!/sudah aktif/.test(a.j.balasan), a.j.balasan);
  assert.match(a.j.balasan, /Tidak tersimpan/); assert.match(a.j.balasan, /jamnya belum jelas/);
  assert.ok(!/INSERT INTO reminders/.test(a.j.sql));
});
cek('Campuran berhasil + gagal -> dua-duanya dilaporkan apa adanya', () => {
  const a = alurPesan(pesan('x'), konteks(), gemOk({ balasan: 'Semua beres!', aksi: [
    { tipe: 'buat_pengingat', pesan: 'A', pengulangan: 'berulang', jam: '09:00', hari: [1] },
    { tipe: 'buat_pengingat', pesan: 'B', pengulangan: 'sekali', waktu: '2020-01-01 09:00' }] }));
  assert.ok(!/Semua beres/.test(a.j.balasan)); assert.match(a.j.balasan, /Berhasil:[\s\S]*"A"/); assert.match(a.j.balasan, /"B": waktu .* sudah lewat/);
});
cek('Pengingat kembar (sama pesan/jam/hari) tidak dibuat ulang', () => {
  const a = alurPesan(pesan('ingatkan absen pulang jam 4 sore senin-jumat'),
    konteks({ reminders: [{ id: 2, pesan: 'Absen pulang', pengulangan: 'berulang', jam: '16:00', hari: '1,2,3,4,5', aktif: 1, next_run: '2026-12-09 16:00' }] }),
    gemOk({ balasan: 'Siap', aksi: [{ tipe: 'buat_pengingat', pesan: 'absen pulang', pengulangan: 'berulang', jam: '16:00', hari: [5, 4, 3, 2, 1] }] }));
  assert.ok(!/INSERT INTO reminders/.test(a.j.sql)); assert.match(a.j.balasan, /sudah ada sebelumnya/);
});
cek('Permintaan Gemini: thinking dimatikan', () => {
  const a = alurPesan(pesan('halo'), konteks(), gemOk({ balasan: 'x', aksi: [] }));
  assert.deepStrictEqual(a.p.geminiBody.generationConfig.thinkingConfig, { thinkingBudget: 0 });
  assert.strictEqual(node('Gemini').parameters.options.timeout, 30000);
});
cek('Catat pelajaran + prompt memuat pelajaran & pengingat dijeda', () => {
  const a = alurPesan(pesan('jangan pakai emoji berlebihan ya'),
    konteks({ pelajaran: [{ id: 1, pelajaran: 'Panggil user "Mas Ervik"' }], reminders: [{ id: 7, pesan: 'Bayar listrik', pengulangan: 'berulang', jam: '09:00', hari: '1', aktif: 0, next_run: null }] }),
    gemOk({ balasan: 'Siap', aksi: [{ tipe: 'catat_pelajaran', pelajaran: 'Hemat emoji' }] }));
  const sys = a.p.geminiBody.systemInstruction.parts[0].text;
  assert.match(sys, /Mas Ervik/); assert.match(sys, /id 7 \[DIJEDA\]/);
  assert.match(a.j.sql, /INSERT INTO self_improvement_logs/);
});
cek('Riwayat chat -> giliran user/model berurutan, diakhiri pesan baru', () => {
  const a = alurPesan(pesan('lalu?'), konteks({ riwayat: [{ id: 3, role: 'bot', pesan: 'B2' }, { id: 1, role: 'bot', pesan: 'B0' }, { id: 2, role: 'user', pesan: 'U1' }] }), gemOk({ balasan: 'x', aksi: [] }));
  const c = a.p.geminiBody.contents;
  assert.deepStrictEqual(c.map(x => x.role), ['user', 'model', 'user']);
  assert.strictEqual(c[2].parts[0].text, 'lalu?');
});
cek('Gemini 429 harian -> pesan kuota, riwayat tetap disimpan', () => {
  const a = alurPesan(pesan('halo'), konteks(), [{ json: { statusCode: 429, body: { error: { code: 429, message: 'quota', details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel' }] }] } } } }]);
  assert.match(a.j.balasan, /Kuota harian/); assert.match(a.j.sql, /processed_messages/);
});
cek('JSON Gemini rusak -> pesan ramah', () => {
  const a = alurPesan(pesan('halo'), konteks(), [{ json: { statusCode: 200, body: { candidates: [{ content: { parts: [{ text: '{rusak' }] } }] } } }]);
  assert.match(a.j.balasan, /tidak terbaca/);
});
cek('Cek Simpan: error DB -> kabari pengguna', () => {
  outputs['Proses Jawaban'] = [{ json: { chatId: 'c', balasan: 'Halo', sql: '' } }];
  const ok = run('Cek Simpan', [{ json: { success: true } }]);
  assert.strictEqual(ok[0].json.balasan, 'Halo');
  const e = run('Cek Simpan', [{ json: { message: "Table 'x' doesn't exist", itemIndex: 0 } }]);
  assert.match(e[0].json.balasan, /Gagal menyimpan/);
});

// ---- Pengingat ----
const WIB = 7 * 3600e3;
const fmt = ms => new Date(ms + WIB).toISOString().slice(0, 16).replace('T', ' ');
function alurJadwal(rows) {
  outputs = {};
  run('Konfigurasi', [{ json: { timestamp: 'x' } }]);
  const s = run('Siapkan Cek Pengingat', [{ json: {} }]);
  return { sql: s[0].json.sql, out: run('Proses Pengingat', rows.map(json => ({ json }))) };
}
cek('Query pengingat jatuh tempo memakai waktu WIB sekarang', () => {
  const { sql } = alurJadwal([]);
  assert.match(sql, new RegExp(Buffer.from(fmt(Date.now())).toString('hex')));
});
cek('Data awal (next_run NULL) -> dijadwalkan, tidak dikirim', () => {
  const { out } = alurJadwal([{ id: 1, user_id: 'ervik', pesan: '{ABSEN}', pengulangan: 'berulang', jam: '10:00', hari: '1,2,3,4,5', next_run: null }]);
  assert.strictEqual(out[0].json.kirim, false); assert.match(out[0].json.sql, /UPDATE reminders SET next_run=/);
});
cek('Absen jatuh tempo -> template acak + jadwal berikutnya hari kerja', () => {
  const { out } = alurJadwal([{ id: 1, user_id: 'ervik', pesan: '{ABSEN}', pengulangan: 'berulang', jam: '10:00', hari: '1,2,3,4,5', next_run: fmt(Date.now() - 30e3) }]);
  const j = out[0].json;
  assert.strictEqual(j.kirim, true); assert.strictEqual(j.chatId, '6281234567890@c.us'); assert.match(j.balasan, /absen berangkat/);
  const nr = Buffer.from(j.sql.match(/next_run=_utf8mb4 X'([0-9a-f]+)'/)[1], 'hex').toString();
  const d = new Date(nr.replace(' ', 'T') + ':00+07:00');
  assert.ok(d.getTime() > Date.now()); assert.ok(/10:00$/.test(nr));
  const dow = new Date(d.getTime() + WIB).getUTCDay(); assert.ok(dow >= 1 && dow <= 5, 'harus hari kerja: ' + nr);
});
cek('Pengingat sekali -> dikirim lalu nonaktif; telat >10 mnt diberi keterangan', () => {
  const { out } = alurJadwal([{ id: 2, user_id: 'ervik', pesan: 'Rapat', pengulangan: 'sekali', jam: null, hari: '1,2,3,4,5,6,7', next_run: fmt(Date.now() - 20 * 60e3) }]);
  assert.strictEqual(out[0].json.kirim, true); assert.match(out[0].json.balasan, /Rapat/); assert.match(out[0].json.balasan, /terlambat/);
  assert.match(out[0].json.sql, /aktif=0/);
});
cek('Berulang telat > 3 jam (n8n mati) -> tidak dikirim, dijadwal ulang', () => {
  const { out } = alurJadwal([{ id: 3, user_id: 'ervik', pesan: 'Minum obat', pengulangan: 'berulang', jam: '08:00', hari: '1,2,3,4,5,6,7', next_run: fmt(Date.now() - 5 * 3600e3) }]);
  assert.strictEqual(out[0].json.kirim, false); assert.match(out[0].json.sql, /next_run=/);
});
cek('Yang Dikirim hanya meneruskan kirim=true', () => {
  outputs['Proses Pengingat'] = [{ json: { kirim: true } }, { json: { kirim: false } }];
  assert.strictEqual(run('Yang Dikirim', []).length, 1);
});

console.log(`\n${lulus} cek lulus${process.exitCode ? ' — ADA YANG GAGAL' : ''}`);
