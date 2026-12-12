-- ============================================================================
-- Migración 004 — Política de bloqueo por daños pendientes
-- ----------------------------------------------------------------------------
-- Agrega a la configuración la regla que decide si un docente con daños sin
-- reparar puede retirar nuevos equipos:
--   * 1 (predeterminado): bloquea el préstamo y muestra la alerta.
--   * 0: solo muestra la alerta y deja la decisión al administrador.
--
-- Nunca borra ni modifica los registros de daños. Las bases nuevas ya se crean
-- con la columna desde `esquema_mysql.sql` y registran la versión 4.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

ALTER TABLE configuracion
  ADD COLUMN politica_bloquear_danios_pendientes TINYINT NOT NULL DEFAULT 1
    AFTER politica_bloquear_vencidos;

ALTER TABLE configuracion
  ADD CONSTRAINT ck_config_bloquear_danios
    CHECK (politica_bloquear_danios_pendientes IN (0, 1));

INSERT IGNORE INTO schema_migrations (version, nombre, aplicada_en)
VALUES (4, 'Política de bloqueo por daños pendientes',
        DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ'));
