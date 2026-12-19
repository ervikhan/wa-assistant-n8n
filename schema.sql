-- =====================================================================
-- Asisten Pribadi WhatsApp — skema database `wa_assistant` (MySQL 8.0)
-- Server: <SERVER> <IP_SERVER>:3308 (container mariadb8)
-- Jalankan sebagai user admin MySQL. TIDAK menyentuh database lain.
-- =====================================================================

CREATE DATABASE IF NOT EXISTS wa_assistant
  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE wa_assistant;

-- Catatan & pengetahuan. Pencarian FULLTEXT parser ngram (cocok untuk Bahasa Indonesia).
CREATE TABLE IF NOT EXISTS notes_knowledge (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     VARCHAR(32)  NOT NULL,
  jenis       ENUM('catatan','pengetahuan','ide','tugas') NOT NULL DEFAULT 'catatan',
  judul       VARCHAR(200) NOT NULL,
  isi         TEXT         NOT NULL,
  tags        VARCHAR(300) NOT NULL DEFAULT '',
  hash        CHAR(64)     NOT NULL,              -- SHA2(isi) untuk cegah duplikat
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_user_hash (user_id, hash),
  KEY idx_user (user_id, id),
  FULLTEXT KEY ft_cari (judul, isi, tags) WITH PARSER ngram
) ENGINE=InnoDB;

-- Pengingat. Semua waktu dalam WIB (Asia/Jakarta), dihitung oleh n8n (bukan zona waktu MySQL).
CREATE TABLE IF NOT EXISTS reminders (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id      VARCHAR(32)  NOT NULL,
  pesan        VARCHAR(500) NOT NULL,             -- '{ABSEN}' = template absen acak
  pengulangan  ENUM('sekali','berulang') NOT NULL,
  jam          TIME         NULL,                 -- untuk 'berulang'
  hari         VARCHAR(20)  NOT NULL DEFAULT '1,2,3,4,5,6,7', -- 1=Senin ... 7=Minggu
  next_run     DATETIME     NULL,                 -- WIB
  last_sent    DATETIME     NULL,                 -- WIB
  aktif        TINYINT(1)   NOT NULL DEFAULT 1,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_due (aktif, next_run),
  KEY idx_user (user_id, aktif)
) ENGINE=InnoDB;

-- Pelajaran dari koreksi/preferensi pengguna (self-improvement), disertakan ke prompt.
CREATE TABLE IF NOT EXISTS self_improvement_logs (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     VARCHAR(32)  NOT NULL,
  pemicu      VARCHAR(500) NOT NULL DEFAULT '',   -- pesan pengguna yang memicu
  pelajaran   VARCHAR(500) NOT NULL,
  aktif       TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user (user_id, aktif, id)
) ENGINE=InnoDB;

-- Memori percakapan (n8n tidak punya node MySQL Chat Memory).
CREATE TABLE IF NOT EXISTS chat_history (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     VARCHAR(32)  NOT NULL,
  role        ENUM('user','bot') NOT NULL,
  pesan       TEXT         NOT NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user (user_id, id)
) ENGINE=InnoDB;

-- Anti balasan ganda (webhook terkirim 2x).
CREATE TABLE IF NOT EXISTS processed_messages (
  message_id  VARCHAR(191) NOT NULL PRIMARY KEY,
  user_id     VARCHAR(32)  NOT NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_created (created_at)
) ENGINE=InnoDB;

-- Data awal: pengingat absen berangkat Senin–Jumat 10:00 WIB (bisa diubah/dimatikan lewat chat).
-- next_run = NULL -> diisi otomatis oleh workflow pada menit pertama berjalan.
INSERT INTO reminders (user_id, pesan, pengulangan, jam, hari, next_run)
SELECT 'ervik', '{ABSEN}', 'berulang', '10:00:00', '1,2,3,4,5', NULL FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM reminders WHERE user_id='ervik' AND pesan='{ABSEN}');

-- ---------------------------------------------------------------------
-- User khusus untuk n8n (ganti <PASSWORD_KUAT>; JANGAN pakai user admin).
-- Akses hanya dari IP n8n <IP_N8N> dan hanya ke database ini.
-- Catatan: koneksi lewat docker-proxy bisa terlihat dari IP gateway bridge;
-- bila login ditolak, lihat PANDUAN bagian "Troubleshooting DB".
-- ---------------------------------------------------------------------
-- CREATE USER 'wa_assistant'@'<IP_N8N>' IDENTIFIED BY '<PASSWORD_KUAT>';
-- GRANT SELECT, INSERT, UPDATE, DELETE ON wa_assistant.* TO 'wa_assistant'@'<IP_N8N>';
