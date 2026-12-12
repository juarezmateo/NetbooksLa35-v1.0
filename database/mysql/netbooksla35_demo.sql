-- ============================================================================
-- NetbooksLa35 — Volcado MySQL/MariaDB para phpMyAdmin
-- Generado por database/exportar_mysql.py
-- Fecha: 2026-12-10 22:26:33Z
-- Filas exportadas: 440
-- ----------------------------------------------------------------------------
-- Importar en phpMyAdmin:
--   1. Abrir http://localhost/phpmyadmin
--   2. Pestaña «Importar» → elegir este archivo → Continuar.
-- O desde la consola de XAMPP:
--   mysql -u root -p < netbooksla35_demo.sql
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';
SET FOREIGN_KEY_CHECKS = 0;
SET SQL_MODE = 'NO_AUTO_VALUE_ON_ZERO';

CREATE DATABASE IF NOT EXISTS `netbooksla35`
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `netbooksla35`;

-- Se eliminan los objetos anteriores para que la importación sea repetible.
DROP VIEW IF EXISTS vw_avisos;
DROP VIEW IF EXISTS vw_docentes;
DROP VIEW IF EXISTS vw_prestamos;
DROP VIEW IF EXISTS vw_notebooks;
DROP VIEW IF EXISTS vw_inventario;
DROP TRIGGER IF EXISTS trg_item_ai;
DROP TRIGGER IF EXISTS trg_item_au;
DROP TRIGGER IF EXISTS trg_item_ad;
DROP TRIGGER IF EXISTS trg_prestamo_ad;
DROP TABLE IF EXISTS `auditoria`;
DROP TABLE IF EXISTS `comprobantes`;
DROP TABLE IF EXISTS `aviso_notebooks`;
DROP TABLE IF EXISTS `avisos`;
DROP TABLE IF EXISTS `netbook_damage_photos`;
DROP TABLE IF EXISTS `netbook_damages`;
DROP TABLE IF EXISTS `prestamo_item_fotos`;
DROP TABLE IF EXISTS `prestamo_items`;
DROP TABLE IF EXISTS `prestamos`;
DROP TABLE IF EXISTS `notebooks`;
DROP TABLE IF EXISTS `carros`;
DROP TABLE IF EXISTS `docente_cursos`;
DROP TABLE IF EXISTS `docentes`;
DROP TABLE IF EXISTS `administradores`;
DROP TABLE IF EXISTS `configuracion`;
DROP TABLE IF EXISTS `schema_migrations`;

-- ------------------------------ ESQUEMA ------------------------------------
-- ============================================================================
-- NetbooksLa35 — Esquema MySQL / MariaDB (XAMPP)
-- Sistema de Control de Préstamos de Netbooks
-- Escuela Técnica N.º 35 Ing. Eduardo Latzina
-- Versión de la aplicación: 1.7.4
-- ----------------------------------------------------------------------------
-- Esquema único de la aplicación (MySQL/MariaDB).
-- Se puede importar desde phpMyAdmin o desde la consola:
--
--   mysql -u root -p < database/mysql/netbooksla35_demo.sql
--
-- Para usar la aplicación directamente con MySQL:
--
--   pip install pymysql
--   python server.py
--
-- Notas:
--   * utf8mb4 para acentos, eñes y emojis.
--   * Las fechas se guardan como texto ISO 8601 UTC. Se mantiene VARCHAR(32)
--     por compatibilidad con los respaldos JSON que ya usa la aplicación.
--   * El préstamo tiene un único curso: `curso_destino` es el curso al que se
--     dirige la entrega. Los cursos del perfil del docente están en
--     `docente_cursos` y son independientes.
--   * La regla de un único préstamo activo por notebook se implementa con una
--     columna generada (notebook_activa) y un índice único.
--   * Los disparadores usan bloques DELIMITER, compatibles con phpMyAdmin.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- ------------------------------ Migraciones --------------------------------
CREATE TABLE IF NOT EXISTS schema_migrations (
  version     INT NOT NULL,
  nombre      VARCHAR(255) NOT NULL,
  aplicada_en VARCHAR(32) NOT NULL DEFAULT '',
  PRIMARY KEY (version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------ Configuración ------------------------------
CREATE TABLE IF NOT EXISTS configuracion (
  id                            INT NOT NULL,
  institucion_nombre            VARCHAR(255) NOT NULL,
  institucion_area              VARCHAR(255) NOT NULL,
  email_prueba                  VARCHAR(191) NOT NULL DEFAULT '',
  plantilla_asunto              TEXT NOT NULL,
  plantilla_cuerpo              MEDIUMTEXT NOT NULL,
  politica_bloquear_vencidos    TINYINT NOT NULL DEFAULT 1,
  politica_bloquear_danios_pendientes TINYINT NOT NULL DEFAULT 1,
  politica_limite_por_docente   INT NOT NULL DEFAULT 0,
  seguridad_minutos_inactividad INT NOT NULL DEFAULT 15,
  seguridad_max_intentos        INT NOT NULL DEFAULT 5,
  seguridad_minutos_bloqueo     INT NOT NULL DEFAULT 5,
  creado                        VARCHAR(32) NOT NULL DEFAULT '',
  actualizado                   VARCHAR(32) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  CONSTRAINT ck_config_id CHECK (id = 1),
  CONSTRAINT ck_config_bloquear CHECK (politica_bloquear_vencidos IN (0, 1)),
  CONSTRAINT ck_config_bloquear_danios CHECK (politica_bloquear_danios_pendientes IN (0, 1)),
  CONSTRAINT ck_config_limite CHECK (politica_limite_por_docente >= 0),
  CONSTRAINT ck_config_inactividad CHECK (seguridad_minutos_inactividad BETWEEN 10 AND 15),
  CONSTRAINT ck_config_intentos CHECK (seguridad_max_intentos BETWEEN 3 AND 10),
  CONSTRAINT ck_config_bloqueo CHECK (seguridad_minutos_bloqueo BETWEEN 1 AND 60)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------- Administradores ------------------------------
CREATE TABLE IF NOT EXISTS administradores (
  id            INT NOT NULL AUTO_INCREMENT,
  usuario       VARCHAR(191) NOT NULL,
  nombre        VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  activo        TINYINT NOT NULL DEFAULT 1,
  ultimo_acceso VARCHAR(32) NULL,
  creado        VARCHAR(32) NOT NULL DEFAULT '',
  actualizado   VARCHAR(32) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY ux_administradores_usuario (usuario),
  CONSTRAINT ck_admin_hash CHECK (CHAR_LENGTH(password_hash) >= 8),
  CONSTRAINT ck_admin_activo CHECK (activo IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------- Docentes ---------------------------------
CREATE TABLE IF NOT EXISTS docentes (
  id             VARCHAR(64) NOT NULL,
  nombre         VARCHAR(255) NOT NULL,
  apellido       VARCHAR(255) NOT NULL,
  email          VARCHAR(191) NOT NULL,
  activo         TINYINT NOT NULL DEFAULT 1,
  firma_data_url MEDIUMTEXT NULL,
  creado         VARCHAR(32) NOT NULL DEFAULT '',
  actualizado    VARCHAR(32) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY ux_docentes_email (email),
  KEY ix_docentes_activo (activo),
  CONSTRAINT ck_docente_nombre CHECK (CHAR_LENGTH(TRIM(nombre)) > 0),
  CONSTRAINT ck_docente_apellido CHECK (CHAR_LENGTH(TRIM(apellido)) > 0),
  CONSTRAINT ck_docente_email CHECK (CHAR_LENGTH(TRIM(email)) > 0),
  CONSTRAINT ck_docente_activo CHECK (activo IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS docente_cursos (
  docente_id VARCHAR(64) NOT NULL,
  curso      VARCHAR(128) NOT NULL,
  orden      INT NOT NULL DEFAULT 0,
  PRIMARY KEY (docente_id, curso),
  KEY ix_docente_cursos_curso (curso),
  CONSTRAINT fk_docente_cursos_docente
    FOREIGN KEY (docente_id) REFERENCES docentes (id) ON DELETE CASCADE,
  CONSTRAINT ck_curso CHECK (CHAR_LENGTH(TRIM(curso)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------- Carros ----------------------------------
CREATE TABLE IF NOT EXISTS carros (
  id          INT NOT NULL AUTO_INCREMENT,
  nombre      VARCHAR(255) NOT NULL,
  creado      VARCHAR(32) NOT NULL DEFAULT '',
  actualizado VARCHAR(32) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY ux_carros_nombre (nombre),
  CONSTRAINT ck_carro_nombre CHECK (CHAR_LENGTH(TRIM(nombre)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------- Préstamos --------------------------------
CREATE TABLE IF NOT EXISTS prestamos (
  id               VARCHAR(64) NOT NULL,
  docente_id       VARCHAR(64) NULL,
  docente_nombre   VARCHAR(255) NOT NULL,
  docente_email    VARCHAR(191) NOT NULL DEFAULT '',
  curso_destino    VARCHAR(128) NOT NULL,
  carro_id         INT NULL,
  carro_ref        INT NOT NULL DEFAULT 0,
  fecha_prestamo   VARCHAR(32) NOT NULL,
  fecha_devolucion VARCHAR(32) NULL,
  estado           VARCHAR(16) NOT NULL DEFAULT 'activo',
  observaciones    TEXT NOT NULL,
  es_prueba        TINYINT NOT NULL DEFAULT 0,
  creado           VARCHAR(32) NOT NULL DEFAULT '',
  actualizado      VARCHAR(32) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY ix_prestamos_docente (docente_id),
  KEY ix_prestamos_estado (estado),
  KEY ix_prestamos_fecha (fecha_prestamo),
  KEY ix_prestamos_carro (carro_ref),
  CONSTRAINT fk_prestamos_docente
    FOREIGN KEY (docente_id) REFERENCES docentes (id) ON DELETE SET NULL,
  CONSTRAINT fk_prestamos_carro
    FOREIGN KEY (carro_id) REFERENCES carros (id) ON DELETE SET NULL,
  CONSTRAINT ck_prestamo_nombre CHECK (CHAR_LENGTH(TRIM(docente_nombre)) > 0),
  CONSTRAINT ck_prestamo_curso_destino CHECK (CHAR_LENGTH(TRIM(curso_destino)) > 0),
  CONSTRAINT ck_prestamo_estado CHECK (estado IN ('activo', 'cerrado')),
  CONSTRAINT ck_prestamo_prueba CHECK (es_prueba IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------- Notebooks ---------------------------------
CREATE TABLE IF NOT EXISTS notebooks (
  id                 VARCHAR(64) NOT NULL,
  carro_id           INT NOT NULL,
  numero             INT NOT NULL,
  nombre             VARCHAR(255) NOT NULL DEFAULT '',
  serie              VARCHAR(191) NOT NULL DEFAULT '',
  modelo             VARCHAR(191) NOT NULL DEFAULT '',
  notas              TEXT NULL,
  estado             VARCHAR(16) NOT NULL DEFAULT 'disponible',
  prestamo_activo_id VARCHAR(64) NULL,
  creado             VARCHAR(32) NOT NULL DEFAULT '',
  actualizado        VARCHAR(32) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY ux_notebooks_carro_numero (carro_id, numero),
  KEY ix_notebooks_carro (carro_id),
  KEY ix_notebooks_estado (estado),
  KEY ix_notebooks_prestamo (prestamo_activo_id),
  CONSTRAINT fk_notebooks_carro
    FOREIGN KEY (carro_id) REFERENCES carros (id) ON DELETE RESTRICT,
  CONSTRAINT fk_notebooks_prestamo
    FOREIGN KEY (prestamo_activo_id) REFERENCES prestamos (id) ON DELETE SET NULL,
  CONSTRAINT ck_notebook_numero CHECK (numero BETWEEN 1 AND 99),
  CONSTRAINT ck_notebook_estado CHECK (estado IN ('disponible', 'prestada'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------- Ítems de préstamo -----------------------------
CREATE TABLE IF NOT EXISTS prestamo_items (
  id               INT NOT NULL AUTO_INCREMENT,
  prestamo_id      VARCHAR(64) NOT NULL,
  notebook_id      VARCHAR(64) NULL,
  notebook_ref     VARCHAR(64) NOT NULL,
  carro_id         INT NULL,
  carro_ref        INT NOT NULL DEFAULT 0,
  devuelta         TINYINT NOT NULL DEFAULT 0,
  fecha_devolucion VARCHAR(32) NULL,
  nota_danio       TEXT NULL,
  creado           VARCHAR(32) NOT NULL DEFAULT '',
  actualizado      VARCHAR(32) NOT NULL DEFAULT '',
  -- Índice único del equipo activo: impide prestar dos veces la misma notebook.
  -- Se calcula sobre `notebook_ref` (no sobre `notebook_id`) porque MariaDB no
  -- permite que una columna generada dependa de una columna con clave foránea.
  -- `notebook_ref` es obligatorio y usa el mismo identificador que `notebook_id`.
  notebook_activa  VARCHAR(64)
                   GENERATED ALWAYS AS (CASE WHEN devuelta = 0 THEN notebook_ref ELSE NULL END) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY ux_item_prestamo_notebook (prestamo_id, notebook_ref),
  UNIQUE KEY ux_item_activo_notebook (notebook_activa),
  KEY ix_items_prestamo (prestamo_id),
  KEY ix_items_notebook (notebook_id),
  KEY ix_items_carro (carro_ref),
  KEY ix_items_devuelta (devuelta),
  CONSTRAINT fk_items_prestamo
    FOREIGN KEY (prestamo_id) REFERENCES prestamos (id) ON DELETE CASCADE,
  CONSTRAINT fk_items_notebook
    FOREIGN KEY (notebook_id) REFERENCES notebooks (id) ON DELETE SET NULL,
  CONSTRAINT fk_items_carro
    FOREIGN KEY (carro_id) REFERENCES carros (id) ON DELETE SET NULL,
  CONSTRAINT ck_item_ref CHECK (CHAR_LENGTH(TRIM(notebook_ref)) > 0),
  CONSTRAINT ck_item_devuelta CHECK (devuelta IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS prestamo_item_fotos (
  id       INT NOT NULL AUTO_INCREMENT,
  item_id  INT NOT NULL,
  data_url MEDIUMTEXT NOT NULL,
  nombre   VARCHAR(255) NOT NULL DEFAULT 'foto.jpg',
  fecha    VARCHAR(32) NOT NULL DEFAULT '',
  creado   VARCHAR(32) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY ix_fotos_item (item_id),
  CONSTRAINT fk_fotos_item
    FOREIGN KEY (item_id) REFERENCES prestamo_items (id) ON DELETE CASCADE,
  CONSTRAINT ck_foto_data CHECK (CHAR_LENGTH(data_url) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------- Daños por notebook ---------------------------
-- Un registro por daño. No se actualiza el daño anterior: cada episodio crea
-- una fila nueva y se conserva aunque la notebook cambie de identificador o
-- se elimine del inventario (notebook_ref guarda el identificador histórico).
CREATE TABLE IF NOT EXISTS netbook_damages (
  id               VARCHAR(64) NOT NULL,
  netbook_id       VARCHAR(64) NULL,
  notebook_ref     VARCHAR(64) NOT NULL,
  loan_id          VARCHAR(64) NULL,
  prestamo_ref     VARCHAR(64) NULL,
  -- Docente a cuyo cargo queda el daño. NULL significa que la
  -- responsabilidad es del administrador / taller.
  docente_id       VARCHAR(64) NULL,
  docente_ref      VARCHAR(64) NULL,
  docente_name     VARCHAR(255) NOT NULL DEFAULT '',
  reported_by      INT NULL,
  reported_by_name VARCHAR(255) NOT NULL DEFAULT '',
  reported_by_user VARCHAR(191) NOT NULL DEFAULT '',
  category         VARCHAR(32) NULL,
  description      TEXT NOT NULL,
  status           VARCHAR(16) NOT NULL DEFAULT 'pendiente',
  reported_at      VARCHAR(32) NOT NULL DEFAULT '',
  repaired_at      VARCHAR(32) NULL,
  editado_en       VARCHAR(32) NULL,
  anulado_en       VARCHAR(32) NULL,
  anulado_motivo   VARCHAR(255) NULL,
  creado           VARCHAR(32) NOT NULL DEFAULT '',
  actualizado      VARCHAR(32) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY ix_danos_notebook (netbook_id),
  KEY ix_danos_ref (notebook_ref),
  KEY ix_danos_fecha (reported_at),
  KEY ix_danos_estado (status),
  KEY ix_danos_prestamo (loan_id),
  KEY ix_danos_docente (docente_id),
  KEY ix_danos_docente_ref (docente_ref),
  CONSTRAINT fk_danos_notebook
    FOREIGN KEY (netbook_id) REFERENCES notebooks (id) ON DELETE SET NULL,
  CONSTRAINT fk_danos_prestamo
    FOREIGN KEY (loan_id) REFERENCES prestamos (id) ON DELETE SET NULL,
  CONSTRAINT fk_danos_docente
    FOREIGN KEY (docente_id) REFERENCES docentes (id) ON DELETE SET NULL,
  CONSTRAINT fk_danos_admin
    FOREIGN KEY (reported_by) REFERENCES administradores (id) ON DELETE SET NULL,
  CONSTRAINT ck_danos_estado
    CHECK (status IN ('pendiente', 'en_reparacion', 'reparado', 'anulado')),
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

-- --------------------------------- Avisos ----------------------------------
CREATE TABLE IF NOT EXISTS avisos (
  id          VARCHAR(64) NOT NULL,
  prestamo_id VARCHAR(64) NOT NULL,
  email       VARCHAR(191) NOT NULL DEFAULT '',
  asunto      VARCHAR(255) NOT NULL DEFAULT '',
  cuerpo      MEDIUMTEXT NOT NULL,
  metodo      VARCHAR(16) NOT NULL DEFAULT 'mailto',
  estado      VARCHAR(16) NOT NULL DEFAULT 'preparado',
  error       TEXT NULL,
  fecha       VARCHAR(32) NOT NULL DEFAULT '',
  creado      VARCHAR(32) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY ix_avisos_prestamo (prestamo_id),
  KEY ix_avisos_estado (estado),
  KEY ix_avisos_fecha (fecha),
  CONSTRAINT fk_avisos_prestamo
    FOREIGN KEY (prestamo_id) REFERENCES prestamos (id) ON DELETE CASCADE,
  CONSTRAINT ck_aviso_metodo CHECK (metodo IN ('mailto', 'emailjs', 'manual', 'otro')),
  CONSTRAINT ck_aviso_estado CHECK (estado IN ('preparado', 'enviado', 'fallido', 'cancelado'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS aviso_notebooks (
  aviso_id     VARCHAR(64) NOT NULL,
  notebook_id  VARCHAR(64) NULL,
  notebook_ref VARCHAR(64) NOT NULL,
  PRIMARY KEY (aviso_id, notebook_ref),
  KEY ix_aviso_notebooks_notebook (notebook_id),
  CONSTRAINT fk_aviso_nb_aviso
    FOREIGN KEY (aviso_id) REFERENCES avisos (id) ON DELETE CASCADE,
  CONSTRAINT fk_aviso_nb_notebook
    FOREIGN KEY (notebook_id) REFERENCES notebooks (id) ON DELETE SET NULL,
  CONSTRAINT ck_aviso_nb_ref CHECK (CHAR_LENGTH(TRIM(notebook_ref)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------ Comprobantes -------------------------------
CREATE TABLE IF NOT EXISTS comprobantes (
  id             INT NOT NULL AUTO_INCREMENT,
  prestamo_id    VARCHAR(64) NOT NULL,
  fecha          VARCHAR(32) NOT NULL DEFAULT '',
  firma_data_url MEDIUMTEXT NULL,
  usuario        VARCHAR(255) NOT NULL DEFAULT 'Sistema',
  creado         VARCHAR(32) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY ux_comprobantes_prestamo (prestamo_id),
  CONSTRAINT fk_comprobantes_prestamo
    FOREIGN KEY (prestamo_id) REFERENCES prestamos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------- Auditoría --------------------------------
CREATE TABLE IF NOT EXISTS auditoria (
  id          VARCHAR(64) NOT NULL,
  fecha       VARCHAR(32) NOT NULL DEFAULT '',
  usuario     VARCHAR(255) NOT NULL DEFAULT 'Sistema',
  accion      VARCHAR(255) NOT NULL,
  detalle     TEXT NOT NULL,
  prestamo_id VARCHAR(64) NULL,
  entidad     VARCHAR(64) NULL,
  entidad_id  VARCHAR(64) NULL,
  datos_json  MEDIUMTEXT NULL,
  creado      VARCHAR(32) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY ix_auditoria_fecha (fecha),
  KEY ix_auditoria_prestamo (prestamo_id),
  CONSTRAINT fk_auditoria_prestamo
    FOREIGN KEY (prestamo_id) REFERENCES prestamos (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ================================ VISTAS ===================================
DROP VIEW IF EXISTS vw_avisos;
DROP VIEW IF EXISTS vw_docentes;
DROP VIEW IF EXISTS vw_prestamos;
DROP VIEW IF EXISTS vw_notebooks;
DROP VIEW IF EXISTS vw_inventario;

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

-- Los registros históricos se leen del más reciente al más antiguo. La
-- aplicación vuelve a ordenar en memoria según la vista, pero el ORDER BY
-- deja el criterio explícito también en la base.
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

-- ============================== DISPARADORES ==============================
-- Se eliminan primero para poder recrearlos al reimportar el esquema.
DROP TRIGGER IF EXISTS trg_item_ai;
DROP TRIGGER IF EXISTS trg_item_au;
DROP TRIGGER IF EXISTS trg_item_ad;
DROP TRIGGER IF EXISTS trg_prestamo_ad;

DELIMITER $$

-- Los disparadores solo actualizan `notebooks`. El estado global del préstamo
-- (activo/cerrado) lo recalcula la aplicación y el importador con
-- `reconciliar()`. Así evitamos que un trigger sobre `prestamo_items` consulte
-- la misma tabla, operación que MySQL/MariaDB rechaza con el error 1442.

CREATE TRIGGER trg_item_ai
AFTER INSERT ON prestamo_items
FOR EACH ROW
BEGIN
  UPDATE notebooks
     SET estado = 'prestada',
         prestamo_activo_id = NEW.prestamo_id,
         actualizado = DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ')
   WHERE NEW.devuelta = 0
     AND NEW.notebook_id IS NOT NULL
     AND id = NEW.notebook_id;
END$$

CREATE TRIGGER trg_item_au
AFTER UPDATE ON prestamo_items
FOR EACH ROW
BEGIN
  IF OLD.devuelta <> NEW.devuelta THEN
    UPDATE notebooks
       SET estado = 'disponible',
           prestamo_activo_id = NULL,
           actualizado = DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ')
     WHERE NEW.devuelta = 1
       AND NEW.notebook_id IS NOT NULL
       AND id = NEW.notebook_id;

    UPDATE notebooks
       SET estado = 'prestada',
           prestamo_activo_id = NEW.prestamo_id,
           actualizado = DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ')
     WHERE NEW.devuelta = 0
       AND NEW.notebook_id IS NOT NULL
       AND id = NEW.notebook_id;
  END IF;
END$$

CREATE TRIGGER trg_item_ad
AFTER DELETE ON prestamo_items
FOR EACH ROW
BEGIN
  UPDATE notebooks
     SET estado = 'disponible',
         prestamo_activo_id = NULL,
         actualizado = DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ')
   WHERE OLD.devuelta = 0
     AND OLD.notebook_id IS NOT NULL
     AND id = OLD.notebook_id;
END$$

CREATE TRIGGER trg_prestamo_ad
AFTER DELETE ON prestamos
FOR EACH ROW
BEGIN
  UPDATE notebooks
     SET estado = 'disponible',
         prestamo_activo_id = NULL,
         actualizado = DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ')
   WHERE prestamo_activo_id = OLD.id;
END$$

DELIMITER ;

-- ============================== MIGRACIONES ================================
-- La versión 1 es el esquema inicial; la 2 unifica el curso del préstamo en
-- `curso_destino` y elimina la antigua columna `curso_docente`.
INSERT IGNORE INTO schema_migrations (version, nombre, aplicada_en)
VALUES
  (1, 'Esquema inicial NetbooksLa35 1.4.0',
   DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ')),
  (2, 'Curso único del préstamo y vistas ordenadas',
   DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ')),
  (3, 'Historial permanente de daños y fotos',
   DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ')),
  (4, 'Política de bloqueo por daños pendientes',
   DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ')),
  (5, 'Responsable docente o administrador en los daños',
   DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ')),
  (6, 'Corrección de daños sin borrar',
   DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ')),
  (7, 'Datos editables de cada notebook',
   DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%fZ'));

-- ------------------------------- DATOS -------------------------------------
START TRANSACTION;

-- datos_iniciales: 440 fila(s)
-- ============================================================================
-- NetbooksLa35 — Datos iniciales (configuración, catálogos y notebooks)
-- Semilla MySQL del proyecto. No depende de otros motores de base de datos.
-- ----------------------------------------------------------------------------
-- Este archivo forma parte de las semillas MySQL. Se importa después del
-- esquema (database/mysql/esquema_mysql.sql).
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- configuracion: 1 fila(s)
INSERT INTO `configuracion` (`id`, `institucion_nombre`, `institucion_area`, `email_prueba`, `plantilla_asunto`, `plantilla_cuerpo`, `politica_bloquear_vencidos`, `politica_limite_por_docente`, `seguridad_minutos_inactividad`, `seguridad_max_intentos`, `seguridad_minutos_bloqueo`, `creado`, `actualizado`) VALUES (1, 'Escuela Técnica N.º 35 Ing. Eduardo Latzina', 'Taller de Espacios Digitales', '', 'Recordatorio de devolución de notebook – Escuela Técnica N.º 35', 'Hola, {{docente}}:\n\nDesde el Taller de Espacios Digitales de la Escuela Técnica N.º 35 le informamos que, según nuestros registros, todavía no figura la devolución de {{notebooks}}, retirada{{plural}} {{fecha_texto}}.\n\nLe solicitamos verificar si el equipo ya fue devuelto o acercarse al taller para realizar la devolución correspondiente.\n\nSi ya realizó la devolución, puede ignorar este mensaje.\n\nSaludos,\nTaller de Espacios Digitales\n{{institucion}}.', 1, 0, 15, 5, 5, '2026-12-04T05:38:00.618Z', '2026-12-04T06:24:08.878Z');

-- administradores: 1 fila(s)
INSERT INTO `administradores` (`id`, `usuario`, `nombre`, `password_hash`, `activo`, `ultimo_acceso`, `creado`, `actualizado`) VALUES (1, 'admin', 'Administrador', '72710f65', 1, NULL, '2026-12-04T06:24:08.876Z', '2026-12-04T06:24:08.876Z');

-- docentes: 8 fila(s)

-- docente_cursos: 12 fila(s)

-- carros: 31 fila(s)
INSERT INTO `carros` (`id`, `nombre`, `creado`, `actualizado`) VALUES (13, 'Carro 13', '2026-12-04T06:24:08.878Z', '2026-12-04T06:24:08.878Z');
INSERT INTO `carros` (`id`, `nombre`, `creado`, `actualizado`) VALUES (14, 'Carro 14', '2026-12-04T06:24:08.878Z', '2026-12-04T06:24:08.878Z');
INSERT INTO `carros` (`id`, `nombre`, `creado`, `actualizado`) VALUES (19, 'Carro 19', '2026-12-04T06:24:08.878Z', '2026-12-04T06:24:08.878Z');
INSERT INTO `carros` (`id`, `nombre`, `creado`, `actualizado`) VALUES (20, 'Carro 20', '2026-12-04T06:24:08.878Z', '2026-12-04T06:24:08.878Z');
INSERT INTO `carros` (`id`, `nombre`, `creado`, `actualizado`) VALUES (21, 'Carro 21', '2026-12-04T06:24:08.878Z', '2026-12-04T06:24:08.878Z');
INSERT INTO `carros` (`id`, `nombre`, `creado`, `actualizado`) VALUES (22, 'Carro 22', '2026-12-04T06:24:08.878Z', '2026-12-04T06:24:08.878Z');
INSERT INTO `carros` (`id`, `nombre`, `creado`, `actualizado`) VALUES (24, 'Carro 24', '2026-12-04T06:24:08.878Z', '2026-12-04T06:24:08.878Z');
INSERT INTO `carros` (`id`, `nombre`, `creado`, `actualizado`) VALUES (25, 'Carro 25', '2026-12-04T06:24:08.878Z', '2026-12-04T06:24:08.878Z');
INSERT INTO `carros` (`id`, `nombre`, `creado`, `actualizado`) VALUES (26, 'Carro 26', '2026-12-04T06:24:08.878Z', '2026-12-04T06:24:08.878Z');
INSERT INTO `carros` (`id`, `nombre`, `creado`, `actualizado`) VALUES (27, 'Carro 27', '2026-12-04T06:24:08.878Z', '2026-12-04T06:24:08.878Z');
INSERT INTO `carros` (`id`, `nombre`, `creado`, `actualizado`) VALUES (28, 'Carro 28', '2026-12-04T06:24:08.878Z', '2026-12-04T06:24:08.878Z');
INSERT INTO `carros` (`id`, `nombre`, `creado`, `actualizado`) VALUES (29, 'Carro 29', '2026-12-04T06:24:08.878Z', '2026-12-04T06:24:08.878Z');
INSERT INTO `carros` (`id`, `nombre`, `creado`, `actualizado`) VALUES (30, 'Carro 30', '2026-12-04T06:24:08.878Z', '2026-12-04T06:24:08.878Z');
INSERT INTO `carros` (`id`, `nombre`, `creado`, `actualizado`) VALUES (31, 'Carro 31', '2026-12-04T06:24:08.878Z', '2026-12-04T06:24:08.878Z');

-- notebooks: 934 fila(s)
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB01', 13, 1, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB02', 13, 2, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB03', 13, 3, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB04', 13, 4, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB05', 13, 5, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB06', 13, 6, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB07', 13, 7, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB08', 13, 8, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB09', 13, 9, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB10', 13, 10, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB11', 13, 11, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB12', 13, 12, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB13', 13, 13, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB14', 13, 14, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB15', 13, 15, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB16', 13, 16, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB17', 13, 17, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB18', 13, 18, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB19', 13, 19, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB20', 13, 20, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB21', 13, 21, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB22', 13, 22, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB23', 13, 23, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB24', 13, 24, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB25', 13, 25, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB26', 13, 26, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB27', 13, 27, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB28', 13, 28, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB29', 13, 29, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C13-NB30', 13, 30, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB01', 14, 1, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB02', 14, 2, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB03', 14, 3, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB04', 14, 4, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB05', 14, 5, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB06', 14, 6, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB07', 14, 7, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB08', 14, 8, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB09', 14, 9, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB10', 14, 10, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB11', 14, 11, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB12', 14, 12, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB13', 14, 13, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB14', 14, 14, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB15', 14, 15, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB16', 14, 16, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB17', 14, 17, 'disponible', NULL, '2026-12-04T06:24:08.885Z', '2026-12-04T06:24:08.885Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB18', 14, 18, 'disponible', NULL, '2026-12-04T06:24:08.886Z', '2026-12-04T06:24:08.886Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB19', 14, 19, 'disponible', NULL, '2026-12-04T06:24:08.886Z', '2026-12-04T06:24:08.886Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB20', 14, 20, 'disponible', NULL, '2026-12-04T06:24:08.886Z', '2026-12-04T06:24:08.886Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB21', 14, 21, 'disponible', NULL, '2026-12-04T06:24:08.886Z', '2026-12-04T06:24:08.886Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB22', 14, 22, 'disponible', NULL, '2026-12-04T06:24:08.886Z', '2026-12-04T06:24:08.886Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB23', 14, 23, 'disponible', NULL, '2026-12-04T06:24:08.886Z', '2026-12-04T06:24:08.886Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB24', 14, 24, 'disponible', NULL, '2026-12-04T06:24:08.886Z', '2026-12-04T06:24:08.886Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB25', 14, 25, 'disponible', NULL, '2026-12-04T06:24:08.886Z', '2026-12-04T06:24:08.886Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB26', 14, 26, 'disponible', NULL, '2026-12-04T06:24:08.886Z', '2026-12-04T06:24:08.886Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB27', 14, 27, 'disponible', NULL, '2026-12-04T06:24:08.886Z', '2026-12-04T06:24:08.886Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB28', 14, 28, 'disponible', NULL, '2026-12-04T06:24:08.886Z', '2026-12-04T06:24:08.886Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB29', 14, 29, 'disponible', NULL, '2026-12-04T06:24:08.886Z', '2026-12-04T06:24:08.886Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C14-NB30', 14, 30, 'disponible', NULL, '2026-12-04T06:24:08.886Z', '2026-12-04T06:24:08.886Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB01', 19, 1, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB02', 19, 2, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB03', 19, 3, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB04', 19, 4, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB05', 19, 5, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB06', 19, 6, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB07', 19, 7, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB08', 19, 8, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB09', 19, 9, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB10', 19, 10, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB11', 19, 11, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB12', 19, 12, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB13', 19, 13, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB14', 19, 14, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB15', 19, 15, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB16', 19, 16, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB17', 19, 17, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB18', 19, 18, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB19', 19, 19, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB20', 19, 20, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB21', 19, 21, 'disponible', NULL, '2026-12-04T06:24:08.888Z', '2026-12-04T06:24:08.888Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB22', 19, 22, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB23', 19, 23, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB24', 19, 24, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB25', 19, 25, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB26', 19, 26, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB27', 19, 27, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB28', 19, 28, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB29', 19, 29, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C19-NB30', 19, 30, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB01', 20, 1, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB02', 20, 2, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB03', 20, 3, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB04', 20, 4, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB05', 20, 5, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB06', 20, 6, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB07', 20, 7, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB08', 20, 8, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB09', 20, 9, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB10', 20, 10, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB11', 20, 11, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB12', 20, 12, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB13', 20, 13, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB14', 20, 14, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB15', 20, 15, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB16', 20, 16, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB17', 20, 17, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB18', 20, 18, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB19', 20, 19, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB20', 20, 20, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB21', 20, 21, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB22', 20, 22, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB23', 20, 23, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB24', 20, 24, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB25', 20, 25, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB26', 20, 26, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB27', 20, 27, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB28', 20, 28, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB29', 20, 29, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C20-NB30', 20, 30, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB01', 21, 1, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB02', 21, 2, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB03', 21, 3, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB04', 21, 4, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB05', 21, 5, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB06', 21, 6, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB07', 21, 7, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB08', 21, 8, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB09', 21, 9, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB10', 21, 10, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB11', 21, 11, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB12', 21, 12, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB13', 21, 13, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB14', 21, 14, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB15', 21, 15, 'disponible', NULL, '2026-12-04T06:24:08.889Z', '2026-12-04T06:24:08.889Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB16', 21, 16, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB17', 21, 17, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB18', 21, 18, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB19', 21, 19, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB20', 21, 20, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB21', 21, 21, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB22', 21, 22, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB23', 21, 23, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB24', 21, 24, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB25', 21, 25, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB26', 21, 26, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB27', 21, 27, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB28', 21, 28, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB29', 21, 29, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C21-NB30', 21, 30, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB01', 22, 1, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB02', 22, 2, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB03', 22, 3, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB04', 22, 4, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB05', 22, 5, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB06', 22, 6, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB07', 22, 7, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB08', 22, 8, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB09', 22, 9, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB10', 22, 10, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB11', 22, 11, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB12', 22, 12, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB13', 22, 13, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB14', 22, 14, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB15', 22, 15, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB16', 22, 16, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB17', 22, 17, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB18', 22, 18, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB19', 22, 19, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB20', 22, 20, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB21', 22, 21, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB22', 22, 22, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB23', 22, 23, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB24', 22, 24, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB25', 22, 25, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB26', 22, 26, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB27', 22, 27, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB28', 22, 28, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB29', 22, 29, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C22-NB30', 22, 30, 'disponible', NULL, '2026-12-04T06:24:08.890Z', '2026-12-04T06:24:08.890Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB01', 24, 1, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB02', 24, 2, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB03', 24, 3, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB04', 24, 4, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB05', 24, 5, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB06', 24, 6, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB07', 24, 7, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB08', 24, 8, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB09', 24, 9, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB10', 24, 10, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB11', 24, 11, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB12', 24, 12, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB13', 24, 13, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB14', 24, 14, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB15', 24, 15, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB16', 24, 16, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB17', 24, 17, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB18', 24, 18, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB19', 24, 19, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB20', 24, 20, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB21', 24, 21, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB22', 24, 22, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB23', 24, 23, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB24', 24, 24, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB25', 24, 25, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB26', 24, 26, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB27', 24, 27, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB28', 24, 28, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB29', 24, 29, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C24-NB30', 24, 30, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB01', 25, 1, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB02', 25, 2, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB03', 25, 3, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB04', 25, 4, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB05', 25, 5, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB06', 25, 6, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB07', 25, 7, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB08', 25, 8, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB09', 25, 9, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB10', 25, 10, 'disponible', NULL, '2026-12-04T06:24:08.891Z', '2026-12-04T06:24:08.891Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB11', 25, 11, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB12', 25, 12, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB13', 25, 13, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB14', 25, 14, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB15', 25, 15, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB16', 25, 16, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB17', 25, 17, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB18', 25, 18, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB19', 25, 19, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB20', 25, 20, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB21', 25, 21, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB22', 25, 22, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB23', 25, 23, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB24', 25, 24, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB25', 25, 25, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB26', 25, 26, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB27', 25, 27, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB28', 25, 28, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB29', 25, 29, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C25-NB30', 25, 30, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB01', 26, 1, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB02', 26, 2, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB03', 26, 3, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB04', 26, 4, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB05', 26, 5, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB06', 26, 6, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB07', 26, 7, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB08', 26, 8, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB09', 26, 9, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB10', 26, 10, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB11', 26, 11, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB12', 26, 12, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB13', 26, 13, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB14', 26, 14, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB15', 26, 15, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB16', 26, 16, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB17', 26, 17, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB18', 26, 18, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB19', 26, 19, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB20', 26, 20, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB21', 26, 21, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB22', 26, 22, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB23', 26, 23, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB24', 26, 24, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB25', 26, 25, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB26', 26, 26, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB27', 26, 27, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB28', 26, 28, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB29', 26, 29, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C26-NB30', 26, 30, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB01', 27, 1, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB02', 27, 2, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB03', 27, 3, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB04', 27, 4, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB05', 27, 5, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB06', 27, 6, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB07', 27, 7, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB08', 27, 8, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB09', 27, 9, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB10', 27, 10, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB11', 27, 11, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB12', 27, 12, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB13', 27, 13, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB14', 27, 14, 'disponible', NULL, '2026-12-04T06:24:08.892Z', '2026-12-04T06:24:08.892Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB15', 27, 15, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB16', 27, 16, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB17', 27, 17, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB18', 27, 18, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB19', 27, 19, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB20', 27, 20, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB21', 27, 21, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB22', 27, 22, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB23', 27, 23, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB24', 27, 24, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB25', 27, 25, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB26', 27, 26, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB27', 27, 27, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB28', 27, 28, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB29', 27, 29, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C27-NB30', 27, 30, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB01', 28, 1, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB02', 28, 2, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB03', 28, 3, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB04', 28, 4, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB05', 28, 5, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB06', 28, 6, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB07', 28, 7, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB08', 28, 8, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB09', 28, 9, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB10', 28, 10, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB11', 28, 11, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB12', 28, 12, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB13', 28, 13, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB14', 28, 14, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB15', 28, 15, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB16', 28, 16, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB17', 28, 17, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB18', 28, 18, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB19', 28, 19, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB20', 28, 20, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB21', 28, 21, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB22', 28, 22, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB23', 28, 23, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB24', 28, 24, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB25', 28, 25, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB26', 28, 26, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB27', 28, 27, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB28', 28, 28, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB29', 28, 29, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C28-NB30', 28, 30, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB01', 29, 1, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB02', 29, 2, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB03', 29, 3, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB04', 29, 4, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB05', 29, 5, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB06', 29, 6, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB07', 29, 7, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB08', 29, 8, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB09', 29, 9, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB10', 29, 10, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB11', 29, 11, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB12', 29, 12, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB13', 29, 13, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB14', 29, 14, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB15', 29, 15, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB16', 29, 16, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB17', 29, 17, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB18', 29, 18, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB19', 29, 19, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB20', 29, 20, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB21', 29, 21, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB22', 29, 22, 'disponible', NULL, '2026-12-04T06:24:08.893Z', '2026-12-04T06:24:08.893Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB23', 29, 23, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB24', 29, 24, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB25', 29, 25, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB26', 29, 26, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB27', 29, 27, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB28', 29, 28, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB29', 29, 29, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C29-NB30', 29, 30, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB01', 30, 1, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB02', 30, 2, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB03', 30, 3, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB04', 30, 4, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB05', 30, 5, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB06', 30, 6, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB07', 30, 7, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB08', 30, 8, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB09', 30, 9, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB10', 30, 10, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB11', 30, 11, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB12', 30, 12, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB13', 30, 13, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB14', 30, 14, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB15', 30, 15, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB16', 30, 16, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB17', 30, 17, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB18', 30, 18, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB19', 30, 19, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB20', 30, 20, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB21', 30, 21, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB22', 30, 22, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB23', 30, 23, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB24', 30, 24, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB25', 30, 25, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB26', 30, 26, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB27', 30, 27, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB28', 30, 28, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB29', 30, 29, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB30', 30, 30, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB31', 30, 31, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.898Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C30-NB32', 30, 32, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB01', 31, 1, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB02', 31, 2, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.898Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB03', 31, 3, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB04', 31, 4, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB05', 31, 5, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB06', 31, 6, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB07', 31, 7, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB08', 31, 8, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB09', 31, 9, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB10', 31, 10, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB11', 31, 11, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB12', 31, 12, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB13', 31, 13, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB14', 31, 14, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB15', 31, 15, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB16', 31, 16, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB17', 31, 17, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB18', 31, 18, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB19', 31, 19, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB20', 31, 20, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB21', 31, 21, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB22', 31, 22, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB23', 31, 23, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB24', 31, 24, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB25', 31, 25, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB26', 31, 26, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB27', 31, 27, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB28', 31, 28, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB29', 31, 29, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB30', 31, 30, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB31', 31, 31, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');
INSERT INTO `notebooks` (`id`, `carro_id`, `numero`, `estado`, `prestamo_activo_id`, `creado`, `actualizado`) VALUES ('C31-NB32', 31, 32, 'disponible', NULL, '2026-12-04T06:24:08.894Z', '2026-12-04T06:24:08.894Z');

-- datos_demo: 0 fila(s)
-- ============================================================================
-- NetbooksLa35 — Datos de demostración (préstamos, ítems y avisos)
-- Semilla MySQL del proyecto. No depende de otros motores de base de datos.
-- ----------------------------------------------------------------------------
-- Este archivo forma parte de las semillas MySQL. Se importa después del
-- esquema (database/mysql/esquema_mysql.sql).
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- prestamos: 8 fila(s)

-- prestamo_items: 12 fila(s)

-- avisos: 1 fila(s)

-- aviso_notebooks: 2 fila(s)

COMMIT;

SET FOREIGN_KEY_CHECKS = 1;

-- Fin del volcado. 440 filas.
