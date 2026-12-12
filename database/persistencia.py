#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Mapeo entre la base normalizada de NetbooksLa35 y el JSON de la aplicación.

Este módulo no abre conexiones ni conoce el motor: recibe una conexión DB-API
(por ejemplo la de `persistencia_mysql.py`) y devuelve o valida el objeto JSON
que usa `app.js`.

Funciones principales:
    leer_db_json(conn)          -> dict con el formato de la aplicación
    validar_db_json(db)         -> comprueba la estructura mínima del JSON
    resultados_para_json(res)   -> resumen serializable para la API HTTP

La base es siempre MySQL/MariaDB.
"""

from __future__ import annotations

from typing import Any

TABLAS = (
    "configuracion",
    "administradores",
    "docentes",
    "docente_cursos",
    "carros",
    "notebooks",
    "prestamos",
    "prestamo_items",
    "prestamo_item_fotos",
    "netbook_damages",
    "netbook_damage_photos",
    "avisos",
    "aviso_notebooks",
    "comprobantes",
    "auditoria",
)


# ---------------------------------------------------------------------------
# Utilidades
# ---------------------------------------------------------------------------
def _entero(valor: Any, defecto: int = 0) -> int:
    try:
        return int(valor)
    except (TypeError, ValueError):
        return defecto


def _bool(valor: Any) -> bool:
    return bool(_entero(valor))


def _texto(valor: Any, defecto: str = "") -> str:
    if valor is None:
        return defecto
    return str(valor)


# ---------------------------------------------------------------------------
# Lectura MySQL -> JSON de la aplicación
# ---------------------------------------------------------------------------
def leer_danos(conn: Any, danio_id: str | None = None) -> list[dict[str, Any]]:
    """Lee los daños del más reciente al más antiguo, con sus fotos.

    Si se indica `danio_id`, devuelve solo ese daño (o una lista vacía).
    """
    fotos_por_dano: dict[str, list[dict[str, str]]] = {}
    for fila in conn.execute(
        "SELECT damage_id, file_path, created_at FROM netbook_damage_photos "
        "ORDER BY damage_id, id"
    ):
        archivo = _texto(fila["file_path"])
        fotos_por_dano.setdefault(_texto(fila["damage_id"]), []).append({
            "archivo": archivo,
            "creado": _texto(fila["created_at"]),
            "url": "api/danos/foto/" + archivo,
        })

    filtro = ""
    parametros: tuple[Any, ...] = ()
    if danio_id is not None:
        filtro = " WHERE d.id = ?"
        parametros = (danio_id,)

    danios = []
    for fila in conn.execute(
        """
        SELECT d.*, a.usuario AS reportado_usuario,
               COALESCE(NULLIF(d.reported_by_name, ''), a.nombre, a.usuario, '') AS reportado_nombre,
               COALESCE(NULLIF(TRIM(CONCAT(doc.nombre, ' ', doc.apellido)), ''),
                        NULLIF(d.docente_name, ''), '') AS docente_nombre
          FROM netbook_damages d
          LEFT JOIN administradores a ON a.id = d.reported_by
          LEFT JOIN docentes doc ON doc.id = d.docente_id
        """ + filtro + """
         ORDER BY d.reported_at DESC, d.id DESC
        """,
        parametros,
    ):
        danio_id_fila = _texto(fila["id"])
        danios.append({
            "id": danio_id_fila,
            "notebookId": _texto(fila["notebook_ref"]),
            "netbookId": _texto(fila["netbook_id"]) or None,
            "prestamoId": _texto(fila["prestamo_ref"]) or None,
            "loanId": _texto(fila["loan_id"]) or None,
            "docenteId": _texto(fila["docente_ref"]) or _texto(fila["docente_id"]) or None,
            "docenteNombre": _texto(fila["docente_nombre"]),
            "categoria": _texto(fila["category"]) or None,
            "descripcion": _texto(fila["description"]),
            "estado": _texto(fila["status"], "pendiente"),
            "reportadoEn": _texto(fila["reported_at"]),
            "reparadoEn": _texto(fila["repaired_at"]) or None,
            "editadoEn": _texto(fila["editado_en"]) or None,
            "anuladoEn": _texto(fila["anulado_en"]) or None,
            "motivoAnulacion": _texto(fila["anulado_motivo"]) or None,
            "reportadoPor": _texto(fila["reportado_nombre"]),
            "reportadoPorUsuario": _texto(fila["reported_by_user"]) or _texto(fila["reportado_usuario"]),
            "fotos": fotos_por_dano.get(danio_id_fila, []),
        })
    return danios


def leer_db_json(conn: Any) -> dict[str, Any]:
    """Devuelve la base completa con la forma que espera `app.js`.

    Criterios de orden:
      * Los préstamos y los avisos se leen del más reciente al más antiguo.
        Las vistas de historial, reportes y exportaciones mantienen ese orden.
      * Los pendientes no se ordenan acá: cada vista los ordena del retiro más
        antiguo al más reciente, para atender primero los equipos con más
        demora.
      * Los catálogos (carros, notebooks, docentes) conservan su orden natural.
    """
    # ------------------------------ Configuración -------------------------
    fila_cfg = conn.execute("SELECT * FROM configuracion WHERE id = 1").fetchone()
    fila_admin = conn.execute(
        "SELECT * FROM administradores WHERE activo = 1 ORDER BY id LIMIT 1"
    ).fetchone()
    if fila_admin is None:
        fila_admin = conn.execute(
            "SELECT * FROM administradores ORDER BY id LIMIT 1"
        ).fetchone()

    config: dict[str, Any] = {
        "admin": {
            "usuario": _texto(fila_admin["usuario"] if fila_admin else "admin", "admin"),
            "nombre": _texto(fila_admin["nombre"] if fila_admin else "Administrador", "Administrador"),
            "passHash": _texto(fila_admin["password_hash"] if fila_admin else "", ""),
        },
        "email": {
            "emailPrueba": _texto(fila_cfg["email_prueba"]) if fila_cfg else "",
            "plantillaAsunto": _texto(fila_cfg["plantilla_asunto"]) if fila_cfg else "",
            "plantillaCuerpo": _texto(fila_cfg["plantilla_cuerpo"]) if fila_cfg else "",
        },
        "institucion": {
            "nombre": _texto(fila_cfg["institucion_nombre"]) if fila_cfg else "Escuela Técnica N.º 35 Ing. Eduardo Latzina",
            "area": _texto(fila_cfg["institucion_area"]) if fila_cfg else "Taller de Espacios Digitales",
        },
        "politica": {
            "bloquearVencidos": _bool(fila_cfg["politica_bloquear_vencidos"]) if fila_cfg else True,
            "bloquearDaniosPendientes": _bool(fila_cfg["politica_bloquear_danios_pendientes"]) if fila_cfg else True,
            "limitePorDocente": _entero(fila_cfg["politica_limite_por_docente"]) if fila_cfg else 0,
        },
        "seguridad": {
            "minutosInactividad": _entero(fila_cfg["seguridad_minutos_inactividad"], 15) if fila_cfg else 15,
            "maxIntentos": _entero(fila_cfg["seguridad_max_intentos"], 5) if fila_cfg else 5,
            "minutosBloqueo": _entero(fila_cfg["seguridad_minutos_bloqueo"], 5) if fila_cfg else 5,
        },
        "creado": _texto(fila_cfg["creado"]) if fila_cfg else "",
    }

    # --------------------------------- Carros -----------------------------
    carros = [
        {"id": _entero(fila["id"]), "nombre": _texto(fila["nombre"], f"Carro {fila['id']}")}
        for fila in conn.execute("SELECT id, nombre FROM carros ORDER BY id")
    ]

    # -------------------------------- Docentes ----------------------------
    cursos_por_docente: dict[str, list[str]] = {}
    for fila in conn.execute(
        "SELECT docente_id, curso FROM docente_cursos ORDER BY docente_id, orden, curso"
    ):
        cursos_por_docente.setdefault(_texto(fila["docente_id"]), []).append(_texto(fila["curso"]))

    docentes = []
    for fila in conn.execute(
        "SELECT id, nombre, apellido, email, activo, firma_data_url, creado "
        "FROM docentes ORDER BY apellido, nombre"
    ):
        docentes.append({
            "id": _texto(fila["id"]),
            "nombre": _texto(fila["nombre"]),
            "apellido": _texto(fila["apellido"]),
            "email": _texto(fila["email"]),
            "cursos": cursos_por_docente.get(_texto(fila["id"]), []),
            "activo": _bool(fila["activo"]),
            "firma": _texto(fila["firma_data_url"]) or None,
            "creado": _texto(fila["creado"]),
        })

    # ------------------------------- Notebooks ----------------------------
    notebooks = []
    for fila in conn.execute(
        """
        SELECT n.id, n.carro_id, n.numero, n.nombre, n.serie, n.modelo, n.notas,
               n.estado, n.prestamo_activo_id,
               (SELECT pi.prestamo_id
                  FROM prestamo_items pi
                 WHERE pi.notebook_id = n.id AND pi.devuelta = 0
                 LIMIT 1) AS prestamo_activo
          FROM notebooks n
         ORDER BY n.carro_id, n.numero
        """
    ):
        activo = fila["prestamo_activo"] or fila["prestamo_activo_id"]
        notebooks.append({
            "id": _texto(fila["id"]),
            "carro": _entero(fila["carro_id"]),
            "numero": _entero(fila["numero"]),
            "nombre": _texto(fila["nombre"]),
            "serie": _texto(fila["serie"]),
            "modelo": _texto(fila["modelo"]),
            "notas": _texto(fila["notas"]),
            "estado": "prestada" if activo else _texto(fila["estado"], "disponible"),
            "prestamoActivo": _texto(activo) or None,
        })

    # -------------------------------- Préstamos ---------------------------
    fotos_por_item: dict[int, list[dict[str, str]]] = {}
    for fila in conn.execute(
        "SELECT item_id, data_url, nombre, fecha FROM prestamo_item_fotos ORDER BY item_id, id"
    ):
        fotos_por_item.setdefault(_entero(fila["item_id"]), []).append({
            "dataUrl": _texto(fila["data_url"]),
            "nombre": _texto(fila["nombre"], "foto.jpg"),
            "fecha": _texto(fila["fecha"]),
        })

    items_por_prestamo: dict[str, list[dict[str, Any]]] = {}
    for fila in conn.execute("SELECT * FROM prestamo_items ORDER BY prestamo_id, id"):
        item: dict[str, Any] = {
            "notebookId": _texto(fila["notebook_ref"]),
            "carro": _entero(fila["carro_ref"]),
            "devuelta": _bool(fila["devuelta"]),
            "fechaDevolucion": _texto(fila["fecha_devolucion"]) or None,
        }
        if fila["nota_danio"]:
            item["notaDanio"] = _texto(fila["nota_danio"])
        fotos = fotos_por_item.get(_entero(fila["id"]))
        if fotos:
            item["fotos"] = fotos
        items_por_prestamo.setdefault(_texto(fila["prestamo_id"]), []).append(item)

    notebooks_por_aviso: dict[str, list[str]] = {}
    for fila in conn.execute(
        "SELECT aviso_id, notebook_ref FROM aviso_notebooks ORDER BY aviso_id, notebook_ref"
    ):
        notebooks_por_aviso.setdefault(_texto(fila["aviso_id"]), []).append(
            _texto(fila["notebook_ref"])
        )

    avisos_por_prestamo: dict[str, list[dict[str, Any]]] = {}
    for fila in conn.execute(
        "SELECT * FROM avisos ORDER BY prestamo_id, fecha DESC, id DESC"
    ):
        aviso: dict[str, Any] = {
            "id": _texto(fila["id"]),
            "fecha": _texto(fila["fecha"]),
            "email": _texto(fila["email"]),
            "asunto": _texto(fila["asunto"]),
            "cuerpo": _texto(fila["cuerpo"]),
            "metodo": _texto(fila["metodo"], "mailto"),
            "estado": _texto(fila["estado"], "preparado"),
            "notebooks": notebooks_por_aviso.get(_texto(fila["id"]), []),
        }
        if fila["error"]:
            aviso["error"] = _texto(fila["error"])
        avisos_por_prestamo.setdefault(_texto(fila["prestamo_id"]), []).append(aviso)

    comprobantes: dict[str, dict[str, Any]] = {}
    for fila in conn.execute("SELECT * FROM comprobantes ORDER BY id"):
        comprobantes[_texto(fila["prestamo_id"])] = {
            "fecha": _texto(fila["fecha"]),
            "firma": _texto(fila["firma_data_url"]) or None,
            "usuario": _texto(fila["usuario"], "Sistema"),
        }

    # El historial se lee del más reciente al más antiguo. Las vistas de
    # pendientes vuelven a ordenar por fecha de retiro ascendente.
    prestamos = []
    for fila in conn.execute(
        "SELECT * FROM prestamos ORDER BY fecha_prestamo DESC, id DESC"
    ):
        prestamo_id = _texto(fila["id"])
        prestamo: dict[str, Any] = {
            "id": prestamo_id,
            "docenteId": _texto(fila["docente_id"]),
            "docenteNombre": _texto(fila["docente_nombre"]),
            "docenteEmail": _texto(fila["docente_email"]),
            "curso": _texto(fila["curso_destino"]),
            "carro": _entero(fila["carro_ref"] or fila["carro_id"]),
            "fechaPrestamo": _texto(fila["fecha_prestamo"]),
            "fechaDevolucion": _texto(fila["fecha_devolucion"]) or None,
            "estado": _texto(fila["estado"], "activo"),
            "observaciones": _texto(fila["observaciones"]),
            "esPrueba": _bool(fila["es_prueba"]),
            "avisos": avisos_por_prestamo.get(prestamo_id, []),
            "items": items_por_prestamo.get(prestamo_id, []),
        }
        comprobante = comprobantes.get(prestamo_id)
        if comprobante:
            prestamo["comprobante"] = comprobante
        prestamos.append(prestamo)

    danios = leer_danos(conn)

    # -------------------------------- Auditoría ---------------------------
    filas_auditoria = conn.execute(
        "SELECT id, fecha, usuario, accion, detalle, prestamo_id "
        "FROM auditoria ORDER BY fecha DESC, id DESC LIMIT 1500"
    ).fetchall()
    auditoria = [
        {
            "id": _texto(fila["id"]),
            "fecha": _texto(fila["fecha"]),
            "usuario": _texto(fila["usuario"], "Sistema"),
            "accion": _texto(fila["accion"]),
            "detalle": _texto(fila["detalle"]),
            "prestamoId": _texto(fila["prestamo_id"]) or None,
        }
        for fila in reversed(filas_auditoria)
    ]

    return {
        "config": config,
        "carros": carros,
        "docentes": docentes,
        "notebooks": notebooks,
        "prestamos": prestamos,
        "danios": danios,
        "auditoria": auditoria,
    }


# ---------------------------------------------------------------------------
# Validación y resultados
# ---------------------------------------------------------------------------
def ocultar_hash_admin(db: dict[str, Any]) -> dict[str, Any]:
    """Quita el hash de la contraseña antes de entregar la base a un cliente."""
    config = db.get("config")
    if isinstance(config, dict) and isinstance(config.get("admin"), dict):
        config["admin"]["passHash"] = ""
    return db


def validar_db_json(db: Any) -> dict[str, Any]:
    if not isinstance(db, dict):
        raise ValueError("La base recibida no es un objeto JSON válido.")
    for clave in ("docentes", "notebooks", "prestamos"):
        if not isinstance(db.get(clave), list):
            raise ValueError(f"La base no contiene la lista obligatoria '{clave}'.")
    if "danios" in db and not isinstance(db.get("danios"), list):
        raise ValueError("La lista de daños debe ser un arreglo.")
    return db


def resultados_para_json(resultado: dict[str, Any]) -> dict[str, Any]:
    """Convierte el resultado del guardado en algo serializable por HTTP."""
    return {
        "tablas": {k: int(v) for k, v in resultado.get("tablas", {}).items()},
        "bytes": int(resultado.get("bytes", 0)),
        "avisos": [str(a) for a in resultado.get("avisos", [])],
    }
