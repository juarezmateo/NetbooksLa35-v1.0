"""Autenticación del administrador en el servidor.

El navegador envía el mismo hash que guarda la base (FNV-1a con prefijo, como
en versiones anteriores), nunca la contraseña en texto. El servidor valida ese
hash, entrega una cookie de sesión HttpOnly y protege los datos de /api/.

Las sesiones viven en memoria: si el servidor se reinicia, hay que volver a
iniciar sesión. Los intentos fallidos se cuentan en el servidor además de en el
navegador, para que no se pueda saltear el bloqueo recargando la página.
"""

from __future__ import annotations

import math
import re
import secrets
import threading
import time
from typing import Any

NOMBRE_COOKIE = "nb_sesion"
DURACION_SESION_SEG = 8 * 3600
HASH_VALIDO = re.compile(r"^[0-9a-f]{8}$")

_candado = threading.Lock()
_sesiones: dict[str, dict[str, Any]] = {}
_intentos: dict[str, float] = {"fallidos": 0, "bloqueado_hasta": 0.0}


def hash_app(clave: str) -> str:
    """Mismo cálculo que hashPassword() en app.js: FNV-1a sobre 'tet35::' + clave."""
    unidades = ("tet35::" + str(clave)).encode("utf-16-le")
    h = 0x811C9DC5
    for i in range(0, len(unidades), 2):
        codigo = unidades[i] | (unidades[i + 1] << 8)
        h ^= codigo
        h = (h * 0x01000193) & 0xFFFFFFFF
    return format(h, "08x")


def crear_sesion(usuario: str, nombre: str) -> str:
    token = secrets.token_urlsafe(32)
    with _candado:
        ahora = time.time()
        for clave in [t for t, s in _sesiones.items() if s["hasta"] < ahora]:
            del _sesiones[clave]
        _sesiones[token] = {"usuario": usuario, "nombre": nombre, "hasta": ahora + DURACION_SESION_SEG}
    return token


def sesion_de(token: str | None) -> dict[str, str] | None:
    if not token:
        return None
    with _candado:
        sesion = _sesiones.get(token)
        if sesion is None:
            return None
        if sesion["hasta"] < time.time():
            del _sesiones[token]
            return None
        return {"usuario": sesion["usuario"], "nombre": sesion["nombre"]}


def cerrar_sesion(token: str | None) -> None:
    if not token:
        return
    with _candado:
        _sesiones.pop(token, None)


def bloqueo_restante_seg() -> int:
    with _candado:
        restante = _intentos["bloqueado_hasta"] - time.time()
    return max(0, math.ceil(restante)) if restante > 0 else 0


def registrar_fallo(max_intentos: int, minutos_bloqueo: int) -> int:
    """Cuenta un intento fallido. Devuelve los segundos de bloqueo, si se activó."""
    with _candado:
        _intentos["fallidos"] += 1
        if _intentos["fallidos"] >= max_intentos:
            _intentos["fallidos"] = 0
            _intentos["bloqueado_hasta"] = time.time() + minutos_bloqueo * 60
    return bloqueo_restante_seg()


def registrar_exito() -> None:
    with _candado:
        _intentos["fallidos"] = 0
        _intentos["bloqueado_hasta"] = 0.0
