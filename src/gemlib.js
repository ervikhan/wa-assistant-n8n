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
