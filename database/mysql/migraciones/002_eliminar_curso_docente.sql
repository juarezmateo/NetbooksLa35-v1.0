-- ============================================================================
-- Migración 002 — Curso único del préstamo
-- ----------------------------------------------------------------------------
-- Elimina la columna `prestamos.curso_docente`. El curso que se conserva es
-- `curso_destino`, que se expone como `curso` en la API y en la aplicación.
--
-- Se ejecuta una sola vez sobre bases creadas con el esquema anterior. El
-- servidor comprueba la versión en `schema_migrations` y la existencia de la
-- columna antes de aplicarla. Las bases nuevas ya se crean sin la columna.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- Las vistas dependen de la columna, por eso se eliminan antes del ALTER.
DROP VIEW IF EXISTS vw_avisos;
DROP VIEW IF EXISTS vw_docentes;
DROP VIEW IF EXISTS vw_prestamos;
DROP VIEW IF EXISTS vw_notebooks;
DROP VIEW IF EXISTS vw_inventario;

ALTER TABLE prestamos DROP COLUMN curso_docente;

CREATE VIEW vw_inventario AS
SELECT
  c.id AS carro_id,
  c.nombre AS carro,
  COUNT(n.id) AS total,
  COALESCE(SUM(CASE WHEN n.estado = 'disponible' THEN 1 ELSE 0 END), 0) AS disponibles,
  COALESCE(SUM(CASE WHEN n.estado = 'prestada' THEN 1 ELSE 0 END), 0) AS prestadas
FROM carros c
LEFT JOIN notebooks n ON n.carro_id = c.id
GROUP BY c.id, c.nombre
ORDER BY c.id;

CREATE VIEW vw_notebooks AS
SELECT
  n.id,
  n.carro_id,
  c.nombre AS carro,
  n.numero,
  n.estado,
  n.prestamo_activo_id,
  p.docente_nombre,
  p.curso_destino AS curso
FROM notebooks n
JOIN carros c ON c.id = n.carro_id
LEFT JOIN prestamos p ON p.id = n.prestamo_activo_id
ORDER BY n.carro_id, n.numero;

CREATE VIEW vw_prestamos AS
SELECT
  p.id,
  p.docente_id,
  p.docente_nombre,
  p.docente_email,
  p.curso_destino AS curso,
  p.carro_id,
  COALESCE(c.nombre, CONCAT('Carro ', p.carro_ref)) AS carro,
  p.carro_ref,
  p.fecha_prestamo,
  p.fecha_devolucion,
  p.estado,
  p.observaciones,
  p.es_prueba,
  (SELECT COUNT(*) FROM prestamo_items i WHERE i.prestamo_id = p.id) AS total_equipos,
  (SELECT COUNT(*) FROM prestamo_items i WHERE i.prestamo_id = p.id AND i.devuelta = 0) AS equipos_pendientes,
  (SELECT COUNT(*) FROM prestamo_items i WHERE i.prestamo_id = p.id AND i.devuelta = 1) AS equipos_devueltos,
  DATEDIFF(
    DATE(UTC_TIMESTAMP() - INTERVAL 3 HOUR),
    DATE(LEFT(p.fecha_prestamo, 10))
  ) AS dias_desde_prestamo
FROM prestamos p
LEFT JOIN carros c ON c.id = p.carro_id
ORDER BY p.fecha_prestamo DESC, p.id DESC;

CREATE VIEW vw_docentes AS
SELECT
  d.id,
  d.nombre,
  d.apellido,
  CONCAT(d.nombre, ' ', d.apellido) AS nombre_completo,
  d.email,
  d.activo,
  d.firma_data_url,
  d.creado,
  d.actualizado,
  (SELECT GROUP_CONCAT(dc.curso ORDER BY dc.orden, dc.curso SEPARATOR ', ')
     FROM docente_cursos dc
    WHERE dc.docente_id = d.id) AS cursos,
  (SELECT COUNT(*)
     FROM prestamo_items i
     JOIN prestamos p ON p.id = i.prestamo_id
    WHERE p.docente_id = d.id AND i.devuelta = 0) AS equipos_pendientes
FROM docentes d;

CREATE VIEW vw_avisos AS
SELECT
  a.id,
  a.prestamo_id,
  p.docente_nombre,
  p.curso_destino,
  a.email,
  a.asunto,
  a.metodo,
  a.estado,
  a.error,
  a.fecha,
  (SELECT COUNT(*) FROM aviso_notebooks an WHERE an.aviso_id = a.id) AS total_notebooks
FROM avisos a
JOIN prestamos p ON p.id = a.prestamo_id
ORDER BY a.fecha DESC, a.id DESC;

INSERT IGNORE INTO schema_migrations (version, nombre, aplicada_en)
VALUES (2, 'Curso único del préstamo y vistas ordenadas',
        DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ'));
