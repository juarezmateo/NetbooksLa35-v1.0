"""Operaciones sobre el historial de daños.

Cada cambio de un daño (alta, estado, responsable, edición, anulación y fotos)
se escribe en la base por su propio camino, en una transacción propia. Así una
pantalla desactualizada no puede borrar ni pisar un daño cargado por otro
usuario, y ningún cambio de daño depende del guardado completo de la base.
"""

from __future__ import annotations

import io
import json
import re
import time
import uuid
import zipfile
from pathlib import Path
from typing import Any, Callable

import importar_respaldo
import persistencia
import persistencia_mysql

ARCHIVO_FOTO = re.compile(r"^[0-9a-f]{32}\.(?:jpg|png|webp)$")
CATEGORIAS = {"pantalla", "teclado", "bateria", "carcasa", "puerto", "otro"}
ESTADOS = {"pendiente", "en_reparacion", "reparado"}
MAX_FOTO = 5 * 1024 * 1024
MAX_ZIP = 64 * 1024 * 1024
MAX_DESCOMPRIMIDO = 256 * 1024 * 1024
FORMATO_ZIP = "netbooksla35-respaldo-zip-1"
MIN_TEXTO = 10
MAX_DESCRIPCION = 1000
MIN_MOTIVO = 5
MAX_MOTIVO = 255

_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


class ErrorDano(ValueError):
    """Error que se muestra al usuario tal cual (respuesta 400)."""


def tipo_foto(datos: bytes) -> tuple[str, str] | None:
    """Detecta el formato real de la foto por su firma, no por el nombre."""
    if datos.startswith(b"\xff\xd8\xff"):
        return "image/jpeg", ".jpg"
    if datos.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png", ".png"
    if len(datos) >= 12 and datos[:4] == b"RIFF" and datos[8:12] == b"WEBP":
        return "image/webp", ".webp"
    return None


def _ahora() -> str:
    return importar_respaldo.ahora_iso()


def _limpiar(valor: Any, maximo: int) -> str:
    texto = _CONTROL.sub("", str(valor or "")).strip()
    return texto[:maximo]


def _descripcion(valor: Any) -> str:
    texto = _limpiar(valor, MAX_DESCRIPCION + 1)
    if len(texto) < MIN_TEXTO:
        raise ErrorDano(f"La descripción debe tener al menos {MIN_TEXTO} caracteres.")
    if len(texto) > MAX_DESCRIPCION:
        raise ErrorDano(f"La descripción no puede superar los {MAX_DESCRIPCION} caracteres.")
    return texto


def _categoria(valor: Any) -> str | None:
    clave = _limpiar(valor, 32).lower()
    if not clave:
        return None
    if clave not in CATEGORIAS:
        raise ErrorDano("La categoría del daño no es válida.")
    return clave


def _motivo(valor: Any) -> str:
    texto = _limpiar(valor, MAX_MOTIVO + 1)
    if len(texto) < MIN_MOTIVO:
        raise ErrorDano(f"Indicá el motivo de la corrección (mínimo {MIN_MOTIVO} caracteres).")
    if len(texto) > MAX_MOTIVO:
        raise ErrorDano(f"El motivo no puede superar los {MAX_MOTIVO} caracteres.")
    return texto


def _archivo_foto(carpeta: Path, nombre: Any) -> str:
    archivo = str(nombre or "").strip()
    if not ARCHIVO_FOTO.fullmatch(archivo):
        raise ErrorDano("El nombre de una foto no es válido.")
    if not (carpeta / archivo).is_file():
        raise ErrorDano("Una de las fotos ya no está disponible. Volvé a subirla.")
    return archivo


def _transaccion(cfg: dict[str, Any], operacion: Callable[[Any], Any]) -> Any:
    conn = persistencia_mysql.conectar(cfg)
    try:
        resultado = operacion(conn)
        conn.commit()
        return resultado
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _existe(conn: Any, tabla: str, valor: str) -> bool:
    return conn.execute(f"SELECT 1 FROM `{tabla}` WHERE id = ?", (valor,)).fetchone() is not None


def _docente_nombre(conn: Any, docente_id: str | None, nombre_recibido: str) -> str:
    if docente_id:
        fila = conn.execute(
            "SELECT nombre, apellido FROM docentes WHERE id = ?", (docente_id,)
        ).fetchone()
        if fila:
            return f"{fila['nombre']} {fila['apellido']}".strip()
    return _limpiar(nombre_recibido, 255)


def _auditoria(conn: Any, usuario: str, accion: str, detalle: str, prestamo_id: str | None) -> dict[str, Any]:
    if prestamo_id and not _existe(conn, "prestamos", prestamo_id):
        prestamo_id = None
    registro = {
        "id": "aud-srv-" + uuid.uuid4().hex[:16],
        "fecha": _ahora(),
        "usuario": usuario or "Administrador",
        "accion": accion,
        "detalle": detalle[:2000],
        "prestamo_id": prestamo_id,
    }
    conn.execute(
        "INSERT INTO auditoria (id, fecha, usuario, accion, detalle, prestamo_id) VALUES (?, ?, ?, ?, ?, ?)",
        (registro["id"], registro["fecha"], registro["usuario"], registro["accion"],
         registro["detalle"], registro["prestamo_id"]),
    )
    return {
        "id": registro["id"],
        "fecha": registro["fecha"],
        "usuario": registro["usuario"],
        "accion": accion,
        "detalle": registro["detalle"],
        "prestamoId": prestamo_id,
    }


def _leer_dano(conn: Any, danio_id: str) -> dict[str, Any]:
    danios = persistencia.leer_danos(conn, danio_id)
    if not danios:
        raise ErrorDano("No se encontró el daño.")
    return danios[0]


def _estado_actual(conn: Any, danio_id: str) -> dict[str, Any]:
    fila = conn.execute(
        "SELECT id, notebook_ref, status, description, category, docente_name, prestamo_ref "
        "FROM netbook_damages WHERE id = ?",
        (danio_id,),
    ).fetchone()
    if not fila:
        raise ErrorDano("No se encontró el daño.")
    return fila


def _nombre_admin(usuario: str, nombre: str) -> tuple[str, str]:
    return _limpiar(usuario, 191) or "admin", _limpiar(nombre, 255) or "Administrador"


# --------------------------------------------------------------------------
# Alta
# --------------------------------------------------------------------------
def crear_dano(cfg: dict[str, Any], carpeta: Path, datos: dict[str, Any]) -> dict[str, Any]:
    notebook = _limpiar(datos.get("notebookId"), 64)
    if not notebook:
        raise ErrorDano("Falta indicar la notebook del daño.")
    descripcion = _descripcion(datos.get("descripcion"))
    categoria = _categoria(datos.get("categoria"))
    usuario, nombre = _nombre_admin(datos.get("usuario"), datos.get("nombre"))
    fotos_recibidas = datos.get("fotos") or []
    if not isinstance(fotos_recibidas, list):
        raise ErrorDano("Las fotos del daño deben enviarse como lista.")
    if len(fotos_recibidas) > 6:
        raise ErrorDano("Un daño admite hasta 6 fotos.")
    archivos = [_archivo_foto(carpeta, nombre_foto) for nombre_foto in fotos_recibidas]
    if len(set(archivos)) != len(archivos):
        raise ErrorDano("Una foto aparece repetida en el daño.")

    docente_id = _limpiar(datos.get("docenteId"), 64) or None
    prestamo_id = _limpiar(datos.get("prestamoId"), 64) or None
    nombre_docente_recibido = _limpiar(datos.get("docenteNombre"), 255)

    def operacion(conn: Any) -> dict[str, Any]:
        danio_id = "dan-" + uuid.uuid4().hex[:16]
        ahora = _ahora()
        netbook_id = notebook if _existe(conn, "notebooks", notebook) else None
        loan_id = prestamo_id if prestamo_id and _existe(conn, "prestamos", prestamo_id) else None
        docente_vinculado = docente_id if docente_id and _existe(conn, "docentes", docente_id) else None
        nombre_docente = _docente_nombre(conn, docente_vinculado, nombre_docente_recibido)
        admin = conn.execute("SELECT id FROM administradores WHERE usuario = ? LIMIT 1", (usuario,)).fetchone()
        conn.execute(
            """
            INSERT INTO netbook_damages (
              id, netbook_id, notebook_ref, loan_id, prestamo_ref,
              docente_id, docente_ref, docente_name,
              reported_by, reported_by_name, reported_by_user,
              category, description, status, reported_at, repaired_at,
              editado_en, anulado_en, anulado_motivo, creado, actualizado
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendiente', ?, NULL, NULL, NULL, NULL, ?, ?)
            """,
            (
                danio_id, netbook_id, notebook, loan_id, prestamo_id,
                docente_vinculado, docente_id, nombre_docente,
                admin["id"] if admin else None, nombre, usuario,
                categoria, descripcion, ahora, ahora, ahora,
            ),
        )
        en_uso = _archivos_en_uso(conn)
        if any(archivo in en_uso for archivo in archivos):
            raise ErrorDano("Una de las fotos ya pertenece a otro daño. Volvé a subirla.")
        for archivo in archivos:
            conn.execute(
                "INSERT INTO netbook_damage_photos (damage_id, file_path, created_at) VALUES (?, ?, ?)",
                (danio_id, archivo, ahora),
            )
        responsable = nombre_docente or "Administrador / taller"
        auditoria = _auditoria(
            conn, nombre, "Daño registrado",
            f"Notebook {notebook} · Responsable: {responsable}: {descripcion[:120]}",
            loan_id,
        )
        return {"dano": _leer_dano(conn, danio_id), "auditoria": auditoria}

    return _transaccion(cfg, operacion)


# --------------------------------------------------------------------------
# Cambios sobre un daño existente
# --------------------------------------------------------------------------
def cambiar_estado(cfg: dict[str, Any], danio_id: str, estado: Any, usuario: str, nombre: str) -> dict[str, Any]:
    nuevo = _limpiar(estado, 16).lower().replace(" ", "_")
    if nuevo not in ESTADOS:
        raise ErrorDano("El estado del daño no es válido.")
    usuario, nombre = _nombre_admin(usuario, nombre)

    def operacion(conn: Any) -> dict[str, Any]:
        actual = _estado_actual(conn, danio_id)
        if actual["status"] == "anulado":
            raise ErrorDano("Un daño anulado no puede cambiar de estado.")
        if actual["status"] == nuevo:
            return {"dano": _leer_dano(conn, danio_id), "auditoria": None}
        reparado = "reparado" if nuevo == "reparado" else None
        conn.execute(
            "UPDATE netbook_damages SET status = ?, repaired_at = ?, actualizado = ? WHERE id = ?",
            (nuevo, _ahora() if reparado else None, _ahora(), danio_id),
        )
        accion = {
            "reparado": "Daño reparado",
            "en_reparacion": "Daño en reparación",
            "pendiente": "Daño reabierto",
        }[nuevo]
        auditoria = _auditoria(
            conn, nombre, accion,
            f"Notebook {actual['notebook_ref']}: {str(actual['description'] or '')[:120]}",
            conn.execute("SELECT loan_id FROM netbook_damages WHERE id = ?", (danio_id,)).fetchone()["loan_id"],
        )
        return {"dano": _leer_dano(conn, danio_id), "auditoria": auditoria}

    return _transaccion(cfg, operacion)


def cambiar_responsable(cfg: dict[str, Any], danio_id: str, docente_id: Any, usuario: str, nombre: str) -> dict[str, Any]:
    usuario, nombre = _nombre_admin(usuario, nombre)
    docente = _limpiar(docente_id, 64) or None

    def operacion(conn: Any) -> dict[str, Any]:
        actual = _estado_actual(conn, danio_id)
        if actual["status"] == "anulado":
            raise ErrorDano("Un daño anulado no se puede modificar.")
        if docente and not _existe(conn, "docentes", docente):
            raise ErrorDano("El docente elegido no existe.")
        nombre_nuevo = _docente_nombre(conn, docente, "") if docente else ""
        conn.execute(
            "UPDATE netbook_damages SET docente_id = ?, docente_ref = ?, docente_name = ?, actualizado = ? "
            "WHERE id = ?",
            (docente, docente, nombre_nuevo, _ahora(), danio_id),
        )
        anterior = actual["docente_name"] or "Administrador / taller"
        nuevo = nombre_nuevo or "Administrador / taller"
        auditoria = _auditoria(
            conn, nombre, "Responsable de daño cambiado",
            f"Notebook {actual['notebook_ref']}: {anterior} → {nuevo}",
            actual["prestamo_ref"] if actual["prestamo_ref"] and _existe(conn, "prestamos", actual["prestamo_ref"]) else None,
        )
        return {"dano": _leer_dano(conn, danio_id), "auditoria": auditoria}

    return _transaccion(cfg, operacion)


def editar(cfg: dict[str, Any], danio_id: str, cambios: dict[str, Any], motivo: Any, usuario: str, nombre: str) -> dict[str, Any]:
    motivo_limpio = _motivo(motivo)
    usuario, nombre = _nombre_admin(usuario, nombre)
    nuevos: dict[str, Any] = {}
    if "descripcion" in cambios:
        nuevos["description"] = _descripcion(cambios.get("descripcion"))
    if "categoria" in cambios:
        nuevos["category"] = _categoria(cambios.get("categoria"))
    if not nuevos:
        raise ErrorDano("No hay cambios para guardar.")

    def operacion(conn: Any) -> dict[str, Any]:
        actual = _estado_actual(conn, danio_id)
        if actual["status"] == "anulado":
            raise ErrorDano("Un daño anulado no se puede editar.")
        partes = []
        if "description" in nuevos and nuevos["description"] != actual["description"]:
            partes.append(f"descripción: “{str(actual['description'])[:200]}” → “{nuevos['description'][:200]}”")
        if "category" in nuevos and nuevos["category"] != actual["category"]:
            partes.append(f"categoría: {actual['category'] or 'sin categoría'} → {nuevos['category'] or 'sin categoría'}")
        if not partes:
            raise ErrorDano("Los datos no cambiaron.")
        ahora = _ahora()
        conn.execute(
            "UPDATE netbook_damages SET "
            + ", ".join(f"{columna} = ?" for columna in nuevos)
            + ", editado_en = ?, actualizado = ? WHERE id = ?",
            (*nuevos.values(), ahora, ahora, danio_id),
        )
        auditoria = _auditoria(
            conn, nombre, "Daño editado",
            f"Notebook {actual['notebook_ref']} · Motivo: {motivo_limpio} · " + " · ".join(partes),
            actual["prestamo_ref"] if actual["prestamo_ref"] and _existe(conn, "prestamos", actual["prestamo_ref"]) else None,
        )
        return {"dano": _leer_dano(conn, danio_id), "auditoria": auditoria}

    return _transaccion(cfg, operacion)


def anular(cfg: dict[str, Any], danio_id: str, motivo: Any, usuario: str, nombre: str) -> dict[str, Any]:
    motivo_limpio = _motivo(motivo)
    usuario, nombre = _nombre_admin(usuario, nombre)

    def operacion(conn: Any) -> dict[str, Any]:
        actual = _estado_actual(conn, danio_id)
        if actual["status"] == "anulado":
            raise ErrorDano("El daño ya está anulado.")
        ahora = _ahora()
        conn.execute(
            "UPDATE netbook_damages SET status = 'anulado', anulado_en = ?, anulado_motivo = ?, "
            "actualizado = ? WHERE id = ?",
            (ahora, motivo_limpio, ahora, danio_id),
        )
        auditoria = _auditoria(
            conn, nombre, "Daño anulado",
            f"Notebook {actual['notebook_ref']} · Motivo: {motivo_limpio} · "
            f"Descripción: {str(actual['description'] or '')[:120]}",
            actual["prestamo_ref"] if actual["prestamo_ref"] and _existe(conn, "prestamos", actual["prestamo_ref"]) else None,
        )
        return {"dano": _leer_dano(conn, danio_id), "auditoria": auditoria}

    return _transaccion(cfg, operacion)


# --------------------------------------------------------------------------
# Fotos
# --------------------------------------------------------------------------
def _archivos_en_uso(conn: Any) -> set[str]:
    return {fila["file_path"] for fila in conn.execute("SELECT file_path FROM netbook_damage_photos")}


def eliminar_foto_sin_uso(cfg: dict[str, Any], carpeta: Path, archivo: str) -> bool:
    """Borra una foto que todavía no pertenece a ningún daño (por ejemplo, al quitarla del formulario)."""
    if not ARCHIVO_FOTO.fullmatch(archivo or ""):
        raise ErrorDano("La foto no es válida.")

    def operacion(conn: Any) -> bool:
        if archivo in _archivos_en_uso(conn):
            raise ErrorDano("La foto ya pertenece a un daño y no se puede borrar desde acá.")
        ruta = carpeta / archivo
        if ruta.is_file():
            ruta.unlink()
            return True
        return False

    return _transaccion(cfg, operacion)


def limpiar_fotos_huerfanas(cfg: dict[str, Any], carpeta: Path, antiguedad_seg: int = 3600) -> int:
    """Borra las fotos que no están asociadas a ningún daño y tienen más de una hora.

    La antigüedad evita borrar una foto que se acaba de subir y todavía no se guardó.
    """
    if not carpeta.is_dir():
        return 0
    conn = persistencia_mysql.conectar(cfg)
    try:
        en_uso = _archivos_en_uso(conn)
    finally:
        conn.close()
    limite = time.time() - antiguedad_seg
    borrados = 0
    for ruta in carpeta.iterdir():
        if not ruta.is_file() or not ARCHIVO_FOTO.fullmatch(ruta.name) or ruta.name in en_uso:
            continue
        if ruta.stat().st_mtime < limite:
            ruta.unlink()
            borrados += 1
    return borrados


# --------------------------------------------------------------------------
# Respaldo completo (JSON + fotos en un ZIP)
# --------------------------------------------------------------------------
def exportar_zip(cfg: dict[str, Any], carpeta: Path) -> bytes:
    db = persistencia.ocultar_hash_admin(persistencia_mysql.leer_db_json(cfg))
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("respaldo.json", json.dumps(
            {"formato": FORMATO_ZIP, "exportado": _ahora(), "db": db},
            ensure_ascii=False,
        ))
        for danio in db.get("danios", []):
            for foto in danio.get("fotos", []):
                archivo = foto.get("archivo", "")
                ruta = carpeta / archivo
                if ARCHIVO_FOTO.fullmatch(archivo) and ruta.is_file():
                    zf.write(ruta, "danios/" + archivo)
    return buffer.getvalue()


def importar_zip(cfg: dict[str, Any], carpeta: Path, datos: bytes) -> dict[str, Any]:
    if not datos:
        raise ErrorDano("No se recibió ningún archivo.")
    if len(datos) > MAX_ZIP:
        raise ErrorDano("El respaldo supera el tamaño máximo permitido.")
    try:
        zf = zipfile.ZipFile(io.BytesIO(datos))
    except zipfile.BadZipFile as exc:
        raise ErrorDano("El archivo no es un ZIP válido.") from exc

    with zf:
        total = 0
        for info in zf.infolist():
            nombre = info.filename
            total += info.file_size
            if total > MAX_DESCOMPRIMIDO:
                raise ErrorDano("El respaldo descomprimido es demasiado grande.")
            if nombre == "respaldo.json":
                continue
            if nombre.startswith("danios/") and ARCHIVO_FOTO.fullmatch(nombre[len("danios/"):]):
                if info.file_size > MAX_FOTO:
                    raise ErrorDano("Una foto del respaldo supera los 5 MB.")
                continue
            raise ErrorDano(f"El respaldo contiene un archivo no permitido: {nombre}")
        if "respaldo.json" not in zf.namelist():
            raise ErrorDano("El respaldo no contiene respaldo.json.")

        try:
            contenido = json.loads(zf.read("respaldo.json").decode("utf-8-sig"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ErrorDano("respaldo.json no es un JSON válido.") from exc
        db = contenido.get("db") if isinstance(contenido, dict) and isinstance(contenido.get("db"), dict) else contenido
        try:
            persistencia.validar_db_json(db)
        except ValueError as exc:
            raise ErrorDano(str(exc)) from exc

        fotos: dict[str, bytes] = {}
        for nombre in zf.namelist():
            if not nombre.startswith("danios/"):
                continue
            archivo = nombre[len("danios/"):]
            datos_foto = zf.read(nombre)
            tipo = tipo_foto(datos_foto)
            if tipo is None or not archivo.endswith(tipo[1]):
                raise ErrorDano(f"La foto {archivo} no es una imagen JPG, PNG o WEBP válida.")
            fotos[archivo] = datos_foto

    carpeta.mkdir(parents=True, exist_ok=True)
    for archivo, datos_foto in fotos.items():
        ruta = carpeta / archivo
        if not ruta.exists():
            ruta.write_bytes(datos_foto)

    faltantes = []
    for danio in db.get("danios") or []:
        for foto in danio.get("fotos") or []:
            archivo = str(foto.get("archivo") or "")
            if archivo and not (carpeta / archivo).is_file():
                faltantes.append(archivo)

    resultado = persistencia_mysql.reemplazar_db_json(cfg, db, restaurar=True)
    resultado["fotosRestauradas"] = len(fotos)
    resultado["fotosFaltantes"] = faltantes
    return resultado
