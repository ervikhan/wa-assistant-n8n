// ===== SIAPKAN CEK PENGINGAT: query pengingat yang jatuh tempo (waktu WIB dihitung di n8n) =====
const now = fmtWib(Date.now());
return [{ json: { sql: `SELECT id, user_id, pesan, pengulangan, TIME_FORMAT(jam,'%H:%i') AS jam, hari, DATE_FORMAT(next_run,'%Y-%m-%d %H:%i') AS next_run FROM reminders WHERE aktif=1 AND (next_run IS NULL OR next_run <= ${sq(now)}) ORDER BY next_run LIMIT 50` } }];
