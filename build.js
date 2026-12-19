// Membangun file workflow n8n (wa-assistant.json) dari src/*.js
// Pakai: node build.js
const fs = require('fs');
const crypto = require('crypto');
const rd = f => fs.readFileSync(__dirname + '/src/' + f, 'utf8');
const LIB = rd('lib.js');
const GEMLIB = rd('gemlib.js');
const uid = () => crypto.randomUUID();

const CRED = {
  mysql: { mySql: { id: 'CHANGE_ME', name: 'WA Assistant DB' } },
  gemini: { httpHeaderAuth: { id: 'CHANGE_ME', name: 'Gemini API Key' } },
  waha: { httpHeaderAuth: { id: 'CHANGE_ME', name: 'WAHA API Key' } },
  hook: { httpHeaderAuth: { id: 'CHANGE_ME', name: 'WAHA Webhook Secret' } },
  openclaw: { httpHeaderAuth: { id: 'CHANGE_ME', name: 'OpenClaw Gateway' } },
};
const KONF = "$('Konfigurasi').first().json.CONFIG";

const code = (name, js, pos, extra = {}) => ({ parameters: { jsCode: js }, id: uid(), name, type: 'n8n-nodes-base.code', typeVersion: 2, position: pos, ...extra });
const mysql = (name, query, pos, extra = {}) => ({
  parameters: { operation: 'executeQuery', query, options: extra.options || {} },
  id: uid(), name, type: 'n8n-nodes-base.mySql', typeVersion: 2.4, position: pos, credentials: CRED.mysql,
  ...(extra.node || {}),
});
const cond = (left, op, type, right) => ({
  options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
  conditions: [{ id: uid(), leftValue: left, rightValue: right ?? '', operator: { type, operation: op, ...(right === undefined ? { singleValue: true } : {}) } }],
  combinator: 'and',
});
const iff = (name, left, pos) => ({ parameters: { conditions: cond(left, 'true', 'boolean'), options: {} }, id: uid(), name, type: 'n8n-nodes-base.if', typeVersion: 2.2, position: pos });
const gem = (name, model, pos, timeout) => ({
  parameters: {
    method: 'POST',
    url: `=https://generativelanguage.googleapis.com/v1beta/models/{{ ${KONF}.MODELS.${model} }}:generateContent`,
    authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
    sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.geminiBody) }}',
    options: { timeout, response: { response: { fullResponse: true, neverError: true, responseFormat: 'json' } } },
  },
  id: uid(), name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: pos,
  credentials: CRED.gemini, onError: 'continueRegularOutput',
});
// OpenClaw: OpenAI-compatible /v1/chat/completions (Header Auth: Authorization = "Bearer <token>")
const openclaw = (name, pos) => ({
  parameters: {
    method: 'POST',
    url: `={{ ${KONF}.OPENCLAW_URL }}/v1/chat/completions`,
    authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
    sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.openclawBody) }}',
    options: { timeout: 90000, response: { response: { fullResponse: true, neverError: true, responseFormat: 'json' } } },
  },
  id: uid(), name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: pos,
  credentials: CRED.openclaw, onError: 'continueRegularOutput',
});
const kirimWa = (name, pos) => ({
  parameters: {
    method: 'POST',
    url: `={{ ${KONF}.WAHA_URL }}/api/sendText`,
    authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
    sendBody: true, specifyBody: 'json',
    jsonBody: `={{ JSON.stringify({ session: ${KONF}.WAHA_SESSION, chatId: $json.chatId, text: $json.balasan, linkPreview: false }) }}`,
    options: { timeout: 30000 },
  },
  id: uid(), name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: pos,
  credentials: CRED.waha, retryOnFail: true, maxTries: 3, waitBetweenTries: 3000, onError: 'continueRegularOutput',
});

const nodes = [
  { parameters: { content: '## Asisten Pribadi WA\nWAHA → n8n → OpenClaw (atau Gemini) → MySQL `wa_assistant`.\nKonfigurasi (nomor, sesi WAHA, OTAK, model) ada di node **Konfigurasi**.\nKode dibangun dari `~/project/wa-assistant-n8n/src` (node build.js) — lihat PANDUAN.md.', height: 200, width: 420 },
    id: uid(), name: 'Catatan', type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: [-260, -260] },

  // ---- Alur 1: pesan masuk ----
  { parameters: { httpMethod: 'POST', path: 'wa-assistant', authentication: 'headerAuth', responseMode: 'onReceived', options: {} },
    id: uid(), name: 'Webhook WAHA', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, 0], webhookId: uid(), credentials: CRED.hook },
  // ---- Alur 2: pengingat tiap menit ----
  { parameters: { rule: { interval: [{ field: 'minutes', minutesInterval: 1 }] } },
    id: uid(), name: 'Tiap Menit', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.2, position: [0, 400] },

  code('Konfigurasi', rd('konfigurasi.js'), [220, 200]),
  iff('Dari Webhook?', '={{ $json.dariWebhook }}', [440, 200]),

  code('Router', LIB + '\n' + rd('router.js'), [660, 0]),
  iff('Balasan Langsung?', '={{ !!$json.balasan }}', [880, 0]),
  mysql('Ambil Konteks', '={{ $json.sqlKonteks }}', [1100, 100]),
  code('Siapkan Prompt', LIB + '\n' + rd('prompt.js'), [1320, 100]),
  iff('Pakai OpenClaw?', `={{ ${KONF}.OTAK === 'openclaw' }}`, [1430, 100]),
  openclaw('OpenClaw', [1980, 260]),
  gem('Gemini', 'agen', [1540, 100], 30000),
  iff('Perlu Cadangan?', '={{ !$json.statusCode || [400, 404, 429, 500, 503, 504].includes(Number($json.statusCode)) }}', [1760, 100]),
  code('Ulang Body', "return [{ json: { geminiBody: $('Siapkan Prompt').first().json.geminiBody } }];", [1980, 0]),
  gem('Gemini Cadangan', 'cadangan', [2200, 0], 60000),
  code('Proses Jawaban', LIB + '\n' + GEMLIB + '\n' + rd('jawaban.js'), [2420, 100]),
  mysql('Simpan', '={{ $json.sql }}', [2640, 100], { options: { queryBatching: 'transaction' }, node: { alwaysOutputData: true, onError: 'continueRegularOutput' } }),
  code('Cek Simpan', rd('cek-simpan.js'), [2860, 100]),
  kirimWa('Kirim Balasan', [3080, 100]),
  kirimWa('Kirim Langsung', [1100, -120]),

  code('Siapkan Cek Pengingat', LIB + '\n' + rd('cek-pengingat.js'), [660, 400]),
  mysql('Ambil Pengingat', '={{ $json.sql }}', [880, 400]),
  code('Proses Pengingat', LIB + '\n' + rd('pengingat.js'), [1100, 400]),
  mysql('Perbarui Jadwal', '={{ $json.sql }}', [1320, 400], { node: { onError: 'continueRegularOutput' } }),
  code('Yang Dikirim', "return $('Proses Pengingat').all().filter(i => i.json.kirim);", [1540, 400], { alwaysOutputData: false }),
  kirimWa('Kirim Pengingat', [1760, 400]),
];

const C = (...pairs) => pairs.reduce((o, [from, idx, to]) => {
  o[from] = o[from] || { main: [] };
  while (o[from].main.length <= idx) o[from].main.push([]);
  o[from].main[idx].push({ node: to, type: 'main', index: 0 });
  return o;
}, {});
const connections = C(
  ['Webhook WAHA', 0, 'Konfigurasi'],
  ['Tiap Menit', 0, 'Konfigurasi'],
  ['Konfigurasi', 0, 'Dari Webhook?'],
  ['Dari Webhook?', 0, 'Router'],
  ['Dari Webhook?', 1, 'Siapkan Cek Pengingat'],
  ['Router', 0, 'Balasan Langsung?'],
  ['Balasan Langsung?', 0, 'Kirim Langsung'],
  ['Balasan Langsung?', 1, 'Ambil Konteks'],
  ['Ambil Konteks', 0, 'Siapkan Prompt'],
  ['Siapkan Prompt', 0, 'Pakai OpenClaw?'],
  ['Pakai OpenClaw?', 0, 'OpenClaw'],
  ['Pakai OpenClaw?', 1, 'Gemini'],
  ['OpenClaw', 0, 'Proses Jawaban'],
  ['Gemini', 0, 'Perlu Cadangan?'],
  ['Perlu Cadangan?', 0, 'Ulang Body'],
  ['Perlu Cadangan?', 1, 'Proses Jawaban'],
  ['Ulang Body', 0, 'Gemini Cadangan'],
  ['Gemini Cadangan', 0, 'Proses Jawaban'],
  ['Proses Jawaban', 0, 'Simpan'],
  ['Simpan', 0, 'Cek Simpan'],
  ['Cek Simpan', 0, 'Kirim Balasan'],
  ['Siapkan Cek Pengingat', 0, 'Ambil Pengingat'],
  ['Ambil Pengingat', 0, 'Proses Pengingat'],
  ['Proses Pengingat', 0, 'Perbarui Jadwal'],
  ['Perbarui Jadwal', 0, 'Yang Dikirim'],
  ['Yang Dikirim', 0, 'Kirim Pengingat'],
);

// Validasi sederhana: semua koneksi menunjuk node yang ada, nama unik
const names = new Set(nodes.map(n => n.name));
if (names.size !== nodes.length) throw new Error('nama node ganda');
for (const [f, v] of Object.entries(connections)) for (const arr of v.main) for (const c of arr) if (!names.has(f) || !names.has(c.node)) throw new Error('koneksi salah: ' + f + ' -> ' + c.node);

const wf = {
  name: 'Asisten Pribadi WA (WAHA + OpenClaw)',
  nodes, connections, pinData: {},
  settings: { executionOrder: 'v1', saveDataErrorExecution: 'all', saveDataSuccessExecution: 'none', saveManualExecutions: true, timezone: 'Asia/Jakarta' },
  active: false, meta: { templateCredsSetupCompleted: false },
};
fs.writeFileSync(__dirname + '/wa-assistant.json', JSON.stringify(wf, null, 2));
console.log(`OK: wa-assistant.json (${nodes.length} node)`);
