# NetbooksLa35 con MySQL / MariaDB (XAMPP)

La aplicación usa **MySQL/MariaDB como único motor**. El servidor que viene con
XAMPP permite abrir los datos con **phpMyAdmin** y respaldarlos con
`mysqldump`.

MySQL guarda toda la información: configuración, administrador, docentes,
cursos, carros, notebooks, préstamos, ítems, fotos, avisos, comprobantes y
auditoría.

---

## 1. Poner en marcha la app

### Requisitos

1. Tener **XAMPP** instalado y el servicio **MySQL** iniciado desde el Panel de
   Control de XAMPP (botón *Start* en MySQL). No hace falta iniciar Apache.
2. Instalar el conector de Python:

   ```powershell
   pip install pymysql
   ```

3. Crear el archivo `.env` a partir de `.env.example`:

   ```ini
   MYSQL_HOST=127.0.0.1
   MYSQL_PORT=3306
   MYSQL_USER=root
   MYSQL_PASSWORD=
   MYSQL_DATABASE=netbooksla35
   ```

### Arrancar el servidor

Desde la carpeta del proyecto:

```powershell
python server.py
```

Con los valores habituales de XAMPP (`root`, sin contraseña, puerto 3306) no
hace falta indicar nada más. Si tu instalación usa otro usuario, contraseña o
puerto, editá `.env`. Las variables de entorno del sistema tienen prioridad
sobre el archivo.

La primera vez, el servidor:

1. Crea la base `netbooksla35` con `utf8mb4` e InnoDB.
2. Aplica `database/mysql/esquema_mysql.sql` (tablas, índices, vistas y
   disparadores).
3. Carga `datos_iniciales.sql` y, salvo que se use `--sin-demo`,
   `datos_demo.sql`.
4. Queda listo para usarse en `http://127.0.0.1:8000/`.

Si la base ya existe, solo aplica las migraciones pendientes. Cada guardado
desde la aplicación se hace dentro de una **transacción InnoDB**: se vacían las
tablas en orden seguro, se importa todo, se verifican las claves foráneas y
recién entonces se hace `COMMIT`. Si algo falla, se hace `ROLLBACK` y la base
anterior queda intacta.

### Opciones útiles

```powershell
python server.py --port 8080     # otro puerto de la app
python server.py --host 0.0.0.0  # accesible desde la red local
python server.py --sin-demo      # sin préstamos de ejemplo
python server.py --abrir         # abre el navegador al iniciar
```

---

## 2. Importar los datos en phpMyAdmin

El proyecto incluye un volcado listo para importar:

```text
database/mysql/netbooksla35_demo.sql
```

### Pasos

1. Iniciar **MySQL** en XAMPP.
2. Abrir `http://localhost/phpmyadmin`.
3. Pestaña **Importar**.
4. Elegir el archivo `database/mysql/netbooksla35_demo.sql`.
5. Pulsar **Continuar**.

El archivo:

- Crea la base `netbooksla35` si no existe, con `utf8mb4`.
- Elimina las tablas y vistas anteriores de esa base para que la importación sea
  repetible.
- Crea tablas, índices, claves foráneas, vistas y disparadores.
- Inserta los datos iniciales y los préstamos de ejemplo.
- Usa `SET FOREIGN_KEY_CHECKS = 0` durante la carga y lo restaura al final.

Después de importar, en phpMyAdmin se pueden explorar las tablas y las vistas
`vw_inventario`, `vw_notebooks`, `vw_prestamos`, `vw_docentes` y `vw_avisos`.

### Regenerar el volcado

El volcado se arma con los archivos versionados del proyecto:

```powershell
python database/exportar_mysql.py
```

Opciones:

```powershell
python database/exportar_mysql.py --sin-demo
python database/exportar_mysql.py --salida database/mysql/netbooksla35_demo.sql
python database/exportar_mysql.py --nombre-db netbooksla35
```

El exportador **no necesita PyMySQL ni una conexión MySQL**: lee el esquema y
las semillas y genera el archivo `.sql` de forma reproducible.

---

## 3. Estructura MySQL

| Archivo | Para qué sirve |
| --- | --- |
| `database/mysql/esquema_mysql.sql` | Tablas, índices, claves foráneas, vistas, disparadores y migración inicial. |
| `database/mysql/datos_iniciales.sql` | Configuración, admin, docentes, cursos, carros y notebooks. |
| `database/mysql/datos_demo.sql` | Préstamos, ítems y avisos de ejemplo. |
| `database/mysql/migraciones/` | Migraciones que se aplican automáticamente al arrancar. |
| `database/mysql/netbooksla35_demo.sql` | Volcado completo con esquema + datos, listo para phpMyAdmin. |
| `database/persistencia_mysql.py` | Lee y guarda el JSON de la app contra MySQL, con transacciones y verificación. |
| `database/exportar_mysql.py` | Genera el volcado `.sql` desde el esquema y las semillas. |

### Características del esquema

- **utf8mb4** en todas las tablas, para acentos, eñes y emojis.
- Fechas ISO 8601 guardadas como `VARCHAR(32)`, por compatibilidad con los
  respaldos JSON.
- Claves primarias, claves foráneas e índices en todas las relaciones.
- Restricciones `CHECK` para estados, correos y campos obligatorios.
- La regla de **un único préstamo activo por notebook** se implementa con la
  columna generada `prestamo_items.notebook_activa` y un índice único.
- Los disparadores usan bloques `DELIMITER` (compatibles con phpMyAdmin) y solo
  actualizan `notebooks`. El estado global del préstamo lo recalcula la
  aplicación o el importador, evitando el error 1442 de MySQL.
- Los guardados usan `COMMIT`/`ROLLBACK`.

### Historial de daños

`netbook_damages` y `netbook_damage_photos` se crean con la migración 003.
Cada daño es una fila nueva: no se sobrescribe ni se borra al marcar el estado
como reparado. Los índices `ix_danos_notebook` e `ix_danos_fecha` cubren el
historial por equipo y el orden `reported_at DESC`. La migración 004 agrega
`configuracion.politica_bloquear_danios_pendientes` (activa por defecto) para
decidir si un docente con daños sin reparar puede retirar equipos nuevos.

Las fotos de daños no viven en MySQL: se guardan como archivos en
`storage/danios/` y solo se sirven por `GET /api/danos/foto/<archivo>`.

### Curso del préstamo

Cada préstamo tiene **un único curso**: `prestamos.curso_destino`, que se expone
como `curso` en la API y en la aplicación. Los cursos generales del perfil del
docente viven en `docente_cursos` y son independientes: no se modifican al
registrar un préstamo. La migración 002 eliminó la antigua columna
`curso_docente` y recreó las vistas.

### Orden de las fechas

- `vw_prestamos` y `vw_avisos` ordenan de más reciente a más antiguo
  (`ORDER BY ... DESC`), igual que la lectura de `persistencia.py`.
- Los listados de pendientes y devoluciones ordenan del retiro más antiguo al
  más reciente, para atender primero los equipos con más demora.
- Los catálogos usan su orden natural (carros por id, notebooks por carro y
  número, docentes por apellido y nombre).

---

## 4. Consultas de ejemplo en phpMyAdmin

```sql
-- Inventario por carro
SELECT * FROM vw_inventario ORDER BY carro_id;

-- Préstamos con equipos pendientes
SELECT id, docente_nombre, curso, carro, total_equipos, equipos_pendientes,
       dias_desde_prestamo
  FROM vw_prestamos
 WHERE estado = 'activo'
 ORDER BY fecha_prestamo ASC;

-- Notebooks prestadas y quién las tiene
SELECT id, carro, numero, docente_nombre, curso
  FROM vw_notebooks
 WHERE estado = 'prestada'
 ORDER BY carro_id, numero;

-- Docentes con equipos pendientes
SELECT nombre_completo, email, cursos, equipos_pendientes
  FROM vw_docentes
 WHERE equipos_pendientes > 0
 ORDER BY equipos_pendientes DESC;
```

---

## 5. Respaldos

### Desde phpMyAdmin

1. Elegir la base `netbooksla35`.
2. Pestaña **Exportar**.
3. Método **Rápido**, formato **SQL**.
4. Descargar el archivo.

### Desde la consola de XAMPP

```powershell
cd C:\xampp\mysql\bin
mysqldump -u root -p netbooksla35 > netbooksla35_respaldo.sql
```

Para restaurar:

```powershell
mysql -u root -p netbooksla35 < netbooksla35_respaldo.sql
```

También se puede usar **Configuración → Descargar respaldo** dentro de la app:
genera un JSON completo que se vuelve a importar con **Importar respaldo**.

---

## 6. Problemas frecuentes

| Mensaje o síntoma | Solución |
| --- | --- |
| `No module named 'pymysql'` | Ejecutar `pip install pymysql`. |
| `Can't connect to MySQL server on '127.0.0.1'` | Iniciar MySQL desde el Panel de Control de XAMPP. |
| `Access denied for user 'root'@'localhost'` | Revisar `MYSQL_USER` y `MYSQL_PASSWORD` en `.env`. |
| `Unknown database 'netbooksla35'` | La app la crea sola al arrancar; verificá que el usuario tenga permiso de `CREATE`. |
| Error al importar en phpMyAdmin | Usar `database/mysql/netbooksla35_demo.sql` completo, no fragmentos, y elegir utf8mb4. |
| La app dice que no conecta | Confirmar que MySQL sigue activo y que el servidor se inició con `python server.py`. |

> **Seguridad:** la configuración `root` sin contraseña es cómoda para XAMPP
> local, pero no debe usarse en una red compartida. Para un despliegue real,
> creá un usuario específico con contraseña y permisos solo sobre
> `netbooksla35`.

---

## 7. Validación

El esquema, las semillas, las migraciones y el volcado se probaron contra el
**MySQL/MariaDB de XAMPP** en esta computadora:

- creación de la base desde cero con `python database/crear_base.py --recrear`;
- creación automática al arrancar `python server.py`;
- lectura y escritura completa contra `/api/db`, con `COMMIT` y `ROLLBACK`;
- migración 002 sobre una base con la columna antigua `curso_docente`;
- migración 006 sobre una base en versión 5 (estado `anulado`, campos de corrección) y creación limpia desde cero;
- alta, estado, responsable, corrección y anulación de daños por endpoint, con pruebas de que un guardado con copia vieja no borra daños;
- respaldo ZIP con fotos: descarga, importación y rechazo de rutas peligrosas;
- migraciones 003, 004 y 005 sobre una base existente y creación limpia desde
  cero hasta la versión 5;
- asignación de responsable docente o administrador, con preasignación del
  docente del préstamo activo y revinculación tras reimportar;
- registro, reparación y conservación de daños con fotos, y bloqueo por daños
  pendientes en el perfil docente;
- generación del volcado y validación del parser de `DELIMITER`, vistas y
  disparadores.
