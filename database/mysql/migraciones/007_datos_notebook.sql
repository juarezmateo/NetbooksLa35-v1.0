-- ============================================================================
-- Migración 007 — Datos editables de cada notebook
-- ----------------------------------------------------------------------------
-- Agrega campos generales que el administrador puede completar o corregir
-- desde el inventario:
--   * nombre  : alias visible del equipo (el id C19-NB01 sigue siendo el código
--               interno de inventario y no cambia).
--   * serie   : número de serie del fabricante.
--   * modelo  : marca y modelo.
--   * notas   : observaciones libres.
--
-- Las bases nuevas ya se crean con las columnas desde `esquema_mysql.sql` y
-- registran la versión 7.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

ALTER TABLE notebooks
  ADD COLUMN nombre VARCHAR(255) NOT NULL DEFAULT '' AFTER numero,
  ADD COLUMN serie  VARCHAR(191) NOT NULL DEFAULT '' AFTER nombre,
  ADD COLUMN modelo VARCHAR(191) NOT NULL DEFAULT '' AFTER serie,
  ADD COLUMN notas  TEXT NULL AFTER modelo;

INSERT IGNORE INTO schema_migrations (version, nombre, aplicada_en)
VALUES (7, 'Datos editables de cada notebook',
        DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ'));
