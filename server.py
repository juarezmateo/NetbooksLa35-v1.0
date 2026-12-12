#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Servidor local de NetbooksLa35.

Sirve los archivos de la aplicación y conecta el frontend con MySQL/MariaDB:

    GET  /api/db       -> {ok, db, meta}
    GET  /api/estado   -> {ok, meta}
    PUT  /api/db       -> guarda {db: {...}}
    POST /api/db       -> igual que PUT (se usa con sendBeacon al cerrar)
    POST /api/danos/foto        -> sube una foto (cuerpo binario, máx. 5 MB)
    GET  /api/danos/foto/<file> -> sirve la foto desde storage/danios

La conexión se configura con `.env` o variables de entorno (nunca en el
código). Ver `.env.example` y `database/config_mysql.py`.

Uso:

    pip install pymysql
    python server.py
    python server.py --port 8080
    python server.py --host 0.0.0.0 --port 8080
    python server.py --sin-demo
    python server.py --abrir

En el primer arranque se crea la base `netbooksla35`, se aplica el esquema
MySQL y se cargan las semillas de `database/mysql/`. Si ya existe, solo se
aplican las migraciones pendientes.
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import re
import sys
import threading
import time
import traceback
import urllib.parse
import uuid
import webbrowser
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent

# Permite importar los módulos de database/.
sys.path.insert(0, str(BASE_DIR / "database"))
import config_mysql  # noqa: E402
import persistencia  # noqa: E402
import persistencia_mysql  # noqa: E402
import danos_api  # noqa: E402
import autenticacion  # noqa: E402

MAX_CUERPO = 64 * 1024 * 1024  # 64 MB: respaldos con firmas y fotos incluidas
MAX_FOTO = 5 * 1024 * 1024  # 5 MB por foto del historial de daños
FOTOS_DANIOS_DIR = BASE_DIR / "storage" / "danios"
ARCHIVO_FOTO = re.compile(r"^[0-9a-f]{32}\.(?:jpg|png|webp)$")
CANDADO = threading.RLock()

EXTENSIONES_BLOQUEADAS = {
    ".sql", ".py", ".pyc", ".pyo",
    ".tmp", ".bak", ".log",
}
PREFIJOS_BLOQUEADOS = ("database", "storage", ".git", "__pycache__", ".")


# ---------------------------------------------------------------------------
# Base de datos
# ---------------------------------------------------------------------------
_CHEQUEO_BASE_SEG = 60.0
_ultimo_chequeo_base = float("-inf")


def _asegurar_base() -> bool:
    """Crea o migra la base, pero no repite la comprobación en cada petición.

    El chequeo completo cuesta unos 40 ms. Se repite como máximo cada minuto;
    si falla, la próxima petición vuelve a intentarlo.
    """
    global _ultimo_chequeo_base
    if time.monotonic() - _ultimo_chequeo_base < _CHEQUEO_BASE_SEG:
        return False
    creada = persistencia_mysql.asegurar_base(
        Handler.mysql_cfg, incluir_demo=Handler.incluir_demo
    )
    _ultimo_chequeo_base = time.monotonic()
    return creada


def _leer_db() -> dict[str, Any]:
    return persistencia_mysql.leer_db_json(Handler.mysql_cfg)


def _guardar_db(db: dict[str, Any], restaurar: bool = False) -> dict[str, Any]:
    return persistencia_mysql.reemplazar_db_json(Handler.mysql_cfg, db, restaurar=restaurar)


def _meta() -> dict[str, Any]:
    meta = persistencia_mysql.estado_base(Handler.mysql_cfg)
    meta["actualizado"] = int(time.time() * 1000)
    return meta


def _respuesta_json(
    handler: SimpleHTTPRequestHandler,
    estado: int,
    datos: dict[str, Any],
    cabeceras: dict[str, str] | None = None,
) -> None:
    cuerpo = json.dumps(datos, ensure_ascii=False).encode("utf-8")
    handler.send_response(estado)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(cuerpo)))
    handler.send_header("Cache-Control", "no-store")
    for nombre, valor in (cabeceras or {}).items():
        handler.send_header(nombre, valor)
    handler.end_headers()
    try:
        handler.wfile.write(cuerpo)
    except (BrokenPipeError, ConnectionResetError):
        pass


def _leer_cuerpo(handler: SimpleHTTPRequestHandler) -> bytes:
    try:
        largo = int(handler.headers.get("Content-Length") or "0")
    except ValueError:
        largo = 0
    if largo <= 0:
        return b""
    if largo > MAX_CUERPO:
        raise ValueError("El cuerpo de la solicitud es demasiado grande.")
    return handler.rfile.read(largo)


def _leer_foto(handler: SimpleHTTPRequestHandler) -> bytes:
    try:
        largo = int(handler.headers.get("Content-Length") or "0")
    except ValueError:
        largo = 0
    if largo <= 0:
        raise ValueError("No se recibió ninguna foto.")
    if largo > MAX_FOTO:
        raise ValueError("La foto supera el máximo permitido de 5 MB.")
    datos = handler.rfile.read(largo)
    if len(datos) != largo:
        raise ValueError("La foto llegó incompleta. Intentá subirla de nuevo.")
    return datos


def _tipo_foto(datos: bytes) -> tuple[str, str] | None:
    """Detecta el formato real por la firma del archivo, no por el nombre."""
    return danos_api.tipo_foto(datos)


def _ruta_prohibida(ruta: str) -> bool:
    partes = [p for p in Path(urllib.parse.unquote(ruta)).parts if p not in ("/", "\\", "")]
    if not partes:
        return False
    if partes[0].lower() in PREFIJOS_BLOQUEADOS:
        return True
    return Path(partes[-1]).suffix.lower() in EXTENSIONES_BLOQUEADAS


_LIMPIEZA_FOTOS_SEG = 1800


def _limpiar_fotos_periodicamente() -> None:
    """Borra cada media hora las fotos de daños que quedaron sin usar."""
    while True:
        time.sleep(_LIMPIEZA_FOTOS_SEG)
        try:
            with CANDADO:
                borradas = danos_api.limpiar_fotos_huerfanas(Handler.mysql_cfg, FOTOS_DANIOS_DIR)
            if borradas:
                print(f"Limpieza de fotos: se borraron {borradas} foto(s) sin uso.", file=sys.stderr)
        except Exception as exc:  # noqa: BLE001
            print(f"Limpieza de fotos omitida: {exc}", file=sys.stderr)


def _mensaje_error_amigable(exc: Exception) -> str:
    texto = str(exc)
    if "2003" in texto or "Can't connect" in texto or "10061" in texto:
        return "No se pudo conectar con la base de datos. Verificá que MySQL esté iniciado en XAMPP y volvé a intentar."
    return "No se pudo completar la operación. Volvé a intentar; si el problema continúa, revisá la consola del servidor."


RUTAS_PUBLICAS_API = {
    ("GET", "/api/estado"),
    ("GET", "/api/sesion"),
    ("POST", "/api/sesion"),
    ("DELETE", "/api/sesion"),
}


def _info_login(cred: dict[str, Any]) -> dict[str, Any]:
    return {
        "seguridad": {
            "maxIntentos": cred["maxIntentos"],
            "minutosBloqueo": cred["minutosBloqueo"],
            "minutosInactividad": cred["minutosInactividad"],
        },
        "estadisticas": {"notebooks": cred["notebooks"], "carros": cred["carros"]},
    }


def _texto_bloqueo(segundos: int) -> str:
    minutos = max(1, -(-segundos // 60))
    return (
        "Demasiados intentos fallidos. El acceso quedó bloqueado por "
        f"{minutos} {'minuto' if minutos == 1 else 'minutos'}."
    )


class Handler(SimpleHTTPRequestHandler):
    mysql_cfg: dict[str, Any] = {}
    incluir_demo: bool = True

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    # ------------------------------ Registro ------------------------------
    def log_message(self, formato: str, *args: Any) -> None:
        sys.stderr.write("[%s] %s\n" % (self.log_date_time_string(), formato % args))

    # ------------------------------ Sesión --------------------------------
    def _token_cookie(self) -> str | None:
        for parte in (self.headers.get("Cookie") or "").split(";"):
            nombre, _, valor = parte.strip().partition("=")
            if nombre == autenticacion.NOMBRE_COOKIE and valor:
                return valor
        return None

    def _sesion_actual(self) -> dict[str, str] | None:
        return autenticacion.sesion_de(self._token_cookie())

    def _bloquear_sin_sesion(self, metodo: str, ruta: str) -> bool:
        """Devuelve True (y responde 401) si la ruta de API exige sesión y no la hay."""
        if not ruta.startswith("/api/") or (metodo, ruta) in RUTAS_PUBLICAS_API:
            return False
        if self._sesion_actual():
            return False
        _respuesta_json(self, HTTPStatus.UNAUTHORIZED, {
            "ok": False,
            "error": "Tu sesión no está iniciada o venció. Volvé a iniciar sesión.",
        })
        return True

    def _datos_con_sesion(self) -> dict[str, Any]:
        """Los datos del cuerpo, con el administrador que indica la sesión del servidor."""
        datos = self._datos_json()
        sesion = self._sesion_actual() or {}
        datos["usuario"] = sesion.get("usuario", "admin")
        datos["nombre"] = sesion.get("nombre", "Administrador")
        return datos

    def _api_sesion_leer(self) -> None:
        try:
            with CANDADO:
                info = _info_login(persistencia_mysql.leer_credenciales(Handler.mysql_cfg))
        except Exception as exc:  # noqa: BLE001
            return self._responder_error(exc)
        sesion = self._sesion_actual()
        if sesion:
            return _respuesta_json(self, HTTPStatus.OK, {"ok": True, "sesion": sesion, **info})
        _respuesta_json(self, HTTPStatus.UNAUTHORIZED, {
            "ok": False,
            "error": "Iniciá sesión para continuar.",
            **info,
        })

    def _api_sesion_iniciar(self) -> None:
        try:
            datos = self._datos_json()
            with CANDADO:
                cred = persistencia_mysql.leer_credenciales(Handler.mysql_cfg)
                info = _info_login(cred)
                espera = autenticacion.bloqueo_restante_seg()
                if espera:
                    return _respuesta_json(self, HTTPStatus.TOO_MANY_REQUESTS, {
                        "ok": False, "error": _texto_bloqueo(espera), "bloqueoSeg": espera, **info,
                    })
                usuario_ok = str(datos.get("usuario") or "").strip().lower() == cred["usuario"].lower()
                clave_ok = str(datos.get("passHash") or "") == cred["passHash"]
                if not (usuario_ok and clave_ok):
                    espera = autenticacion.registrar_fallo(cred["maxIntentos"], cred["minutosBloqueo"])
                    if espera:
                        return _respuesta_json(self, HTTPStatus.TOO_MANY_REQUESTS, {
                            "ok": False, "error": _texto_bloqueo(espera), "bloqueoSeg": espera, **info,
                        })
                    return _respuesta_json(self, HTTPStatus.UNAUTHORIZED, {
                        "ok": False,
                        "error": "Usuario o contraseña incorrectos.",
                        "motivo": "clave" if usuario_ok else "usuario",
                        **info,
                    })
                autenticacion.registrar_exito()
                token = autenticacion.crear_sesion(cred["usuario"], cred["nombre"])
        except Exception as exc:  # noqa: BLE001
            return self._responder_error(exc)
        _respuesta_json(self, HTTPStatus.OK, {
            "ok": True,
            "sesion": {"usuario": cred["usuario"], "nombre": cred["nombre"]},
            **info,
        }, cabeceras={
            "Set-Cookie": f"{autenticacion.NOMBRE_COOKIE}={token}; Path=/; HttpOnly; SameSite=Strict; "
                          f"Max-Age={autenticacion.DURACION_SESION_SEG}",
        })

    def _api_sesion_cerrar(self) -> None:
        autenticacion.cerrar_sesion(self._token_cookie())
        _respuesta_json(self, HTTPStatus.OK, {"ok": True}, cabeceras={
            "Set-Cookie": f"{autenticacion.NOMBRE_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0",
        })

    def _api_clave_cambiar(self) -> None:
        try:
            datos = self._datos_json()
            nueva = str(datos.get("passHashNueva") or "")
            if not autenticacion.HASH_VALIDO.fullmatch(nueva):
                raise ValueError("La nueva contraseña no es válida.")
            with CANDADO:
                cred = persistencia_mysql.leer_credenciales(Handler.mysql_cfg)
                if str(datos.get("passHashActual") or "") != cred["passHash"]:
                    return _respuesta_json(self, HTTPStatus.FORBIDDEN, {
                        "ok": False, "error": "La contraseña actual no es correcta.",
                    })
                persistencia_mysql.guardar_clave_admin(Handler.mysql_cfg, nueva)
        except Exception as exc:  # noqa: BLE001
            return self._responder_error(exc)
        _respuesta_json(self, HTTPStatus.OK, {"ok": True})

    # ------------------------------ Cabeceras -----------------------------
    def end_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "same-origin")
        super().end_headers()

    # -------------------------------- GET ---------------------------------
    def do_GET(self) -> None:  # noqa: N802
        ruta = urllib.parse.urlparse(self.path).path
        if self._bloquear_sin_sesion("GET", ruta):
            return
        if ruta == "/api/sesion":
            return self._api_sesion_leer()
        if ruta == "/api/db":
            return self._api_leer()
        if ruta == "/api/estado":
            return self._api_estado()
        if ruta.startswith("/api/danos/foto/"):
            return self._api_foto_dano(urllib.parse.unquote(ruta[len("/api/danos/foto/"):]))
        if ruta == "/api/respaldo.zip":
            return self._api_respaldo_zip()
        if ruta.startswith("/api/"):
            return _respuesta_json(self, HTTPStatus.NOT_FOUND, {"ok": False, "error": "API desconocida."})
        if _ruta_prohibida(ruta):
            return self.send_error(HTTPStatus.NOT_FOUND, "Archivo no disponible.")
        return super().do_GET()

    # -------------------------------- PUT ---------------------------------
    def do_PUT(self) -> None:  # noqa: N802
        ruta = urllib.parse.urlparse(self.path).path
        if self._bloquear_sin_sesion("PUT", ruta):
            return
        if ruta == "/api/db":
            return self._api_guardar()
        if ruta == "/api/sesion/clave":
            return self._api_clave_cambiar()
        return _respuesta_json(self, HTTPStatus.NOT_FOUND, {"ok": False, "error": "API desconocida."})

    # ------------------------------- PATCH --------------------------------
    def do_PATCH(self) -> None:  # noqa: N802
        ruta = urllib.parse.urlparse(self.path).path
        if self._bloquear_sin_sesion("PATCH", ruta):
            return
        if ruta.startswith("/api/danos/") and not ruta.startswith("/api/danos/foto/"):
            return self._api_cambiar_dano(ruta)
        return _respuesta_json(self, HTTPStatus.NOT_FOUND, {"ok": False, "error": "API desconocida."})

    # ------------------------------- DELETE -------------------------------
    def do_DELETE(self) -> None:  # noqa: N802
        ruta = urllib.parse.urlparse(self.path).path
        if self._bloquear_sin_sesion("DELETE", ruta):
            return
        if ruta == "/api/sesion":
            return self._api_sesion_cerrar()
        if ruta.startswith("/api/danos/foto/"):
            return self._api_eliminar_foto(urllib.parse.unquote(ruta[len("/api/danos/foto/"):]))
        return _respuesta_json(self, HTTPStatus.NOT_FOUND, {"ok": False, "error": "API desconocida."})

    # -------------------------------- POST --------------------------------
    def do_POST(self) -> None:  # noqa: N802
        ruta = urllib.parse.urlparse(self.path).path
        if self._bloquear_sin_sesion("POST", ruta):
            return
        if ruta == "/api/sesion":
            return self._api_sesion_iniciar()
        if ruta == "/api/db":
            return self._api_guardar()
        if ruta == "/api/danos/foto":
            return self._api_subir_foto()
        if ruta == "/api/danos":
            return self._api_crear_dano()
        if ruta == "/api/respaldo/zip":
            return self._api_importar_zip()
        return _respuesta_json(self, HTTPStatus.NOT_FOUND, {"ok": False, "error": "API desconocida."})

    # ------------------------------- Listado ------------------------------
    def list_directory(self, path: str):  # noqa: D401, ANN001
        self.send_error(HTTPStatus.NOT_FOUND, "Listado de directorios deshabilitado.")
        return None

    # ------------------------------- API ----------------------------------
    def _api_estado(self) -> None:
        with CANDADO:
            try:
                _asegurar_base()
                _respuesta_json(self, HTTPStatus.OK, {"ok": True, "meta": _meta()})
            except Exception as exc:  # noqa: BLE001
                self._responder_error(exc)

    def _api_leer(self) -> None:
        with CANDADO:
            try:
                _asegurar_base()
                db = persistencia.ocultar_hash_admin(_leer_db())
                _respuesta_json(self, HTTPStatus.OK, {"ok": True, "db": db, "meta": _meta()})
            except Exception as exc:  # noqa: BLE001
                self._responder_error(exc)

    def _api_guardar(self) -> None:
        try:
            cuerpo = _leer_cuerpo(self)
            if not cuerpo:
                raise ValueError("La solicitud no contiene datos.")
            datos = json.loads(cuerpo.decode("utf-8-sig"))
            db = datos.get("db") if isinstance(datos, dict) and isinstance(datos.get("db"), dict) else datos
            persistencia.validar_db_json(db)
            restaurar = bool(isinstance(datos, dict) and datos.get("restaurar"))
        except Exception as exc:  # noqa: BLE001
            return _respuesta_json(self, HTTPStatus.BAD_REQUEST, {"ok": False, "error": str(exc)})

        with CANDADO:
            try:
                resultado = _guardar_db(db, restaurar=restaurar)
                _respuesta_json(self, HTTPStatus.OK, {
                    "ok": True,
                    "meta": _meta(),
                    "resultado": persistencia.resultados_para_json(resultado),
                })
            except Exception as exc:  # noqa: BLE001
                self._responder_error(exc)

    # ------------------------ Historial de daños (por registro) -------------
    def _datos_json(self) -> dict[str, Any]:
        cuerpo = _leer_cuerpo(self)
        try:
            datos = json.loads(cuerpo.decode("utf-8-sig")) if cuerpo else {}
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValueError("El cuerpo de la solicitud no es JSON válido.") from exc
        if not isinstance(datos, dict):
            raise ValueError("El cuerpo de la solicitud debe ser un objeto JSON.")
        return datos

    def _responder_error(self, exc: Exception) -> None:
        if isinstance(exc, ValueError):
            return _respuesta_json(self, HTTPStatus.BAD_REQUEST, {"ok": False, "error": str(exc)})
        print(f"Error interno: {exc!r}", file=sys.stderr)
        traceback.print_exception(exc, file=sys.stderr)
        return _respuesta_json(self, HTTPStatus.INTERNAL_SERVER_ERROR, {
            "ok": False,
            "error": _mensaje_error_amigable(exc),
        })

    def _api_crear_dano(self) -> None:
        try:
            datos = self._datos_con_sesion()
            with CANDADO:
                resultado = danos_api.crear_dano(Handler.mysql_cfg, FOTOS_DANIOS_DIR, datos)
        except Exception as exc:  # noqa: BLE001
            return self._responder_error(exc)
        _respuesta_json(self, HTTPStatus.CREATED, {"ok": True, **resultado})

    def _api_cambiar_dano(self, ruta: str) -> None:
        partes = ruta[len("/api/danos/"):].split("/")
        acciones = ("estado", "responsable", "editar", "anular")
        if len(partes) != 2 or not partes[0] or partes[1] not in acciones:
            return _respuesta_json(self, HTTPStatus.NOT_FOUND, {"ok": False, "error": "Acción de daño desconocida."})
        danio_id = urllib.parse.unquote(partes[0])
        accion = partes[1]
        try:
            datos = self._datos_con_sesion()
            usuario = str(datos.get("usuario") or "")
            nombre = str(datos.get("nombre") or "")
            with CANDADO:
                if accion == "estado":
                    resultado = danos_api.cambiar_estado(Handler.mysql_cfg, danio_id, datos.get("estado"), usuario, nombre)
                elif accion == "responsable":
                    resultado = danos_api.cambiar_responsable(Handler.mysql_cfg, danio_id, datos.get("docenteId"), usuario, nombre)
                elif accion == "editar":
                    cambios = {clave: datos[clave] for clave in ("descripcion", "categoria") if clave in datos}
                    resultado = danos_api.editar(Handler.mysql_cfg, danio_id, cambios, datos.get("motivo"), usuario, nombre)
                else:
                    resultado = danos_api.anular(Handler.mysql_cfg, danio_id, datos.get("motivo"), usuario, nombre)
        except Exception as exc:  # noqa: BLE001
            return self._responder_error(exc)
        _respuesta_json(self, HTTPStatus.OK, {"ok": True, **resultado})

    def _api_eliminar_foto(self, archivo: str) -> None:
        try:
            with CANDADO:
                borrada = danos_api.eliminar_foto_sin_uso(Handler.mysql_cfg, FOTOS_DANIOS_DIR, archivo)
        except Exception as exc:  # noqa: BLE001
            return self._responder_error(exc)
        _respuesta_json(self, HTTPStatus.OK, {"ok": True, "borrada": borrada})

    # ------------------------------ Respaldo ZIP ----------------------------
    def _api_respaldo_zip(self) -> None:
        try:
            with CANDADO:
                _asegurar_base()
                datos = danos_api.exportar_zip(Handler.mysql_cfg, FOTOS_DANIOS_DIR)
        except Exception as exc:  # noqa: BLE001
            return self._responder_error(exc)
        nombre = "respaldo-netbooksla35-" + time.strftime("%Y%m%d-%H%M") + ".zip"
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "application/zip")
        self.send_header("Content-Length", str(len(datos)))
        self.send_header("Content-Disposition", 'attachment; filename="' + nombre + '"')
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(datos)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _api_importar_zip(self) -> None:
        try:
            datos = _leer_cuerpo(self)
            with CANDADO:
                resultado = danos_api.importar_zip(Handler.mysql_cfg, FOTOS_DANIOS_DIR, datos)
        except Exception as exc:  # noqa: BLE001
            return self._responder_error(exc)
        _respuesta_json(self, HTTPStatus.OK, {
            "ok": True,
            "resultado": {
                **persistencia.resultados_para_json(resultado),
                "fotosRestauradas": resultado.get("fotosRestauradas", 0),
                "fotosFaltantes": resultado.get("fotosFaltantes", []),
            },
        })

    # --------------------------- Fotos de daños ---------------------------
    def _api_subir_foto(self) -> None:
        try:
            datos = _leer_foto(self)
            tipo = _tipo_foto(datos)
            if tipo is None:
                raise ValueError("El archivo no es una imagen JPG, PNG o WEBP válida.")
            FOTOS_DANIOS_DIR.mkdir(parents=True, exist_ok=True)
            archivo = uuid.uuid4().hex + tipo[1]
            ruta = FOTOS_DANIOS_DIR / archivo
            try:
                with ruta.open("xb") as destino:
                    destino.write(datos)
            except OSError as exc:
                raise RuntimeError(
                    "No se pudo guardar la foto en el servidor. "
                    "Verificá que la carpeta storage/danios tenga permisos de escritura."
                ) from exc
        except ValueError as exc:
            return _respuesta_json(self, HTTPStatus.BAD_REQUEST, {"ok": False, "error": str(exc)})
        except Exception as exc:  # noqa: BLE001
            return _respuesta_json(self, HTTPStatus.INTERNAL_SERVER_ERROR, {"ok": False, "error": str(exc)})

        _respuesta_json(self, HTTPStatus.CREATED, {
            "ok": True,
            "foto": {
                "archivo": archivo,
                "url": "api/danos/foto/" + archivo,
                "tipo": tipo[0],
                "bytes": len(datos),
            },
        })

    def _api_foto_dano(self, archivo: str) -> None:
        if not ARCHIVO_FOTO.fullmatch(archivo):
            return _respuesta_json(self, HTTPStatus.NOT_FOUND, {"ok": False, "error": "Foto no encontrada."})
        ruta = FOTOS_DANIOS_DIR / archivo
        if not ruta.is_file():
            return _respuesta_json(self, HTTPStatus.NOT_FOUND, {"ok": False, "error": "Foto no encontrada."})
        try:
            cuerpo = ruta.read_bytes()
        except OSError:
            return _respuesta_json(self, HTTPStatus.INTERNAL_SERVER_ERROR, {"ok": False, "error": "No se pudo leer la foto."})
        tipo = mimetypes.guess_type(archivo)[0] or "application/octet-stream"
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(cuerpo)))
        self.send_header("Content-Disposition", 'inline; filename="' + archivo + '"')
        self.send_header("Cache-Control", "private, max-age=31536000, immutable")
        self.end_headers()
        try:
            self.wfile.write(cuerpo)
        except (BrokenPipeError, ConnectionResetError):
            pass


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Servidor local de NetbooksLa35 con MySQL/MariaDB."
    )
    parser.add_argument("--host", default="127.0.0.1", help="Interfaz de escucha (por defecto 127.0.0.1).")
    parser.add_argument("--port", type=int, default=8000, help="Puerto (por defecto 8000).")
    parser.add_argument("--sin-demo", action="store_true", help="Crear la base sin préstamos de demostración.")
    parser.add_argument("--abrir", action="store_true", help="Abrir el navegador al iniciar.")
    args = parser.parse_args(argv)

    try:
        import pymysql  # noqa: F401  (comprobación temprana con mensaje claro)
    except ImportError:
        print("Falta el conector de MySQL. Instalalo con:\n\n    pip install pymysql", file=sys.stderr)
        return 1

    mysql_cfg = config_mysql.cargar_config()
    Handler.mysql_cfg = mysql_cfg
    Handler.incluir_demo = not args.sin_demo

    try:
        creada = _asegurar_base()
        borradas = danos_api.limpiar_fotos_huerfanas(mysql_cfg, FOTOS_DANIOS_DIR)
        if borradas:
            print(f"Se borraron {borradas} foto(s) de daños que no estaban asociadas a ningún registro.")
    except Exception as exc:  # noqa: BLE001
        print(f"No se pudo preparar la base MySQL: {exc}", file=sys.stderr)
        print("Verificá que XAMPP/MySQL esté iniciado y que exista el archivo .env:", file=sys.stderr)
        print("    MYSQL_HOST=127.0.0.1", file=sys.stderr)
        print("    MYSQL_PORT=3306", file=sys.stderr)
        print("    MYSQL_USER=root", file=sys.stderr)
        print("    MYSQL_PASSWORD=", file=sys.stderr)
        print("    MYSQL_DATABASE=netbooksla35", file=sys.stderr)
        return 1

    mimetypes.add_type("application/javascript", ".js")
    mimetypes.add_type("text/css", ".css")
    mimetypes.add_type("image/svg+xml", ".svg")

    try:
        servidor = ThreadingHTTPServer((args.host, args.port), Handler)
    except OSError as exc:
        print(f"No se pudo iniciar el servidor en {args.host}:{args.port}: {exc}", file=sys.stderr)
        print("Probá con otro puerto, por ejemplo: python server.py --port 8080", file=sys.stderr)
        return 1

    threading.Thread(target=_limpiar_fotos_periodicamente, daemon=True).start()

    url = f"http://{args.host}:{args.port}/"
    print("NetbooksLa35 — servidor local")
    print(f"  Aplicación: {url}")
    print(
        "  Base MySQL: "
        f"mysql://{mysql_cfg['host']}:{mysql_cfg['port']}/{mysql_cfg['database']} "
        f"(usuario {mysql_cfg['user']})"
    )
    print(f"  Estado: {'creada' if creada else 'existente'}")
    print("  Para detenerlo: Ctrl+C")

    if args.abrir:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()

    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor detenido.")
    finally:
        servidor.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
