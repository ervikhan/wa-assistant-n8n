// ===== ROUTER: saring pesan masuk dari WAHA =====
const CONFIG = $('Konfigurasi').first().json.CONFIG;
const raw = $('Konfigurasi').first().json.input;
const body = raw.body || raw;
if (body.event !== 'message') return [];
const p = body.payload || {};
if (p.fromMe) return [];                               // anti-loop: pesan dari bot sendiri
const from = String(p.from || '');
if (!/@(c\.us|s\.whatsapp\.net|lid)$/.test(from)) return []; // abaikan grup, status, channel
const info = (p._data && p._data.Info) || {};
const kandidat = [from, p.participant, info.Sender, info.SenderAlt, info.Chat]
  .filter(Boolean).map(x => String(x).split('@')[0].split(':')[0]);
const user = CONFIG.USERS.find(u => kandidat.includes(String(u.nomor)) || (u.lid && kandidat.includes(String(u.lid))));
if (!user) return [];                                  // bukan pengguna terdaftar -> diam

const messageId = String(p.id || '');
if (!messageId) return [];
const text = String(p.body || '').trim();
const base = { userId: user.id, nama: user.nama, chatId: from, messageId };
if (!text) {
  return [{ json: { ...base, text: '', balasan: p.hasMedia
    ? '🙏 Maaf, saat ini aku baru bisa membaca pesan *teks*. Tolong ketik pesannya ya.'
    : '🙏 Pesan kosong. Coba ketik lagi ya.' } }];
}
return [{ json: { ...base, text: text.slice(0, 4000), balasan: null,
  sqlKonteks: sqlKonteks(user.id, text) + `, (SELECT COUNT(*) FROM processed_messages WHERE message_id=${sq(messageId)}) AS sudah` } }];
