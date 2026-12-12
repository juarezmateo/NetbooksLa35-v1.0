#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Genera un volcado MySQL/MariaDB listo para phpMyAdmin.

El volcado se arma con los archivos versionados del proyecto:

  * database/mysql/esquema_mysql.sql   (tablas, índices, vistas y disparadores)
  * database/mysql/datos_iniciales.sql (configuración, catálogos y notebooks)
  * database/mysql/datos_demo.sql      (préstamos de ejemplo, opcional)

No necesita una conexión MySQL: el resultado es reproducible y
sirve como demo o como respaldo inicial del sistema.

Uso:
    python database/exportar_mysql.py
    python database/exportar_mysql.py --sin-demo
    python database/exportar_mysql.py --salida database/mysql/netbooksla35_demo.sql
    python database/exportar_mysql.py --nombre-db netbooksla35
"""

from __future__ import annotations

import argparse
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable

BASE_DIR = Path(__file__).resolve().parent
MYSQL_DIR = BASE_DIR / "mysql"
ESQUEMA = MYSQL_DIR / "esquema_mysql.sql"
DATOS_INICIALES = MYSQL_DIR / "datos_iniciales.sql"
DATOS_DEMO = MYSQL_DIR / "datos_demo.sql"
SALIDA_POR_DEFECTO = MYSQL_DIR / "netbooksla35_demo.sql"

TABLAS = (
    "schema_migrations",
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


def _leer(ruta: Path) -> str:
    if not ruta.exists():
        raise FileNotFoundError(f"No se encontró el archivo SQL: {ruta}")
    return ruta.read_text(encoding="utf-8")


def _validar_esquema(texto: str) -> None:
    for tabla in TABLAS:
        if f"CREATE TABLE IF NOT EXISTS {tabla}" not in texto:
            raise ValueError(f"El esquema MySQL no contiene la tabla '{tabla}'.")
    if "DELIMITER $$" not in texto or "DELIMITER ;" not in texto:
        raise ValueError("El esquema MySQL no contiene los disparadores con DELIMITER.")


def _contar_inserts(texto: str) -> int:
    return sum(
        1
        for linea in texto.splitlines()
        if linea.upper().startswith("INSERT INTO ")
    )


def exportar(salida: Path, nombre_db: str, incluir_demo: bool = True) -> dict[str, int]:
    if not nombre_db or not nombre_db.replace("_", "").isalnum():
        raise ValueError(
            "El nombre de la base solo puede tener letras, números y guiones bajos."
        )

    esquema = _leer(ESQUEMA)
    _validar_esquema(esquema)

    iniciales = _leer(DATOS_INICIALES)
    demo = _leer(DATOS_DEMO) if incluir_demo else ""
    conteos = {
        "datos_iniciales": _contar_inserts(iniciales),
        "datos_demo": _contar_inserts(demo) if demo else 0,
    }
    total = sum(conteos.values())

    ahora = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%SZ")
    partes: list[str] = [
        "-- ============================================================================",
        "-- NetbooksLa35 — Volcado MySQL/MariaDB para phpMyAdmin",
        "-- Generado por database/exportar_mysql.py",
        f"-- Fecha: {ahora}",
        f"-- Filas exportadas: {total}",
        "-- ----------------------------------------------------------------------------",
        "-- Importar en phpMyAdmin:",
        "--   1. Abrir http://localhost/phpmyadmin",
        "--   2. Pestaña «Importar» → elegir este archivo → Continuar.",
        "-- O desde la consola de XAMPP:",
        f"--   mysql -u root -p < {salida.name}",
        "-- ============================================================================",
        "",
        "SET NAMES utf8mb4;",
        "SET time_zone = '+00:00';",
        "SET FOREIGN_KEY_CHECKS = 0;",
        "SET SQL_MODE = 'NO_AUTO_VALUE_ON_ZERO';",
        "",
        f"CREATE DATABASE IF NOT EXISTS `{nombre_db}`",
        "  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;",
        f"USE `{nombre_db}`;",
        "",
        "-- Se eliminan los objetos anteriores para que la importación sea repetible.",
        "DROP VIEW IF EXISTS vw_avisos;",
        "DROP VIEW IF EXISTS vw_docentes;",
        "DROP VIEW IF EXISTS vw_prestamos;",
        "DROP VIEW IF EXISTS vw_notebooks;",
        "DROP VIEW IF EXISTS vw_inventario;",
        "DROP TRIGGER IF EXISTS trg_item_ai;",
        "DROP TRIGGER IF EXISTS trg_item_au;",
        "DROP TRIGGER IF EXISTS trg_item_ad;",
        "DROP TRIGGER IF EXISTS trg_prestamo_ad;",
    ]
    for tabla in reversed(TABLAS):
        partes.append(f"DROP TABLE IF EXISTS `{tabla}`;")
    partes.append("")

    partes.append("-- ------------------------------ ESQUEMA ------------------------------------")
    partes.append(esquema.rstrip())
    partes.append("")

    partes.append("-- ------------------------------- DATOS -------------------------------------")
    partes.append("START TRANSACTION;")
    partes.append("")
    partes.append(f"-- datos_iniciales: {conteos['datos_iniciales']} fila(s)")
    partes.append(iniciales.rstrip())
    if demo:
        partes.append("")
        partes.append(f"-- datos_demo: {conteos['datos_demo']} fila(s)")
        partes.append(demo.rstrip())
    partes.append("")
    partes.append("COMMIT;")
    partes.append("")
    partes.append("SET FOREIGN_KEY_CHECKS = 1;")
    partes.append("")
    partes.append(f"-- Fin del volcado. {total} filas.")
    partes.append("")

    salida.parent.mkdir(parents=True, exist_ok=True)
    salida.write_text("\n".join(partes), encoding="utf-8")
    return conteos


def main(argv: Iterable[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Genera un volcado MySQL/MariaDB desde las semillas del proyecto."
    )
    parser.add_argument(
        "--salida",
        type=Path,
        default=SALIDA_POR_DEFECTO,
        help="Archivo .sql de destino (por defecto database/mysql/netbooksla35_demo.sql).",
    )
    parser.add_argument(
        "--nombre-db",
        default="netbooksla35",
        help="Nombre de la base MySQL que se crea en el volcado (por defecto netbooksla35).",
    )
    parser.add_argument(
        "--sin-demo",
        action="store_true",
        help="No incluir los préstamos de demostración.",
    )
    args = parser.parse_args(list(argv) if argv is not None else None)

    salida = args.salida if args.salida.is_absolute() else (BASE_DIR.parent / args.salida)

    try:
        conteos = exportar(salida, args.nombre_db, incluir_demo=not args.sin_demo)
    except Exception as exc:  # noqa: BLE001
        print(f"No se pudo exportar: {exc}", file=sys.stderr)
        return 1

    print("Volcado MySQL generado")
    print(f"  Archivo: {salida}")
    print(f"  Base:    {args.nombre_db}")
    print(f"  Filas:   {sum(conteos.values())}")
    for grupo, total in conteos.items():
        print(f"    - {grupo}: {total}")
    print("\nImportalo desde phpMyAdmin o con: mysql -u root -p < " + salida.name)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
