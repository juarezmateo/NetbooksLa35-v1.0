-- ============================================================================
-- Migración 005 — Responsable del daño: docente o administrador
-- ----------------------------------------------------------------------------
-- Agrega a `netbook_damages` el docente a cuyo cargo queda el daño:
--   * docente_id: vínculo fuerte mientras el docente exista.
--   * docente_ref: identificador histórico, se conserva si el docente se
--     elimina.
--   * docente_name: nombre para mostrar aunque el docente ya no exista.
--
-- NULL en docente_id significa que la responsabilidad es del administrador /
-- taller. Para los daños anteriores a esta migración, se hereda el docente del
-- préstamo asociado (si lo hay) para no cambiar el comportamiento existente.
--
-- Nunca borra registros. Las bases nuevas ya se crean con las columnas desde
-- `esquema_mysql.sql` y registran la versión 5.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

ALTER TABLE netbook_damages
  ADD COLUMN docente_id VARCHAR(64) NULL AFTER prestamo_ref,
  ADD COLUMN docente_ref VARCHAR(64) NULL AFTER docente_id,
  ADD COLUMN docente_name VARCHAR(255) NOT NULL DEFAULT '' AFTER docente_ref;

ALTER TABLE netbook_damages
  ADD KEY ix_danos_docente (docente_id),
  ADD KEY ix_danos_docente_ref (docente_ref);

ALTER TABLE netbook_damages
  ADD CONSTRAINT fk_danos_docente
    FOREIGN KEY (docente_id) REFERENCES docentes (id) ON DELETE SET NULL;

-- Daños históricos: el docente del préstamo pasa a ser el responsable.
UPDATE netbook_damages d
  JOIN prestamos p ON p.id = d.loan_id
   SET d.docente_id = p.docente_id,
       d.docente_ref = p.docente_id
 WHERE d.docente_id IS NULL
   AND p.docente_id IS NOT NULL;

UPDATE netbook_damages d
  JOIN docentes doc ON doc.id = d.docente_id
   SET d.docente_name = TRIM(CONCAT(doc.nombre, ' ', doc.apellido))
 WHERE d.docente_name = '';

INSERT IGNORE INTO schema_migrations (version, nombre, aplicada_en)
VALUES (5, 'Responsable docente o administrador en los daños',
        DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ'));
