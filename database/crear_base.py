#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Crea o recrea la base MySQL/MariaDB de NetbooksLa35.

Usa la configuración de `.env` o variables de entorno:

    MYSQL_HOST=127.0.0.1
    MYSQL_PORT=3306
    MYSQL_USER=root
    MYSQL_PASSWORD=
    MYSQL_DATABASE=netbooksla35

Uso:
    python database/crear_base.py              # crea la base si no existe
    python database/crear_base.py --recrear    # elimina y vuelve a crear
    python database/crear_base.py --sin-demo   # sin préstamos de ejemplo

En condiciones normales no hace falta ejecutarlo: `python server.py` crea la
base y aplica las migraciones automáticamente. Este script sirve para
inicializar el servidor MySQL desde la consola o para empezar de cero.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE_DIR))

import config_mysql  # noqa: E402
import persistencia_mysql  # noqa: E402

TABLAS = persistencia_mysql.TABLAS


def _resumen(cfg: dict[str, object]) -> None:
    db = persistencia_mysql.leer_db_json(cfg)
    print("Resumen de la base:")
    print(f"  {'configuración':<22} {'1':>6}")
    print(f"  {'docentes':<22} {len(db['docentes']):>6}")
    print(f"  {'carros':<22} {len(db['carros']):>6}")
    print(f"  {'notebooks':<22} {len(db['notebooks']):>6}")
    print(f"  {'préstamos':<22} {len(db['prestamos']):>6}")
    print(f"  {'daños':<22} {len(db.get('danios', [])):>6}")
    print(f"  {'auditoría':<22} {len(db['auditoria']):>6}")
    pendientes = sum(
        1
        for p in db["prestamos"]
        for item in p.get("items", [])
        if not item.get("devuelta")
    )
    print(f"  {'equipos pendientes':<22} {pendientes:>6}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Crea o recrea la base MySQL/MariaDB de NetbooksLa35."
    )
    parser.add_argument(
        "--recrear",
        "--forzar",
        dest="recrear",
        action="store_true",
        help="Eliminar la base existente y crearla de nuevo.",
    )
    parser.add_argument(
        "--sin-demo",
        action="store_true",
        help="No cargar los préstamos de demostración.",
    )
    args = parser.parse_args(argv)

    cfg = config_mysql.cargar_config()
    nombre = str(cfg["database"])

    if args.recrear:
        try:
            conn = persistencia_mysql.conectar(cfg, con_base=False)
            try:
                conn.execute(f"DROP DATABASE IF EXISTS `{nombre}`")
                conn.commit()
            finally:
                conn.close()
            print(f"Base anterior eliminada: {nombre}")
        except Exception as exc:  # noqa: BLE001
            print(f"No se pudo eliminar la base: {exc}", file=sys.stderr)
            return 1

    try:
        creada = persistencia_mysql.asegurar_base(
            cfg, incluir_demo=not args.sin_demo
        )
        _resumen(cfg)
    except Exception as exc:  # noqa: BLE001
        print(f"No se pudo preparar la base: {exc}", file=sys.stderr)
        print("Verificá que MySQL esté iniciado y que .env tenga los datos correctos.", file=sys.stderr)
        return 1

    print()
    print(f"Base: {nombre}")
    print(f"Estado: {'creada' if creada else 'existente'}")
    if not args.sin_demo:
        print("Se incluyeron los datos de demostración.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
