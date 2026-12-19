// ===== KONFIGURASI (edit di sini, lalu Save & Publish) =====
const CONFIG = {
  // Pengguna yang boleh memakai bot. nomor = format internasional tanpa + (62...).
  // lid = ID "@lid" WhatsApp (opsional, isi bila pesan masuk memakai @lid — lihat PANDUAN bagian 5).
  USERS: [
    { id: 'ervik', nama: 'Ervik', nomor: '628XXXXXXXXXX', lid: '' },
  ],
  WAHA_URL: 'http://<IP_SERVER>:3000',
  WAHA_SESSION: 'session_XXXX',
  // OTAK = 'openclaw' (gateway OpenClaw di <SERVER>) atau 'gemini' (langsung ke Google AI Studio)
  OTAK: 'openclaw',
  // MODE_CHAT (khusus OTAK openclaw):
  //   'longgar' = ngobrol bebas seperti Claude/Gemini + pengingat/catatan tetap otomatis dari kalimat biasa
  //   'murni'   = chat murni; pengingat/catatan hanya lewat perintah /ingat ... atau /catat ...
  MODE_CHAT: 'longgar',
  // OpenClaw: endpoint OpenAI-compatible. Token = credential n8n "OpenClaw Gateway" (Header Auth).
  // model "openclaw/default" = agent default (model asli diatur di OpenClaw, mis. bykitsune/claude-haiku-4.5).
  OPENCLAW_URL: 'http://<IP_SERVER>:18789',
  OPENCLAW_MODEL: 'openclaw/default',
  // Model Gemini (dipakai bila OTAK = 'gemini'): agen = utama, cadangan = bila utama 429/5xx/404
  MODELS: { agen: 'gemini-3.5-flash-lite', cadangan: 'gemini-2.5-flash' },
  NAMA_BOT: 'Ervik Bot',
  // Template pengingat absen (dipilih acak, tanpa AI)
  ABSEN: [
    '⏰ Selamat pagi, {nama}! Jangan lupa *absen berangkat* ya 🙏',
    '☀️ Pagi, {nama}! Sudah *absen berangkat* belum? Yuk absen dulu.',
    '📍 Reminder: *absen berangkat* hari {hari} 😊',
    '🕙 Jam 10.00 — waktunya *absen berangkat*, {nama}!',
  ],
};
// ===== AKHIR KONFIGURASI =====
// Teruskan konfigurasi + data pemicu ke node berikutnya
const j = $input.first().json;
return [{ json: { CONFIG, dariWebhook: !!(j.body || j.headers), input: j } }];
