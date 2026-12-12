-- ============================================================================
-- NetbooksLa35 — Esquema MySQL / MariaDB (XAMPP)
-- Sistema de Control de Préstamos de Netbooks
-- Escuela Técnica N.º 35 Ing. Eduardo Latzina
-- Versión de la aplicación: 1.7.5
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
