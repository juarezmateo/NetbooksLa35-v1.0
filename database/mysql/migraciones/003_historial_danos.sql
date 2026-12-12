-- ============================================================================
-- Migración 003 — Historial permanente de daños por notebook
-- ----------------------------------------------------------------------------
-- Agrega dos tablas nuevas:
--   * netbook_damages: un registro por daño, nunca se sobrescribe.
--   * netbook_damage_photos: varias fotos por daño, guardadas como archivos
--     fuera de la base y servidas por /api/danos/foto/<archivo>.
--
-- Se ejecuta una sola vez sobre bases creadas con el esquema anterior. Las
-- bases nuevas ya se crean con las tablas y registran la versión 3 desde
-- `esquema_mysql.sql`.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

CREATE TABLE IF NOT EXISTS netbook_damages (
  id               VARCHAR(64) NOT NULL,
  -- Vínculo fuerte mientras la notebook exista. Si se elimina del inventario,
  -- se conserva el identificador histórico en notebook_ref.
  netbook_id       VARCHAR(64) NULL,
  notebook_ref     VARCHAR(64) NOT NULL,
  -- Préstamo durante el cual ocurrió el daño (opcional).
  loan_id          VARCHAR(64) NULL,
  prestamo_ref     VARCHAR(64) NULL,
  -- Administrador que registró el daño (opcional si el usuario ya no existe).
  reported_by      INT NULL,
  reported_by_name VARCHAR(255) NOT NULL DEFAULT '',
  reported_by_user VARCHAR(191) NOT NULL DEFAULT '',
  category         VARCHAR(32) NULL,
  description      TEXT NOT NULL,
  status           VARCHAR(16) NOT NULL DEFAULT 'pendiente',
  reported_at      VARCHAR(32) NOT NULL DEFAULT '',
  repaired_at      VARCHAR(32) NULL,
  creado           VARCHAR(32) NOT NULL DEFAULT '',
  actualizado      VARCHAR(32) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY ix_danos_notebook (netbook_id),
  KEY ix_danos_ref (notebook_ref),
  KEY ix_danos_fecha (reported_at),
  KEY ix_danos_estado (status),
  KEY ix_danos_prestamo (loan_id),
  CONSTRAINT fk_danos_notebook
    FOREIGN KEY (netbook_id) REFERENCES notebooks (id) ON DELETE SET NULL,
  CONSTRAINT fk_danos_prestamo
    FOREIGN KEY (loan_id) REFERENCES prestamos (id) ON DELETE SET NULL,
  CONSTRAINT fk_danos_admin
    FOREIGN KEY (reported_by) REFERENCES administradores (id) ON DELETE SET NULL,
  CONSTRAINT ck_danos_estado
    CHECK (status IN ('pendiente', 'en_reparacion', 'reparado')),
  CONSTRAINT ck_danos_categoria
    CHECK (category IS NULL OR category IN ('pantalla', 'teclado', 'bateria', 'carcasa', 'puerto', 'otro')),
  CONSTRAINT ck_danos_descripcion
    CHECK (CHAR_LENGTH(description) BETWEEN 10 AND 1000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS netbook_damage_photos (
  id         INT NOT NULL AUTO_INCREMENT,
  damage_id  VARCHAR(64) NOT NULL,
  file_path  VARCHAR(255) NOT NULL,
  created_at VARCHAR(32) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY ix_danos_fotos_dano (damage_id),
  UNIQUE KEY ux_danos_fotos_archivo (file_path),
  CONSTRAINT fk_danos_fotos_dano
    FOREIGN KEY (damage_id) REFERENCES netbook_damages (id) ON DELETE CASCADE,
  CONSTRAINT ck_danos_foto_archivo CHECK (CHAR_LENGTH(TRIM(file_path)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO schema_migrations (version, nombre, aplicada_en)
VALUES (3, 'Historial permanente de daños y fotos',
        DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ'));
