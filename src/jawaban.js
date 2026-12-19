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
