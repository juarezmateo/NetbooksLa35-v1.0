#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Importa un respaldo JSON de NetbooksLa35 a la base MySQL/MariaDB.

El respaldo es el archivo que descarga la aplicación con el botón
"Descargar respaldo". Tiene este formato:

    {
      "app": "tet35-prestamos",
      "version": "1.7.5",
      "exportado": "...",
      "db": { "config": {...}, "docentes": [...], ... }
    }

La clase `Importador` es independiente del motor: recibe una conexión DB-API
con marcadores `?` (el adaptador MySQL los traduce). La usa
`persistencia_mysql.reemplazar_db_json()` para guardar el objeto completo que
envía el frontend y también para cargar los respaldos importados desde la
interfaz. La base es siempre MySQL/MariaDB.
"""

from __future__ import annotations

import json
import re
import unicodedata
from datetime import datetime, timezone
from typing import Any

PLANTILLA_ASUNTO = "Recordatorio de devolución de notebook – Escuela Técnica N.º 35"
PLANTILLA_CUERPO = (
    "Hola, {{docente}}:\n\n"
    "Desde el Taller de Espacios Digitales de la Escuela Técnica N.º 35 le informamos que, "
    "según nuestros registros, todavía no figura la devolución de {{notebooks}}, "
    "retirada{{plural}} {{fecha_texto}}.\n\n"
    "Le solicitamos verificar si el equipo ya fue devuelto o acercarse al taller para "
    "realizar la devolución correspondiente.\n\n"
    "Si ya realizó la devolución, puede ignorar este mensaje.\n\n"
    "Saludos,\nTaller de Espacios Digitales\n{{institucion}}."
)
HASH_ADMIN_INICIAL = "72710f65"

METODOS_AVISO = {"mailto", "emailjs", "manual", "otro"}
ESTADOS_AVISO = {"preparado", "enviado", "fallido", "cancelado"}

CATEGORIAS_DANO = {"pantalla", "teclado", "bateria", "carcasa", "puerto", "otro"}
ESTADOS_DANO = {"pendiente", "en_reparacion", "reparado", "anulado"}
ARCHIVO_FOTO_DANO = re.compile(r"^[0-9a-f]{32}\.(?:jpg|png|webp)$")


# ---------------------------------------------------------------------------
# Utilidades
# ---------------------------------------------------------------------------
def ahora_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def texto(valor: Any, defecto: str = "") -> str:
    if valor is None:
        return defecto
    resultado = str(valor).strip()
    return resultado if resultado else defecto


def entero(valor: Any, defecto: int = 0) -> int:
    try:
        return int(valor)
    except (TypeError, ValueError):
        return defecto


def booleano_int(valor: Any) -> int:
    if isinstance(valor, str):
        return 1 if valor.strip().lower() in {"1", "true", "si", "sí", "yes", "on"} else 0
    return 1 if valor else 0


def primero(dic: dict[str, Any], claves: tuple[str, ...], defecto: Any = None) -> Any:
    for clave in claves:
        if clave in dic and dic[clave] is not None:
            return dic[clave]
    return defecto


def normalizar(valor: Any) -> str:
    cadena = texto(valor).casefold()
    cadena = unicodedata.normalize("NFKD", cadena)
    return "".join(c for c in cadena if not unicodedata.combining(c))


def parsear_carro(notebook: dict[str, Any], notebook_id: str) -> int:
    for clave in ("carro", "carroId", "carro_id"):
        if notebook.get(clave) is not None:
            valor = entero(notebook.get(clave))
            if valor > 0:
                return valor
    coincidencia = re.match(r"^C(\d+)-", notebook_id)
    return entero(coincidencia.group(1)) if coincidencia else 0


def parsear_numero(notebook: dict[str, Any], notebook_id: str) -> int:
    for clave in ("numero", "número"):
        if notebook.get(clave) is not None:
            valor = entero(notebook.get(clave))
            if valor > 0:
                return valor
    coincidencia = re.search(r"-NB(\d+)$", notebook_id)
    return entero(coincidencia.group(1)) if coincidencia else 0


def cargar_respaldo(ruta: Any) -> dict[str, Any]:
    ruta = ruta if hasattr(ruta, "open") else __import__("pathlib").Path(ruta)
    if not ruta.exists():
        raise FileNotFoundError(f"No se encontró el respaldo: {ruta}")
    with ruta.open("r", encoding="utf-8-sig") as archivo:
        datos = json.load(archivo)
    if isinstance(datos, dict) and isinstance(datos.get("db"), dict):
        db = datos["db"]
    else:
        db = datos
    if not isinstance(db, dict):
        raise ValueError("El respaldo no contiene un objeto de base de datos válido.")
    for clave in ("docentes", "notebooks", "prestamos"):
        if not isinstance(db.get(clave), list):
            raise ValueError(f"El respaldo no contiene la lista obligatoria '{clave}'.")
    return db


# ---------------------------------------------------------------------------
# Importación
# ---------------------------------------------------------------------------
class Importador:
    def __init__(self, conn: Any, db: dict[str, Any]) -> None:
        self.conn = conn
        self.db = db
        self.avisos: list[str] = []

        self.carros: dict[int, str] = {}
        self.docentes: dict[str, dict[str, Any]] = {}
        self.notebooks: dict[str, dict[str, Any]] = {}
        self.prestamos_ids: set[str] = set()
        self.items_insertados = 0
        self.avisos_insertados = 0
        self.auditoria_insertada = 0
        self.comprobantes_insertados = 0
        self.fotos_insertadas = 0
        self.danos_insertados = 0
        self.fotos_danos_insertadas = 0
        self.omitidos = {"docentes": 0, "notebooks": 0, "prestamos": 0, "items": 0, "avisos": 0}

    def avisar(self, mensaje: str) -> None:
        self.avisos.append(mensaje)

    # ----------------------------- Configuración ----------------------------
    def importar_config(self) -> None:
        config = self.db.get("config") if isinstance(self.db.get("config"), dict) else {}
        admin = config.get("admin") if isinstance(config.get("admin"), dict) else {}
        email = config.get("email") if isinstance(config.get("email"), dict) else {}
        institucion = config.get("institucion") if isinstance(config.get("institucion"), dict) else {}
        politica = config.get("politica") if isinstance(config.get("politica"), dict) else {}
        seguridad = config.get("seguridad") if isinstance(config.get("seguridad"), dict) else {}

        usuario = texto(admin.get("usuario"), "admin")
        nombre = texto(admin.get("nombre"), "Administrador")
        password_hash = texto(admin.get("passHash") or admin.get("password_hash"), HASH_ADMIN_INICIAL)
        if len(password_hash) < 8:
            self.avisar(
                f"El hash de administrador era demasiado corto; se usó el hash inicial ({HASH_ADMIN_INICIAL})."
            )
            password_hash = HASH_ADMIN_INICIAL

        self.conn.execute(
            "INSERT INTO administradores (usuario, nombre, password_hash, activo) "
            "VALUES (?, ?, ?, 1)",
            (usuario, nombre, password_hash),
        )

        minutos_inactividad = min(15, max(10, entero(
            seguridad.get("minutosInactividad"), 15
        )))
        max_intentos = min(10, max(3, entero(seguridad.get("maxIntentos"), 5)))
        minutos_bloqueo = min(60, max(1, entero(seguridad.get("minutosBloqueo"), 5)))
        limite = max(0, entero(politica.get("limitePorDocente"), 0))

        self.conn.execute(
            """
            INSERT INTO configuracion (
              id, institucion_nombre, institucion_area, email_prueba,
              plantilla_asunto, plantilla_cuerpo,
              politica_bloquear_vencidos, politica_bloquear_danios_pendientes,
              politica_limite_por_docente,
              seguridad_minutos_inactividad, seguridad_max_intentos,
              seguridad_minutos_bloqueo, creado, actualizado
            ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                texto(institucion.get("nombre"), "Escuela Técnica N.º 35 Ing. Eduardo Latzina"),
                texto(institucion.get("area"), "Taller de Espacios Digitales"),
                texto(email.get("emailPrueba")),
                texto(email.get("plantillaAsunto"), PLANTILLA_ASUNTO),
                texto(email.get("plantillaCuerpo"), PLANTILLA_CUERPO),
                booleano_int(politica.get("bloquearVencidos", True)),
                booleano_int(politica.get("bloquearDaniosPendientes", True)),
                limite,
                minutos_inactividad,
                max_intentos,
                minutos_bloqueo,
                texto(config.get("creado"), ahora_iso()),
                ahora_iso(),
            ),
        )

    # --------------------------------- Carros -------------------------------
    def preparar_carros(self) -> None:
        for carro in self.db.get("carros") or []:
            if not isinstance(carro, dict):
                continue
            carro_id = entero(primero(carro, ("id", "carro_id", "carroId")))
            if carro_id <= 0:
                continue
            nombre = texto(primero(carro, ("nombre", "name")), f"Carro {carro_id}")
            self.carros.setdefault(carro_id, nombre)

        for notebook in self.db.get("notebooks") or []:
            if not isinstance(notebook, dict):
                continue
            notebook_id = texto(primero(notebook, ("id", "notebookId", "notebook_id")))
            carro_id = parsear_carro(notebook, notebook_id)
            if carro_id > 0:
                self.carros.setdefault(carro_id, f"Carro {carro_id}")

        # La aplicación muestra siempre al menos los carros 1..N si hay notebooks.
        if not self.carros:
            self.carros[1] = "Carro 1"

        vistos: dict[str, int] = {}
        for carro_id in sorted(self.carros):
            nombre = self.carros[carro_id]
            clave = normalizar(nombre)
            if clave in vistos and vistos[clave] != carro_id:
                nuevo = f"{nombre} ({carro_id})"
                self.avisar(
                    f"El carro {carro_id} tenía un nombre repetido ({nombre!r}); se guardó como {nuevo!r}."
                )
                nombre = nuevo
                clave = normalizar(nombre)
            vistos[clave] = carro_id
            self.carros[carro_id] = nombre
            self.conn.execute(
                "INSERT INTO carros (id, nombre) VALUES (?, ?)",
                (carro_id, nombre),
            )

    # -------------------------------- Docentes ------------------------------
    def importar_docentes(self) -> None:
        emails: set[str] = set()
        for indice, docente in enumerate(self.db.get("docentes") or [], start=1):
            if not isinstance(docente, dict):
                self.omitidos["docentes"] += 1
                self.avisar(f"Docente #{indice} ignorado: no es un objeto.")
                continue

            docente_id = texto(primero(docente, ("id", "docenteId", "docente_id")))
            if not docente_id:
                docente_id = f"doc-import-{indice:04d}"
                self.avisar(f"Docente #{indice} sin id; se generó {docente_id!r}.")

            nombre = texto(primero(docente, ("nombre", "name")))
            apellido = texto(primero(docente, ("apellido", "lastName", "apellidos")))
            email = texto(primero(docente, ("email", "correo", "mail")))
            if not nombre or not apellido or not email:
                self.omitidos["docentes"] += 1
                self.avisar(
                    f"Docente {docente_id!r} ignorado: faltan nombre, apellido o correo."
                )
                continue

            clave_email = normalizar(email)
            if clave_email in emails:
                self.omitidos["docentes"] += 1
                self.avisar(
                    f"Docente {docente_id!r} ignorado: el correo {email!r} ya estaba en uso."
                )
                continue
            emails.add(clave_email)

            cursos: list[str] = []
            cursos_raw = docente.get("cursos")
            if isinstance(cursos_raw, str):
                cursos_raw = re.split(r"[,;]+", cursos_raw)
            if isinstance(cursos_raw, list):
                for curso in cursos_raw:
                    valor = texto(curso)
                    if valor and valor not in cursos:
                        cursos.append(valor)

            self.conn.execute(
                """
                INSERT INTO docentes (
                  id, nombre, apellido, email, activo, firma_data_url, creado
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    docente_id,
                    nombre,
                    apellido,
                    email,
                    booleano_int(docente.get("activo", True)),
                    texto(primero(docente, ("firma", "firma_data_url", "firmaDataUrl"))) or None,
                    texto(primero(docente, ("creado",)), ahora_iso()),
                ),
            )
            for orden, curso in enumerate(cursos):
                self.conn.execute(
                    "INSERT INTO docente_cursos (docente_id, curso, orden) VALUES (?, ?, ?)",
                    (docente_id, curso, orden),
                )

            self.docentes[docente_id] = {
                "nombre": nombre,
                "apellido": apellido,
                "email": email,
            }

    # ------------------------------- Notebooks ------------------------------
    def importar_notebooks(self) -> None:
        usados: set[tuple[int, int]] = set()
        filas_notebooks: list[tuple[str, int, int, str, str, str, str, str]] = []
        for indice, notebook in enumerate(self.db.get("notebooks") or [], start=1):
            if not isinstance(notebook, dict):
                self.omitidos["notebooks"] += 1
                self.avisar(f"Notebook #{indice} ignorada: no es un objeto.")
                continue

            notebook_id = texto(primero(notebook, ("id", "notebookId", "notebook_id")))
            carro_id = parsear_carro(notebook, notebook_id)
            numero = parsear_numero(notebook, notebook_id)

            if not notebook_id and carro_id > 0 and numero > 0:
                notebook_id = f"C{carro_id}-NB{numero:02d}"
            if not notebook_id or carro_id <= 0 or numero <= 0 or numero > 99:
                self.omitidos["notebooks"] += 1
                self.avisar(
                    f"Notebook #{indice} ignorada: id={notebook_id!r}, carro={carro_id}, número={numero}."
                )
                continue
            if carro_id not in self.carros:
                self.carros[carro_id] = f"Carro {carro_id}"
                self.conn.execute(
                    "INSERT INTO carros (id, nombre) VALUES (?, ?)",
                    (carro_id, self.carros[carro_id]),
                )
                self.avisar(
                    f"La notebook {notebook_id!r} apuntaba al carro {carro_id}, que no existía; se creó."
                )

            clave = (carro_id, numero)
            if clave in usados:
                self.omitidos["notebooks"] += 1
                self.avisar(
                    f"Notebook {notebook_id!r} ignorada: ya existe otro equipo con carro {carro_id} y número {numero}."
                )
                continue
            usados.add(clave)

            nombre = texto(primero(notebook, ("nombre", "alias", "name")))
            serie = texto(primero(notebook, ("serie", "numeroSerie", "numero_serie", "serial")))
            modelo = texto(primero(notebook, ("modelo", "model")))
            notas = texto(primero(notebook, ("notas", "observaciones")))
            filas_notebooks.append((notebook_id, carro_id, numero, nombre, serie, modelo, notas, "disponible"))
            self.notebooks[notebook_id] = {
                "carro": carro_id,
                "numero": numero,
            }

        if filas_notebooks:
            self.conn.executemany(
                "INSERT INTO notebooks (id, carro_id, numero, nombre, serie, modelo, notas, estado) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                filas_notebooks,
            )

    # -------------------------------- Préstamos -----------------------------
    def importar_prestamos(self) -> None:
        for indice, prestamo in enumerate(self.db.get("prestamos") or [], start=1):
            if not isinstance(prestamo, dict):
                self.omitidos["prestamos"] += 1
                self.avisar(f"Préstamo #{indice} ignorado: no es un objeto.")
                continue

            prestamo_id = texto(primero(prestamo, ("id", "prestamoId", "prestamo_id")))
            if not prestamo_id:
                prestamo_id = f"P-IMPORT-{indice:04d}"
                self.avisar(f"Préstamo #{indice} sin id; se generó {prestamo_id!r}.")
            if prestamo_id in self.prestamos_ids:
                self.omitidos["prestamos"] += 1
                self.avisar(f"Préstamo {prestamo_id!r} ignorado: el id está repetido.")
                continue

            docente_id = texto(primero(prestamo, ("docenteId", "docente_id")))
            if docente_id not in self.docentes:
                docente_id = ""
            docente = self.docentes.get(docente_id, {})
            docente_nombre = texto(
                primero(prestamo, ("docenteNombre", "docente_nombre")),
                f"{docente.get('nombre', '')} {docente.get('apellido', '')}".strip()
                or "Docente sin identificar",
            )
            docente_email = texto(
                primero(prestamo, ("docenteEmail", "docente_email")),
                docente.get("email", ""),
            )

            # Un único curso por préstamo. Se acepta el nombre nuevo (`curso`)
            # y también el antiguo (`cursoDestino`) para importar respaldos
            # viejos; `cursoDocente` se ignora porque ya no existe en la base.
            curso = texto(
                primero(prestamo, ("curso", "cursoDestino", "curso_destino")),
                "Sin curso",
            )

            carro_ref = entero(
                primero(prestamo, ("carro", "carroId", "carro_id", "carro_ref")),
                0,
            )
            if carro_ref <= 0 and isinstance(prestamo.get("items"), list):
                for item in prestamo["items"]:
                    if isinstance(item, dict):
                        carro_ref = entero(primero(item, ("carro", "carroId", "carro_id")))
                        if carro_ref > 0:
                            break
            carro_id = carro_ref if carro_ref in self.carros else None

            fecha_prestamo = texto(
                primero(prestamo, ("fechaPrestamo", "fecha_prestamo")),
                ahora_iso(),
            )
            fecha_devolucion = texto(
                primero(prestamo, ("fechaDevolucion", "fecha_devolucion"))
            ) or None

            estado = texto(primero(prestamo, ("estado",)), "activo").lower()
            if estado not in {"activo", "cerrado"}:
                estado = "activo"

            self.conn.execute(
                """
                INSERT INTO prestamos (
                  id, docente_id, docente_nombre, docente_email,
                  curso_destino, carro_id, carro_ref,
                  fecha_prestamo, fecha_devolucion, estado, observaciones, es_prueba
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    prestamo_id,
                    docente_id or None,
                    docente_nombre,
                    docente_email,
                    curso,
                    carro_id,
                    carro_ref,
                    fecha_prestamo,
                    fecha_devolucion,
                    estado,
                    texto(primero(prestamo, ("observaciones", "notas"))),
                    booleano_int(primero(prestamo, ("esPrueba", "es_prueba"), False)),
                ),
            )
            self.prestamos_ids.add(prestamo_id)
            self.importar_items(prestamo_id, prestamo)
            self.importar_avisos(prestamo_id, prestamo)
            self.importar_comprobante(prestamo_id, prestamo)

    def importar_items(self, prestamo_id: str, prestamo: dict[str, Any]) -> None:
        items = prestamo.get("items")
        if not isinstance(items, list):
            return

        activos: set[str] = set()
        refs_usadas: set[str] = set()
        for indice, item in enumerate(items, start=1):
            if not isinstance(item, dict):
                self.omitidos["items"] += 1
                self.avisar(f"Ítem #{indice} del préstamo {prestamo_id!r} ignorado: no es un objeto.")
                continue

            notebook_ref = texto(
                primero(item, ("notebookId", "notebook_id", "notebook_ref", "id"))
            )
            if not notebook_ref:
                self.omitidos["items"] += 1
                self.avisar(f"Ítem #{indice} del préstamo {prestamo_id!r} ignorado: sin notebook.")
                continue
            if notebook_ref in refs_usadas:
                self.omitidos["items"] += 1
                self.avisar(
                    f"Ítem repetido {notebook_ref!r} en el préstamo {prestamo_id!r}; se ignoró."
                )
                continue
            refs_usadas.add(notebook_ref)

            notebook_id = notebook_ref if notebook_ref in self.notebooks else None
            carro_ref = entero(primero(item, ("carro", "carroId", "carro_id")), 0)
            if carro_ref <= 0 and notebook_id:
                carro_ref = self.notebooks[notebook_id]["carro"]
            if carro_ref <= 0:
                carro_ref = entero(primero(prestamo, ("carro", "carroId", "carro_id")))
            carro_id = carro_ref if carro_ref in self.carros else None

            devuelta = booleano_int(primero(item, ("devuelta", "devuelto", "devuelta_ok"), False))
            fecha_devolucion = texto(
                primero(item, ("fechaDevolucion", "fecha_devolucion"))
            ) or None
            if not devuelta:
                fecha_devolucion = None

            if not devuelta and notebook_id:
                if notebook_id in activos:
                    self.omitidos["items"] += 1
                    self.avisar(
                        f"La notebook {notebook_id!r} está prestada dos veces; "
                        f"se ignoró el ítem repetido del préstamo {prestamo_id!r}."
                    )
                    continue
                activos.add(notebook_id)

            cursor = self.conn.execute(
                """
                INSERT INTO prestamo_items (
                  prestamo_id, notebook_id, notebook_ref, carro_id, carro_ref,
                  devuelta, fecha_devolucion, nota_danio
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    prestamo_id,
                    notebook_id,
                    notebook_ref,
                    carro_id,
                    carro_ref,
                    devuelta,
                    fecha_devolucion,
                    texto(primero(item, ("notaDanio", "nota_danio", "nota"))) or None,
                ),
            )
            item_id = int(cursor.lastrowid)
            self.items_insertados += 1
            self.importar_fotos(item_id, item)

    def importar_fotos(self, item_id: int, item: dict[str, Any]) -> None:
        fotos = item.get("fotos")
        if not isinstance(fotos, list):
            return
        for foto in fotos:
            if isinstance(foto, str):
                data_url = foto
                nombre = "foto.jpg"
                fecha = ahora_iso()
            elif isinstance(foto, dict):
                data_url = texto(primero(foto, ("dataUrl", "data_url", "url", "src")))
                nombre = texto(primero(foto, ("nombre", "name")), "foto.jpg")
                fecha = texto(primero(foto, ("fecha", "date")), ahora_iso())
            else:
                continue
            if not data_url:
                continue
            self.conn.execute(
                "INSERT INTO prestamo_item_fotos (item_id, data_url, nombre, fecha) VALUES (?, ?, ?, ?)",
                (item_id, data_url, nombre, fecha),
            )
            self.fotos_insertadas += 1

    def importar_avisos(self, prestamo_id: str, prestamo: dict[str, Any]) -> None:
        avisos = prestamo.get("avisos")
        if not isinstance(avisos, list):
            return
        for indice, aviso in enumerate(avisos, start=1):
            if not isinstance(aviso, dict):
                self.omitidos["avisos"] += 1
                self.avisar(f"Aviso #{indice} del préstamo {prestamo_id!r} ignorado: no es un objeto.")
                continue

            aviso_id = texto(primero(aviso, ("id", "avisoId", "aviso_id")))
            if not aviso_id:
                aviso_id = f"aviso-import-{prestamo_id}-{indice:03d}"
            existente = self.conn.execute(
                "SELECT 1 FROM avisos WHERE id = ?", (aviso_id,)
            ).fetchone()
            if existente:
                self.omitidos["avisos"] += 1
                self.avisar(f"Aviso {aviso_id!r} ignorado: el id está repetido.")
                continue

            metodo = texto(primero(aviso, ("metodo", "método")), "mailto").lower()
            if metodo not in METODOS_AVISO:
                self.avisar(
                    f"El aviso {aviso_id!r} usaba el método {metodo!r}; se guardó como 'otro'."
                )
                metodo = "otro"

            estado = texto(primero(aviso, ("estado",)), "preparado").lower()
            if estado not in ESTADOS_AVISO:
                self.avisar(
                    f"El aviso {aviso_id!r} usaba el estado {estado!r}; se guardó como 'preparado'."
                )
                estado = "preparado"

            self.conn.execute(
                """
                INSERT INTO avisos (id, prestamo_id, email, asunto, cuerpo, metodo, estado, error, fecha)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    aviso_id,
                    prestamo_id,
                    texto(primero(aviso, ("email", "correo")), ""),
                    texto(primero(aviso, ("asunto", "subject"))),
                    texto(primero(aviso, ("cuerpo", "body", "mensaje"))),
                    metodo,
                    estado,
                    texto(primero(aviso, ("error", "detalleError"))) or None,
                    texto(primero(aviso, ("fecha", "date")), ahora_iso()),
                ),
            )
            self.avisos_insertados += 1

            notebooks = primero(aviso, ("notebooks", "notebookIds", "equipos"), [])
            if isinstance(notebooks, str):
                notebooks = re.split(r"[,;]+", notebooks)
            if isinstance(notebooks, list):
                for notebook in notebooks:
                    notebook_ref = texto(notebook)
                    if not notebook_ref:
                        continue
                    notebook_id = notebook_ref if notebook_ref in self.notebooks else None
                    self.conn.execute(
                        "INSERT OR IGNORE INTO aviso_notebooks "
                        "(aviso_id, notebook_id, notebook_ref) VALUES (?, ?, ?)",
                        (aviso_id, notebook_id, notebook_ref),
                    )

    def importar_comprobante(self, prestamo_id: str, prestamo: dict[str, Any]) -> None:
        comprobante = prestamo.get("comprobante")
        if not isinstance(comprobante, dict):
            return
        self.conn.execute(
            """
            INSERT OR IGNORE INTO comprobantes (prestamo_id, fecha, firma_data_url, usuario)
            VALUES (?, ?, ?, ?)
            """,
            (
                prestamo_id,
                texto(primero(comprobante, ("fecha", "date")), ahora_iso()),
                texto(primero(comprobante, ("firma", "firma_data_url", "firmaDataUrl"))) or None,
                texto(primero(comprobante, ("usuario", "user")), "Sistema"),
            ),
        )
        self.comprobantes_insertados += 1

    # -------------------------------- Daños ---------------------------------
    def importar_danos(self) -> None:
        """Importa el historial permanente de daños y sus fotos.

        Los daños no se sobrescriben: cada objeto del arreglo es un episodio
        distinto. Se guardan referencias históricas para que sobrevivan a la
        recreación de notebooks, préstamos y administradores.
        """
        config = self.db.get("config") if isinstance(self.db.get("config"), dict) else {}
        admin = config.get("admin") if isinstance(config.get("admin"), dict) else {}
        admin_usuario = texto(admin.get("usuario"), "admin")
        admin_nombre = texto(admin.get("nombre"), "Administrador")

        vistos: set[str] = set()
        archivos_usados: set[str] = set()
        for indice, dano in enumerate(self.db.get("danios") or [], start=1):
            if not isinstance(dano, dict):
                self.avisar(f"Daño #{indice} ignorado: no es un objeto.")
                continue

            dano_id = texto(primero(dano, ("id", "danoId", "damageId")))
            if not dano_id:
                dano_id = f"dan-import-{indice:05d}"
            if dano_id in vistos:
                self.avisar(f"Daño {dano_id!r} repetido; se ignoró el duplicado.")
                continue
            vistos.add(dano_id)

            notebook_ref = texto(
                primero(dano, ("notebookId", "netbookId", "notebook_ref", "equipo"))
            )
            if not notebook_ref:
                self.avisar(f"Daño {dano_id!r} ignorado: no indica la notebook.")
                continue
            notebook_id = notebook_ref if notebook_ref in self.notebooks else None

            descripcion = texto(primero(dano, ("descripcion", "description", "detalle")))
            if len(descripcion) < 10:
                self.avisar(
                    f"Daño {dano_id!r} ignorado: la descripción debe tener al menos 10 caracteres."
                )
                continue
            descripcion = descripcion[:1000]

            estado = normalizar(primero(dano, ("estado", "status"), "pendiente"))
            estado = estado.replace(" ", "_")
            if estado not in ESTADOS_DANO:
                self.avisar(
                    f"El daño {dano_id!r} usaba el estado {estado!r}; se guardó como 'pendiente'."
                )
                estado = "pendiente"

            categoria = normalizar(primero(dano, ("categoria", "category")))
            if categoria and categoria not in CATEGORIAS_DANO:
                self.avisar(
                    f"El daño {dano_id!r} usaba la categoría {categoria!r}; se guardó sin categoría."
                )
                categoria = ""
            categoria = categoria or None

            prestamo_ref = texto(
                primero(dano, ("prestamoId", "loanId", "prestamo_id", "prestamo"))
            ) or None
            loan_id = prestamo_ref if prestamo_ref in self.prestamos_ids else None

            # Docente responsable. En los respaldos anteriores a la versión 5 no
            # existe la clave: se hereda el docente del préstamo para mantener el
            # comportamiento anterior. Un `docenteId` nulo explícito significa
            # que el daño queda a cargo del administrador / taller.
            claves_docente = ("docenteId", "responsableDocenteId", "docente_id")
            if any(clave in dano for clave in claves_docente):
                docente_ref = texto(primero(dano, claves_docente)) or None
            else:
                docente_ref = None
                if loan_id:
                    fila_loan = self.conn.execute(
                        "SELECT docente_id FROM prestamos WHERE id = ? LIMIT 1",
                        (loan_id,),
                    ).fetchone()
                    if fila_loan:
                        docente_ref = texto(fila_loan["docente_id"]) or None
            docente = self.docentes.get(docente_ref or "", {})
            docente_id = docente_ref if docente_ref in self.docentes else None
            docente_nombre = texto(
                primero(dano, ("docenteNombre", "responsableNombre", "docente_name")),
                f"{docente.get('nombre', '')} {docente.get('apellido', '')}".strip(),
            )
            if not docente_nombre and docente_id:
                docente_actual = self.conn.execute(
                    "SELECT nombre, apellido FROM docentes WHERE id = ? LIMIT 1",
                    (docente_id,),
                ).fetchone()
                if docente_actual:
                    docente_nombre = (
                        f"{docente_actual['nombre']} {docente_actual['apellido']}".strip()
                    )

            reported_by_user = texto(
                primero(dano, ("reportadoPorUsuario", "reportedByUser", "usuario")),
                admin_usuario,
            )
            reported_by_name = texto(
                primero(dano, ("reportadoPor", "reportedByName", "reportado_por")),
                admin_nombre,
            )
            fila_admin = self.conn.execute(
                "SELECT id FROM administradores WHERE usuario = ? LIMIT 1",
                (reported_by_user,),
            ).fetchone()
            reported_by = entero(fila_admin["id"]) if fila_admin else None

            reportado_en = texto(
                primero(dano, ("reportadoEn", "reportedAt", "reported_at", "fecha")),
                ahora_iso(),
            )
            reparado_en = texto(
                primero(dano, ("reparadoEn", "repairedAt", "repaired_at"))
            ) or None
            if estado == "reparado":
                reparado_en = reparado_en or ahora_iso()
            else:
                reparado_en = None
            editado_en = texto(primero(dano, ("editadoEn", "editado_en"))) or None
            anulado_en = texto(primero(dano, ("anuladoEn", "anulado_en"))) or None
            anulado_motivo = texto(primero(dano, ("motivoAnulacion", "anulado_motivo")))[:255] or None
            if estado == "anulado":
                anulado_en = anulado_en or ahora_iso()
            else:
                anulado_en = None
                anulado_motivo = None

            self.conn.execute(
                """
                INSERT INTO netbook_damages (
                  id, netbook_id, notebook_ref, loan_id, prestamo_ref,
                  docente_id, docente_ref, docente_name,
                  reported_by, reported_by_name, reported_by_user,
                  category, description, status, reported_at, repaired_at,
                  editado_en, anulado_en, anulado_motivo
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    dano_id,
                    notebook_id,
                    notebook_ref,
                    loan_id,
                    prestamo_ref,
                    docente_id,
                    docente_ref,
                    docente_nombre,
                    reported_by,
                    reported_by_name,
                    reported_by_user,
                    categoria,
                    descripcion,
                    estado,
                    reportado_en,
                    reparado_en,
                    editado_en,
                    anulado_en,
                    anulado_motivo,
                ),
            )
            self.danos_insertados += 1

            fotos = dano.get("fotos")
            if not isinstance(fotos, list):
                continue
            for foto in fotos:
                if isinstance(foto, str):
                    archivo = foto
                elif isinstance(foto, dict):
                    archivo = texto(primero(foto, ("archivo", "filePath", "file_path", "url")))
                else:
                    continue
                archivo = archivo.rsplit("/", 1)[-1].strip()
                if not ARCHIVO_FOTO_DANO.fullmatch(archivo):
                    self.avisar(
                        f"Foto del daño {dano_id!r} ignorada: el nombre de archivo no es seguro."
                    )
                    continue
                if archivo in archivos_usados:
                    self.avisar(f"Foto {archivo!r} repetida; se ignoró.")
                    continue
                archivos_usados.add(archivo)
                self.conn.execute(
                    "INSERT INTO netbook_damage_photos (damage_id, file_path, created_at) "
                    "VALUES (?, ?, ?)",
                    (dano_id, archivo, ahora_iso()),
                )
                self.fotos_danos_insertadas += 1

    # -------------------------------- Auditoría -----------------------------
    def importar_auditoria(self) -> None:
        for indice, registro in enumerate(self.db.get("auditoria") or [], start=1):
            if not isinstance(registro, dict):
                continue
            auditoria_id = texto(primero(registro, ("id",)))
            if not auditoria_id:
                auditoria_id = f"aud-import-{indice:05d}"
            existente = self.conn.execute(
                "SELECT 1 FROM auditoria WHERE id = ?", (auditoria_id,)
            ).fetchone()
            if existente:
                continue

            prestamo_id = texto(primero(registro, ("prestamoId", "prestamo_id"))) or None
            if prestamo_id and prestamo_id not in self.prestamos_ids:
                prestamo_id = None

            datos_json = primero(registro, ("datos_json", "datosJson", "datos"))
            if datos_json is not None and not isinstance(datos_json, str):
                datos_json = json.dumps(datos_json, ensure_ascii=False)

            self.conn.execute(
                """
                INSERT INTO auditoria (
                  id, fecha, usuario, accion, detalle, prestamo_id,
                  entidad, entidad_id, datos_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    auditoria_id,
                    texto(primero(registro, ("fecha",)), ahora_iso()),
                    texto(primero(registro, ("usuario", "user")), "Sistema"),
                    texto(primero(registro, ("accion", "acción", "action")), "Sin acción"),
                    texto(primero(registro, ("detalle", "detail"))),
                    prestamo_id,
                    texto(primero(registro, ("entidad", "entity"))) or None,
                    texto(primero(registro, ("entidad_id", "entidadId"))) or None,
                    texto(datos_json) or None,
                ),
            )
            self.auditoria_insertada += 1

    # ------------------------------ Reconciliación --------------------------
    def reconciliar(self) -> None:
        """Deja los estados igual que la función reconciliarEstados() de app.js."""
        self.conn.execute(
            "UPDATE notebooks SET estado = 'disponible', prestamo_activo_id = NULL"
        )
        self.conn.execute(
            """
            UPDATE notebooks
               SET estado = 'prestada',
                   prestamo_activo_id = (
                     SELECT pi.prestamo_id
                       FROM prestamo_items pi
                      WHERE pi.notebook_id = notebooks.id AND pi.devuelta = 0
                      LIMIT 1
                   )
             WHERE id IN (
               SELECT notebook_id FROM prestamo_items
                WHERE devuelta = 0 AND notebook_id IS NOT NULL
             )
            """
        )
        self.conn.execute(
            """
            UPDATE prestamos
               SET estado = CASE
                     WHEN (SELECT COUNT(*) FROM prestamo_items pi
                            WHERE pi.prestamo_id = prestamos.id AND pi.devuelta = 0) > 0
                       THEN 'activo'
                     ELSE 'cerrado'
                   END
            """
        )
        self.conn.execute(
            """
            UPDATE prestamos
               SET fecha_devolucion = CASE
                     WHEN estado = 'activo' THEN NULL
                     ELSE COALESCE(
                       fecha_devolucion,
                       (SELECT MAX(pi.fecha_devolucion) FROM prestamo_items pi
                         WHERE pi.prestamo_id = prestamos.id AND pi.devuelta = 1)
                     )
                   END
            """
        )

    # --------------------------------- Importar -----------------------------
    def ejecutar(self, commit: bool = True) -> None:
        self.importar_config()
        self.preparar_carros()
        self.importar_docentes()
        self.importar_notebooks()
        self.importar_prestamos()
        self.importar_danos()
        self.importar_auditoria()
        self.reconciliar()
        if commit:
            self.conn.commit()
