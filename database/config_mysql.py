#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Configuración de la conexión MySQL/MariaDB.

Los datos se leen, en este orden:

1. Variables de entorno del proceso.
2. Archivo `.env` en la raíz del proyecto (mismo directorio que server.py).

Nunca se guardan credenciales en el código. El archivo `.env` no se sirve por
HTTP ni se incluye en los respaldos de la aplicación.

Variables reconocidas:

    MYSQL_HOST       (por defecto 127.0.0.1)
    MYSQL_PORT       (por defecto 3306)
    MYSQL_USER       (por defecto root)
    MYSQL_PASSWORD   (por defecto vacío)
    MYSQL_DATABASE   (por defecto netbooksla35)
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent.parent
ARCHIVO_ENV = BASE_DIR / ".env"

VALORES_POR_DEFECTO = {
    "host": "127.0.0.1",
    "port": 3306,
    "user": "root",
    "password": "",
    "database": "netbooksla35",
}


def _limpiar(valor: str) -> str:
    valor = valor.strip()
    if len(valor) >= 2 and valor[0] == valor[-1] and valor[0] in ("'", '"'):
        return valor[1:-1]
    return valor


def leer_env(ruta: Path | None = None) -> dict[str, str]:
    """Lee un `.env` simple (clave=valor), sin dependencias externas."""
    ruta = ruta or ARCHIVO_ENV
    datos: dict[str, str] = {}
    if not ruta.exists():
        return datos
    for linea in ruta.read_text(encoding="utf-8-sig").splitlines():
        linea = linea.strip()
        if not linea or linea.startswith("#"):
            continue
        if linea.lower().startswith("export "):
            linea = linea[7:].strip()
        if "=" not in linea:
            continue
        clave, valor = linea.split("=", 1)
        clave = clave.strip()
        if not clave:
            continue
        datos[clave] = _limpiar(valor)
    return datos


def cargar_config(ruta: Path | None = None) -> dict[str, Any]:
    """Devuelve la configuración MySQL combinando `.env` y el entorno."""
    archivo = leer_env(ruta)

    def valor(clave: str, defecto: Any) -> Any:
        if clave in os.environ:
            return os.environ[clave]
        if clave in archivo:
            return archivo[clave]
        return defecto

    host = str(valor("MYSQL_HOST", VALORES_POR_DEFECTO["host"]))
    try:
        puerto = int(valor("MYSQL_PORT", VALORES_POR_DEFECTO["port"]))
    except (TypeError, ValueError):
        puerto = int(VALORES_POR_DEFECTO["port"])

    return {
        "host": host,
        "port": puerto,
        "user": str(valor("MYSQL_USER", VALORES_POR_DEFECTO["user"])),
        "password": str(valor("MYSQL_PASSWORD", VALORES_POR_DEFECTO["password"])),
        "database": str(valor("MYSQL_DATABASE", VALORES_POR_DEFECTO["database"])),
    }


if __name__ == "__main__":  # muestra la configuración sin la contraseña
    cfg = cargar_config()
    cfg["password"] = "*" * len(cfg["password"])
    print(cfg)
