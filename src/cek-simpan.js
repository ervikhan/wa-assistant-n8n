// ===== CEK SIMPAN: bila transaksi DB gagal, beri tahu pengguna (semua perubahan dibatalkan) =====
const j = $('Proses Jawaban').first().json;
const rows = $input.all().map(i => i.json);
const err = rows.find(x => x && (x.error || (x.message !== undefined && x.itemIndex !== undefined)));
if (!err) return [{ json: { chatId: j.chatId, balasan: j.balasan } }];
const msg = String(err.error?.message || err.message || JSON.stringify(err.error || err)).slice(0, 200);
return [{ json: { chatId: j.chatId, balasan: `⚠️ *Gagal menyimpan ke database*, semua perubahan dibatalkan.\n_${msg}_\n\n(Jawaban yang tadinya akan dikirim:)\n${j.balasan}`.slice(0, 3500) } }];
