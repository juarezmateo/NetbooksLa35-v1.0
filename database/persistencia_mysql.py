#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Persistencia MySQL/MariaDB para NetbooksLa35.

Es la única capa de base de datos del sistema. Usa PyMySQL:

    pip install pymysql

La conexión se configura con variables de entorno (o con el archivo `.env` de
la raíz del proyecto):

    MYSQL_HOST=127.0.0.1
    MYSQL_PORT=3306
    MYSQL_USER=root
    MYSQL_PASSWORD=
    MYSQL_DATABASE=netbooksla35

API pública:
    leer_db_json(cfg)                  -> dict con el formato de la app
    reemplazar_db_json(cfg, db)        -> guarda el objeto completo
    asegurar_base(cfg, incluir_demo)   -> crea/migra la base y carga las semillas
    estado_base(cfg)                   -> metadatos para Configuración

El guardado se hace dentro de una transacción InnoDB: primero se vacían las
tablas en orden seguro, luego se importa todo y, si la verificación falla, se
hace ROLLBACK y la base anterior queda intacta.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent
MYSQL_DIR = BASE_DIR / "mysql"
ESQUEMA = MYSQL_DIR / "esquema_mysql.sql"
DATOS_INICIALES = MYSQL_DIR / "datos_iniciales.sql"
DATOS_DEMO = MYSQL_DIR / "datos_demo.sql"
MIGRACIONES = MYSQL_DIR / "migraciones"

try:  # pragma: no cover - depende de cómo se importe
    from . import importar_respaldo, persistencia  # type: ignore
except ImportError:  # ejecución directa o sys.path con database/
    import importar_respaldo  # type: ignore
    import persistencia  # type: ignore

Importador = importar_respaldo.Importador
TABLAS = persistencia.TABLAS

# Orden seguro para vaciar las tablas respetando las claves foráneas.
ORDEN_BORRADO = (
    "netbook_damage_photos",
    "netbook_damages",
    "prestamo_item_fotos",
    "aviso_notebooks",
    "comprobantes",
    "avisos",
    "prestamo_items",
    "notebooks",
    "auditoria",
    "prestamos",
    "docente_cursos",
    "docentes",
    "carros",
    "administradores",
    "configuracion",
)

# Columnas de fecha que se completan si el importador no las escribió.
COLUMNAS_FECHA = {
    "schema_migrations": ("aplicada_en",),
    "configuracion": ("creado", "actualizado"),
    "administradores": ("creado", "actualizado"),
    "docentes": ("creado", "actualizado"),
    "carros": ("creado", "actualizado"),
    "notebooks": ("creado", "actualizado"),
    "prestamos": ("creado", "actualizado"),
    "prestamo_items": ("creado", "actualizado"),
    "prestamo_item_fotos": ("fecha", "creado"),
    "netbook_damages": ("reported_at", "creado", "actualizado"),
    "netbook_damage_photos": ("created_at",),
    "avisos": ("fecha", "creado"),
    "comprobantes": ("fecha", "creado"),
    "auditoria": ("fecha", "creado"),
}


# ---------------------------------------------------------------------------
# Conexión
# ---------------------------------------------------------------------------
def _driver():
    try:
        import pymysql  # type: ignore

        return pymysql
    except ImportError as exc:  # pragma: no cover - depende del entorno
        raise RuntimeError(
            "Para usar NetbooksLa35 necesitás instalar PyMySQL:\n\n"
            "    pip install pymysql\n\n"
            "Después volvé a ejecutar: python server.py"
        ) from exc


def _nombre(cfg: dict[str, Any]) -> str:
    nombre = str(cfg.get("database") or "netbooksla35")
    if not re.fullmatch(r"[A-Za-z0-9_]+", nombre):
        raise ValueError(
            "El nombre de la base MySQL solo puede tener letras, números y guiones bajos."
        )
    return nombre


def _adaptar(sql: str) -> str:
    """Traduce los marcadores posicionales de la aplicación a PyMySQL."""
    sql = sql.replace("INSERT OR IGNORE", "INSERT IGNORE")
    sql = sql.replace("INSERT OR REPLACE", "REPLACE")
    return sql.replace("?", "%s")


class Cursor:
    """Envoltorio mínimo sobre el cursor de PyMySQL."""

    def __init__(self, cursor: Any) -> None:
        self._cursor = cursor

    def fetchone(self):
        return self._cursor.fetchone()

    def fetchall(self):
        return self._cursor.fetchall()

    def __iter__(self):
        return iter(self._cursor)

    @property
    def lastrowid(self):
        return self._cursor.lastrowid

    @property
    def rowcount(self):
        return self._cursor.rowcount

    def close(self) -> None:
        self._cursor.close()


class Conexion:
    """Envoltorio DB-API que entiende el SQL del importador y del lector."""

    def __init__(self, raw: Any) -> None:
        self._raw = raw

    def execute(self, sql: str, params: tuple | list | None = None) -> Cursor:
        cursor = self._raw.cursor()
        cursor.execute(_adaptar(sql), params if params else None)
        return Cursor(cursor)

    def executemany(self, sql: str, secuencia) -> Cursor:
        cursor = self._raw.cursor()
        cursor.executemany(_adaptar(sql), secuencia)
        return Cursor(cursor)

    def commit(self) -> None:
        self._raw.commit()

    def rollback(self) -> None:
        self._raw.rollback()

    def close(self) -> None:
        self._raw.close()

    def __enter__(self) -> "Conexion":
        return self

    def __exit__(self, *exc: Any) -> None:
        self.close()


def conectar(cfg: dict[str, Any], *, con_base: bool = True) -> Conexion:
    pymysql = _driver()
    opciones: dict[str, Any] = {
        "host": str(cfg.get("host") or "127.0.0.1"),
        "port": int(cfg.get("port") or 3306),
        "user": str(cfg.get("user") or "root"),
        "password": "" if cfg.get("password") is None else str(cfg.get("password")),
        "charset": "utf8mb4",
        "cursorclass": pymysql.cursors.DictCursor,
        "autocommit": False,
        "connect_timeout": 10,
        "read_timeout": 60,
        "write_timeout": 60,
        "init_command": "SET time_zone = '+00:00'",
    }
    if con_base:
        opciones["database"] = _nombre(cfg)
    return Conexion(pymysql.connect(**opciones))


# ---------------------------------------------------------------------------
# Lectura de scripts con DELIMITER (necesario para los disparadores)
# ---------------------------------------------------------------------------
def ejecutar_script(conn: Conexion, texto: str) -> int:
    """Ejecuta un script MySQL respetando los bloques DELIMITER.

    Devuelve la cantidad de sentencias ejecutadas.
    """
    delimitador = ";"
    buffer: list[str] = []
    ejecutadas = 0

    for linea in texto.splitlines():
        limpia = linea.strip()
        if not buffer and (
            not limpia or limpia.startswith("--") or limpia.startswith("#")
        ):
            continue
        if not buffer and limpia.upper().startswith("DELIMITER "):
            delimitador = limpia.split(None, 1)[1].strip() or ";"
            continue

        buffer.append(linea)
        actual = "\n".join(buffer).rstrip()
        if actual.endswith(delimitador):
            sentencia = actual[: -len(delimitador)].strip()
            if sentencia:
                conn.execute(sentencia)
                ejecutadas += 1
            buffer = []

    resto = "\n".join(buffer).strip()
    if resto:
        conn.execute(resto)
        ejecutadas += 1
    return ejecutadas


# ---------------------------------------------------------------------------
# Utilidades internas
# ---------------------------------------------------------------------------
def _tabla_existe(conn: Conexion, nombre: str) -> bool:
    fila = conn.execute(
        "SELECT 1 AS existe FROM information_schema.tables "
        "WHERE table_schema = ? AND table_name = ? LIMIT 1",
        (_nombre_actual(conn), nombre),
    ).fetchone()
    return bool(fila)


def _columna_existe(conn: Conexion, tabla: str, columna: str) -> bool:
    fila = conn.execute(
        "SELECT 1 AS existe FROM information_schema.columns "
        "WHERE table_schema = ? AND table_name = ? AND column_name = ? LIMIT 1",
        (_nombre_actual(conn), tabla, columna),
    ).fetchone()
    return bool(fila)


def _nombre_actual(conn: Conexion) -> str:
    fila = conn.execute("SELECT DATABASE() AS nombre").fetchone()
    return str(fila["nombre"]) if fila and fila.get("nombre") else ""


def _contar_tablas(conn: Conexion) -> dict[str, int]:
    resultado: dict[str, int] = {}
    for tabla in TABLAS:
        fila = conn.execute(f"SELECT COUNT(*) AS n FROM `{tabla}`").fetchone()
        resultado[tabla] = int(fila["n"]) if fila else 0
    return resultado


def _rellenar_fechas(conn: Conexion) -> None:
    iso = importar_respaldo.ahora_iso()
    for tabla, columnas in COLUMNAS_FECHA.items():
        for columna in columnas:
            conn.execute(
                f"UPDATE `{tabla}` SET `{columna}` = ? "
                f"WHERE `{columna}` IS NULL OR `{columna}` = ''",
                (iso,),
            )


def _revincular_danos(conn: Conexion) -> None:
    """Vuelve a enlazar los daños conservados al reimportar la base.

    `reemplazar_db_json` puede recrear notebooks, préstamos y administradores
    con identificadores internos nuevos. Los daños guardan referencias
    históricas (`notebook_ref`, `prestamo_ref`, `reported_by_user`) para no
    perderse y se vuelven a enlazar con las filas actuales.
    """
    conn.execute(
        "UPDATE netbook_damages d JOIN notebooks n ON n.id = d.notebook_ref "
        "SET d.netbook_id = n.id"
    )
    conn.execute(
        "UPDATE netbook_damages d LEFT JOIN notebooks n ON n.id = d.notebook_ref "
        "SET d.netbook_id = NULL WHERE n.id IS NULL"
    )
    conn.execute(
        "UPDATE netbook_damages d JOIN prestamos p ON p.id = d.prestamo_ref "
        "SET d.loan_id = p.id"
    )
    conn.execute(
        "UPDATE netbook_damages d LEFT JOIN prestamos p ON p.id = d.prestamo_ref "
        "SET d.loan_id = NULL WHERE p.id IS NULL"
    )
    conn.execute(
        "UPDATE netbook_damages d JOIN docentes doc ON doc.id = d.docente_ref "
        "SET d.docente_id = doc.id, "
        "    d.docente_name = TRIM(CONCAT(doc.nombre, ' ', doc.apellido))"
    )
    conn.execute(
        "UPDATE netbook_damages d LEFT JOIN docentes doc ON doc.id = d.docente_ref "
        "SET d.docente_id = NULL WHERE doc.id IS NULL"
    )
    conn.execute(
        "UPDATE netbook_damages d JOIN administradores a ON a.usuario = d.reported_by_user "
        "SET d.reported_by = a.id"
    )
    conn.execute(
        "UPDATE netbook_damages d LEFT JOIN administradores a ON a.usuario = d.reported_by_user "
        "SET d.reported_by = NULL WHERE a.id IS NULL"
    )


def _verificar(conn: Conexion) -> list[str]:
    errores: list[str] = []

    fila = conn.execute("SELECT COUNT(*) AS n FROM configuracion").fetchone()
    total_config = int(fila["n"]) if fila else 0
    if total_config != 1:
        errores.append(f"configuracion tiene {total_config} filas (se esperaba 1).")

    fila = conn.execute("SELECT COUNT(*) AS n FROM administradores").fetchone()
    if not fila or int(fila["n"]) < 1:
        errores.append("No hay ningún administrador cargado.")

    controles = {
        "notebooks sin carro": (
            "SELECT COUNT(*) AS n FROM notebooks n "
            "LEFT JOIN carros c ON c.id = n.carro_id WHERE c.id IS NULL"
        ),
        "notebooks con préstamo inexistente": (
            "SELECT COUNT(*) AS n FROM notebooks n "
            "LEFT JOIN prestamos p ON p.id = n.prestamo_activo_id "
            "WHERE n.prestamo_activo_id IS NOT NULL AND p.id IS NULL"
        ),
        "préstamos con docente inexistente": (
            "SELECT COUNT(*) AS n FROM prestamos p "
            "LEFT JOIN docentes d ON d.id = p.docente_id "
            "WHERE p.docente_id IS NOT NULL AND d.id IS NULL"
        ),
        "préstamos con carro inexistente": (
            "SELECT COUNT(*) AS n FROM prestamos p "
            "LEFT JOIN carros c ON c.id = p.carro_id "
            "WHERE p.carro_id IS NOT NULL AND c.id IS NULL"
        ),
        "ítems con préstamo inexistente": (
            "SELECT COUNT(*) AS n FROM prestamo_items i "
            "LEFT JOIN prestamos p ON p.id = i.prestamo_id WHERE p.id IS NULL"
        ),
        "ítems con notebook inexistente": (
            "SELECT COUNT(*) AS n FROM prestamo_items i "
            "LEFT JOIN notebooks n ON n.id = i.notebook_id "
            "WHERE i.notebook_id IS NOT NULL AND n.id IS NULL"
        ),
        "ítems con carro inexistente": (
            "SELECT COUNT(*) AS n FROM prestamo_items i "
            "LEFT JOIN carros c ON c.id = i.carro_id "
            "WHERE i.carro_id IS NOT NULL AND c.id IS NULL"
        ),
        "fotos con ítem inexistente": (
            "SELECT COUNT(*) AS n FROM prestamo_item_fotos f "
            "LEFT JOIN prestamo_items i ON i.id = f.item_id WHERE i.id IS NULL"
        ),
        "daños con notebook inexistente": (
            "SELECT COUNT(*) AS n FROM netbook_damages d "
            "LEFT JOIN notebooks n ON n.id = d.netbook_id "
            "WHERE d.netbook_id IS NOT NULL AND n.id IS NULL"
        ),
        "daños con préstamo inexistente": (
            "SELECT COUNT(*) AS n FROM netbook_damages d "
            "LEFT JOIN prestamos p ON p.id = d.loan_id "
            "WHERE d.loan_id IS NOT NULL AND p.id IS NULL"
        ),
        "daños con administrador inexistente": (
            "SELECT COUNT(*) AS n FROM netbook_damages d "
            "LEFT JOIN administradores a ON a.id = d.reported_by "
            "WHERE d.reported_by IS NOT NULL AND a.id IS NULL"
        ),
        "daños con docente inexistente": (
            "SELECT COUNT(*) AS n FROM netbook_damages d "
            "LEFT JOIN docentes doc ON doc.id = d.docente_id "
            "WHERE d.docente_id IS NOT NULL AND doc.id IS NULL"
        ),
        "fotos de daño con registro inexistente": (
            "SELECT COUNT(*) AS n FROM netbook_damage_photos f "
            "LEFT JOIN netbook_damages d ON d.id = f.damage_id WHERE d.id IS NULL"
        ),
        "avisos con préstamo inexistente": (
            "SELECT COUNT(*) AS n FROM avisos a "
            "LEFT JOIN prestamos p ON p.id = a.prestamo_id WHERE p.id IS NULL"
        ),
        "aviso_notebooks con aviso inexistente": (
            "SELECT COUNT(*) AS n FROM aviso_notebooks an "
            "LEFT JOIN avisos a ON a.id = an.aviso_id WHERE a.id IS NULL"
        ),
        "aviso_notebooks con notebook inexistente": (
            "SELECT COUNT(*) AS n FROM aviso_notebooks an "
            "LEFT JOIN notebooks n ON n.id = an.notebook_id "
            "WHERE an.notebook_id IS NOT NULL AND n.id IS NULL"
        ),
        "comprobantes con préstamo inexistente": (
            "SELECT COUNT(*) AS n FROM comprobantes c "
            "LEFT JOIN prestamos p ON p.id = c.prestamo_id WHERE p.id IS NULL"
        ),
        "auditoría con préstamo inexistente": (
            "SELECT COUNT(*) AS n FROM auditoria a "
            "LEFT JOIN prestamos p ON p.id = a.prestamo_id "
            "WHERE a.prestamo_id IS NOT NULL AND p.id IS NULL"
        ),
        "cursos con docente inexistente": (
            "SELECT COUNT(*) AS n FROM docente_cursos dc "
            "LEFT JOIN docentes d ON d.id = dc.docente_id WHERE d.id IS NULL"
        ),
    }

    for nombre, sql in controles.items():
        fila = conn.execute(sql).fetchone()
        total = int(fila["n"]) if fila else 0
        if total:
            errores.append(f"{nombre}: {total} registro(s).")

    return errores


# ---------------------------------------------------------------------------
# Esquema, migraciones y semillas
# ---------------------------------------------------------------------------
def _ejecutar_archivo(conn: Conexion, ruta: Path) -> None:
    if not ruta.exists():
        raise FileNotFoundError(f"No se encontró el script SQL: {ruta}")
    ejecutar_script(conn, ruta.read_text(encoding="utf-8"))


def _aplicar_migraciones(conn: Conexion) -> None:
    """Aplica las migraciones pendientes de database/mysql/migraciones/.

    La versión 002 elimina `prestamos.curso_docente`. Si la columna ya no
    existe (porque la base se creó con el esquema nuevo) solo se registra la
    versión, sin ejecutar el ALTER.
    """
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version     INT NOT NULL,
          nombre      VARCHAR(255) NOT NULL,
          aplicada_en VARCHAR(32) NOT NULL DEFAULT '',
          PRIMARY KEY (version)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        """
    )
    aplicadas = {
        int(fila["version"])
        for fila in conn.execute("SELECT version FROM schema_migrations")
    }

    for ruta in sorted(MIGRACIONES.glob("*.sql")):
        coincidencia = re.match(r"(\d+)", ruta.name)
        if not coincidencia:
            continue
        version = int(coincidencia.group(1))
        if version in aplicadas:
            continue
        if version == 2 and not _columna_existe(conn, "prestamos", "curso_docente"):
            conn.execute(
                "INSERT IGNORE INTO schema_migrations (version, nombre, aplicada_en) "
                "VALUES (?, ?, ?)",
                (version, "Curso único del préstamo y vistas ordenadas", importar_respaldo.ahora_iso()),
            )
            continue
        if version == 4 and _columna_existe(
            conn, "configuracion", "politica_bloquear_danios_pendientes"
        ):
            conn.execute(
                "INSERT IGNORE INTO schema_migrations (version, nombre, aplicada_en) "
                "VALUES (?, ?, ?)",
                (version, "Política de bloqueo por daños pendientes", importar_respaldo.ahora_iso()),
            )
            continue
        if version == 5 and _columna_existe(conn, "netbook_damages", "docente_id"):
            conn.execute(
                "INSERT IGNORE INTO schema_migrations (version, nombre, aplicada_en) "
                "VALUES (?, ?, ?)",
                (version, "Responsable docente o administrador en los daños", importar_respaldo.ahora_iso()),
            )
            continue
        _ejecutar_archivo(conn, ruta)
        aplicadas.add(version)


def _cargar_semillas(conn: Conexion, incluir_demo: bool) -> None:
    _ejecutar_archivo(conn, DATOS_INICIALES)
    if incluir_demo and DATOS_DEMO.exists():
        _ejecutar_archivo(conn, DATOS_DEMO)


# ---------------------------------------------------------------------------
# API pública
# ---------------------------------------------------------------------------
def leer_db_json(cfg: dict[str, Any]) -> dict[str, Any]:
    conn = conectar(cfg)
    try:
        return persistencia.leer_db_json(conn)
    finally:
        conn.close()


def _admin_activo(conn: Conexion) -> dict[str, Any] | None:
    return conn.execute(
        "SELECT usuario, nombre, password_hash FROM administradores "
        "ORDER BY activo DESC, id LIMIT 1"
    ).fetchone()


def leer_credenciales(cfg: dict[str, Any]) -> dict[str, Any]:
    """Datos del administrador para validar el login en el servidor."""
    conn = conectar(cfg)
    try:
        admin = _admin_activo(conn)
        if not admin:
            raise ValueError("No hay ningún administrador cargado en la base.")
        seguridad = conn.execute(
            "SELECT seguridad_max_intentos, seguridad_minutos_bloqueo, "
            "seguridad_minutos_inactividad FROM configuracion WHERE id = 1"
        ).fetchone() or {}
        notebooks = conn.execute("SELECT COUNT(*) AS n FROM notebooks").fetchone()["n"]
        carros = conn.execute("SELECT COUNT(*) AS n FROM carros").fetchone()["n"]
        return {
            "usuario": str(admin["usuario"]),
            "nombre": str(admin["nombre"] or ""),
            "passHash": str(admin["password_hash"] or ""),
            "maxIntentos": int(seguridad.get("seguridad_max_intentos") or 5),
            "minutosBloqueo": int(seguridad.get("seguridad_minutos_bloqueo") or 5),
            "minutosInactividad": int(seguridad.get("seguridad_minutos_inactividad") or 15),
            "notebooks": int(notebooks),
            "carros": int(carros),
        }
    finally:
        conn.close()


def guardar_clave_admin(cfg: dict[str, Any], hash_nuevo: str) -> None:
    conn = conectar(cfg)
    try:
        admin = _admin_activo(conn)
        if not admin:
            raise ValueError("No hay ningún administrador cargado en la base.")
        conn.execute(
            "UPDATE administradores SET password_hash = ?, actualizado = ? WHERE usuario = ?",
            (hash_nuevo, importar_respaldo.ahora_iso(), admin["usuario"]),
        )
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _fijar_admin_en_respaldo(conn: Conexion, db: dict[str, Any], restaurar: bool) -> dict[str, Any]:
    """Impide que un guardado normal cambie la contraseña del administrador.

    El hash guardado en la base es la única fuente. Solo una restauración puede
    traer otro hash, y únicamente si el respaldo lo incluye (respaldos anteriores).
    """
    admin_base = _admin_activo(conn)
    config = dict(db.get("config") or {})
    admin = dict(config.get("admin") or {})
    if admin_base:
        admin.setdefault("usuario", admin_base["usuario"])
        admin.setdefault("nombre", admin_base["nombre"])
        hash_guardado = admin_base["password_hash"]
        if not (restaurar and admin.get("passHash")):
            admin["passHash"] = hash_guardado
    config["admin"] = admin
    return {**db, "config": config}


def _auditoria_de_danos(conn: Conexion) -> list[dict[str, Any]]:
    return conn.execute(
        "SELECT id, fecha, usuario, accion, detalle, prestamo_id FROM auditoria "
        "WHERE accion LIKE 'Daño%' OR accion LIKE 'Responsable de daño%'"
    ).fetchall()


def _restaurar_auditoria_de_danos(conn: Conexion, filas: list[dict[str, Any]]) -> None:
    for fila in filas:
        prestamo_id = fila["prestamo_id"]
        if prestamo_id and not conn.execute(
            "SELECT 1 FROM prestamos WHERE id = ?", (prestamo_id,)
        ).fetchone():
            prestamo_id = None
        conn.execute(
            "INSERT IGNORE INTO auditoria (id, fecha, usuario, accion, detalle, prestamo_id) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (fila["id"], fila["fecha"], fila["usuario"], fila["accion"], fila["detalle"], prestamo_id),
        )


def reemplazar_db_json(
    cfg: dict[str, Any],
    db: dict[str, Any],
    *,
    restaurar: bool = False,
) -> dict[str, Any]:
    """Reemplaza toda la base MySQL dentro de una transacción InnoDB.

    El guardado normal de la aplicación (`restaurar=False`) nunca reemplaza los
    daños: cada daño se registra y se modifica por su propio endpoint, así que
    una copia vieja de la pantalla no puede borrarlos. Solo una restauración
    explícita de respaldo (`restaurar=True`) importa la lista `danios` del JSON.
    Si ese respaldo no trae `danios`, las tablas de daños se conservan.

    Las entradas de auditoría de daños tampoco se borran por un guardado normal.
    """
    db = persistencia.validar_db_json(db)
    conservar_danos = (not restaurar) or ("danios" not in db)
    if conservar_danos:
        db = {clave: valor for clave, valor in db.items() if clave != "danios"}
    conn = conectar(cfg)
    conteos: dict[str, int] = {}
    try:
        auditoria_danos = [] if restaurar else _auditoria_de_danos(conn)
        db = _fijar_admin_en_respaldo(conn, db, restaurar)
        for tabla in ORDEN_BORRADO:
            if conservar_danos and tabla in ("netbook_damage_photos", "netbook_damages"):
                continue
            conn.execute(f"DELETE FROM `{tabla}`")

        importador = Importador(conn, db)
        importador.ejecutar(commit=False)
        _restaurar_auditoria_de_danos(conn, auditoria_danos)
        _revincular_danos(conn)
        _rellenar_fechas(conn)

        errores = _verificar(conn)
        if errores:
            raise ValueError("Verificación MySQL fallida: " + "; ".join(errores))

        conteos = _contar_tablas(conn)
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

    return {
        "tablas": conteos,
        "bytes": estado_base(cfg).get("bytes", 0),
        "avisos": list(importador.avisos),
    }


def asegurar_base(
    cfg: dict[str, Any], *, incluir_demo: bool = True
) -> bool:
    """Crea la base, aplica migraciones y carga las semillas si hace falta.

    Devuelve True si creó la base desde cero.
    """
    nombre = _nombre(cfg)

    servidor = conectar(cfg, con_base=False)
    try:
        servidor.execute(
            f"CREATE DATABASE IF NOT EXISTS `{nombre}` "
            "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
        )
        servidor.commit()
    finally:
        servidor.close()

    creada = False
    conn = conectar(cfg)
    try:
        if not _tabla_existe(conn, "configuracion"):
            _ejecutar_archivo(conn, ESQUEMA)
            _cargar_semillas(conn, incluir_demo)
            conn.commit()
            creada = True
        else:
            _aplicar_migraciones(conn)
            conn.commit()

        fila = conn.execute("SELECT COUNT(*) AS n FROM configuracion").fetchone()
        if not fila or int(fila["n"]) == 0:
            _cargar_semillas(conn, incluir_demo)
            conn.commit()
            creada = True
    finally:
        conn.close()

    return creada


def estado_base(cfg: dict[str, Any]) -> dict[str, Any]:
    nombre = _nombre(cfg)
    meta: dict[str, Any] = {
        "motor": "MySQL/MariaDB",
        "archivo": f"mysql://{cfg.get('host') or '127.0.0.1'}:{cfg.get('port') or 3306}/{nombre}",
        "bytes": 0,
        "version": 0,
    }
    try:
        conn = conectar(cfg)
        try:
            fila = conn.execute(
                "SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations"
            ).fetchone()
            meta["version"] = int(fila["v"]) if fila else 0

            fila = conn.execute(
                "SELECT COALESCE(SUM(data_length + index_length), 0) AS n "
                "FROM information_schema.tables WHERE table_schema = ?",
                (nombre,),
            ).fetchone()
            meta["bytes"] = int(fila["n"]) if fila else 0
        finally:
            conn.close()
    except Exception:  # noqa: BLE001 - la app muestra el estado vacío
        pass
    return meta


if __name__ == "__main__":  # prueba rápida de lectura
    try:
        from . import config_mysql  # type: ignore
    except ImportError:
        import config_mysql  # type: ignore

    cfg = config_mysql.cargar_config()
    asegurar_base(cfg, incluir_demo=True)
    datos = leer_db_json(cfg)
    print(
        {
            "docentes": len(datos["docentes"]),
            "carros": len(datos["carros"]),
            "notebooks": len(datos["notebooks"]),
            "prestamos": len(datos["prestamos"]),
            "auditoria": len(datos["auditoria"]),
        }
    )
