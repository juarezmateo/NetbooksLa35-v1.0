-- ============================================================================
-- Migración 006 — Corrección de daños sin borrar
-- ----------------------------------------------------------------------------
-- Permite corregir un daño sin borrarlo:
--   * editado_en: fecha de la última edición de descripción o categoría.
--     El motivo y el valor anterior quedan en la auditoría.
--   * anulado_en / anulado_motivo: el daño se anula por error de carga. Queda
--     visible (tachado) y deja de contar como pendiente.
--   * estado 'anulado' se agrega al check de estados.
--
-- Nunca borra registros. Las bases nuevas ya se crean con estos cambios desde
-- `esquema_mysql.sql` y registran la versión 6.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

ALTER TABLE netbook_damages
  ADD COLUMN editado_en VARCHAR(32) NULL AFTER repaired_at,
  ADD COLUMN anulado_en VARCHAR(32) NULL AFTER editado_en,
  ADD COLUMN anulado_motivo VARCHAR(255) NULL AFTER anulado_en;

ALTER TABLE netbook_damages DROP CONSTRAINT ck_danos_estado;

ALTER TABLE netbook_damages
  ADD CONSTRAINT ck_danos_estado
    CHECK (status IN ('pendiente', 'en_reparacion', 'reparado', 'anulado'));

INSERT IGNORE INTO schema_migrations (version, nombre, aplicada_en)
VALUES (6, 'Corrección de daños sin borrar',
        DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ'));
