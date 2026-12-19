// ===== PROSES PENGINGAT: tentukan pesan yang dikirim + SQL pembaruan per pengingat =====
const CONFIG = $('Konfigurasi').first().json.CONFIG;
const now = Date.now();
const nowS = fmtWib(now);
const TERLAMBAT_MAKS = 3 * 3600 * 1000;   // pengingat berulang yang telat > 3 jam (n8n mati) tidak dikirim, hanya dijadwal ulang
const acak = arr => arr[Math.floor(Math.random() * arr.length)];
const out = [];

for (const it of $input.all()) {
  const x = it.json;
  if (!x || !x.id) continue;
  const id = sInt(x.id);
  const user = CONFIG.USERS.find(u => u.id === x.user_id);
  const hari = normHari(x.hari);

  // Baru dibuat dengan next_run kosong (mis. data awal schema.sql): hanya hitung jadwal, jangan kirim
  if (!x.next_run) {
    const nr = x.pengulangan === 'berulang' && parseJam(x.jam) ? nextRun(parseJam(x.jam), hari, now) : null;
    out.push({ json: { kirim: false, sql: nr ? `UPDATE reminders SET next_run=${sq(fmtWib(nr))} WHERE id=${id}` : `UPDATE reminders SET aktif=0 WHERE id=${id}` } });
    continue;
  }
  const jadwal = parseWib(x.next_run);
  const telat = jadwal ? now - jadwal : 0;

  let sql;
  if (x.pengulangan === 'berulang') {
    const jam = parseJam(x.jam);
    const nr = jam ? nextRun(jam, hari, now) : null;
    sql = nr ? `UPDATE reminders SET next_run=${sq(fmtWib(nr))}, last_sent=${sq(nowS)} WHERE id=${id}` : `UPDATE reminders SET aktif=0 WHERE id=${id}`;
  } else {
    sql = `UPDATE reminders SET aktif=0, next_run=NULL, last_sent=${sq(nowS)} WHERE id=${id}`;
  }

  if (!user || (x.pengulangan === 'berulang' && telat > TERLAMBAT_MAKS)) {
    out.push({ json: { kirim: false, sql } });
    continue;
  }
  const t = wibParts(now);
  let pesan = x.pesan === '{ABSEN}'
    ? acak(CONFIG.ABSEN).replace(/\{nama\}/g, user.nama).replace(/\{hari\}/g, NAMA_HARI[t.dow])
    : `⏰ *Pengingat*\n${x.pesan}`;
  if (x.pengulangan === 'sekali' && telat > 10 * 60 * 1000) pesan += `\n\n_(terlambat, seharusnya ${x.next_run} WIB)_`;
  out.push({ json: { kirim: true, chatId: `${user.nomor}@c.us`, balasan: pesan, sql } });
}
return out;
