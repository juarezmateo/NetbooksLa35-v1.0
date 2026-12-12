# Base de datos — NetbooksLa35

Base **MySQL/MariaDB** que refleja todos los datos de la aplicación:
configuración, administrador, docentes, cursos, carros, notebooks, préstamos,
ítems, fotos, avisos, comprobantes y auditoría.

La base es la **persistencia real de la aplicación**. El frontend mantiene los
datos en memoria, pero cada cambio se envía a `server.py` y se guarda en la base
MySQL `netbooksla35`. No se usa `localStorage` para los datos.

La base está pensada para consultar, respaldar y migrar la información, y para
crecer sin rehacer el esquema.

## Archivos

| Archivo | Para qué sirve |
| --- | --- |
| `config_mysql.py` | Lee `.env` y las variables de entorno de conexión. |
| `persistencia.py` | Traduce entre las tablas MySQL y el JSON de la app; valida la estructura. |
| `persistencia_mysql.py` | Conexión, transacciones, migraciones, semillas, verificación y estado de la base. |
| `importar_respaldo.py` | Importador reutilizable de respaldos JSON, con verificación de relaciones. |
| `exportar_mysql.py` | Genera el volcado completo para phpMyAdmin desde el esquema y las semillas. |
| `crear_base.py` | Crea o recrea la base desde la consola (`--recrear`, `--sin-demo`). |
| `README.md` | Este documento. |
| `mysql/esquema_mysql.sql` | Tablas, índices, claves foráneas, vistas, disparadores y migración inicial. |
| `mysql/datos_iniciales.sql` | Configuración, admin, 8 docentes, 12 cursos, 14 carros y 424 notebooks. |
| `mysql/datos_demo.sql` | 8 préstamos de ejemplo, sus ítems y un aviso demo. |
| `mysql/migraciones/002_eliminar_curso_docente.sql` | Migración que elimina la columna antigua y recrea las vistas. |
| `mysql/migraciones/003_historial_danos.sql` | Crea `netbook_damages` y `netbook_damage_photos`, con índices y claves foráneas. |
| `mysql/migraciones/004_politica_danos.sql` | Agrega la regla `politica_bloquear_danios_pendientes` a la configuración. |
| `mysql/migraciones/005_responsable_danos.sql` | Agrega a `netbook_damages` el docente responsable (`docente_id`, `docente_ref`, `docente_name`). |
| `mysql/migraciones/006_correccion_danos.sql` | Agrega `editado_en`, `anulado_en` y `anulado_motivo`, y el estado `anulado`. |
| `danos_api.py` | Operaciones sobre cada daño (alta, estado, responsable, corrección, anulación), fotos sin uso y respaldo ZIP. Cada cambio va en su propia transacción. |
| `mysql/netbooksla35_demo.sql` | Volcado completo con esquema + datos, listo para phpMyAdmin. |

## Configuración

La conexión se lee, en este orden, de:

1. Variables de entorno del proceso.
2. Archivo `.env` en la raíz del proyecto.

Variables reconocidas:

```ini
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=root
MYSQL_PASSWORD=
MYSQL_DATABASE=netbooksla35
```

`.env` no se sirve por HTTP ni se incluye en los respaldos de la aplicación.
Las credenciales nunca se escriben en el código. Ver `.env.example`.

## Crear o recrear la base

En condiciones normales no hace falta ejecutar nada: `python server.py` crea la
base si no existe y aplica las migraciones pendientes.

```powershell
# Crear la base si no existe (carga datos iniciales + demo)
python database/crear_base.py

# Eliminar la base actual y crearla de nuevo
python database/crear_base.py --recrear

# Recrear sin préstamos de ejemplo
python database/crear_base.py --recrear --sin-demo

# Generar el volcado para phpMyAdmin
python database/exportar_mysql.py
```

Al crear la base desde cero se aplican, en este orden:

1. `mysql/esquema_mysql.sql` (tablas, índices, vistas, disparadores y versión 1).
2. `mysql/datos_iniciales.sql`.
3. `mysql/datos_demo.sql`, salvo que se use `--sin-demo`.

Si la base ya existe, se ejecutan solo las migraciones pendientes de
`mysql/migraciones/`.

## Cómo se guardan los datos

1. `app.js` envía el objeto completo a `PUT /api/db`.
2. `server.py` llama a `persistencia.validar_db_json()`.
3. `persistencia_mysql.reemplazar_db_json()` abre una conexión y una
   **transacción InnoDB**.
4. Se vacían las tablas en orden seguro (primero los ítems, avisos, fotos y
   comprobantes; al final los catálogos).
5. `importar_respaldo.Importador` inserta todo el contenido.
6. Se completan fechas faltantes y se verifica la integridad:
   claves foráneas, relaciones y estados de las notebooks.
7. Solo si todo está bien se hace `COMMIT`. Ante cualquier error se hace
   `ROLLBACK` y la base anterior queda intacta.

La verificación posterior comprueba, entre otras cosas, que no haya préstamos
sin docente, ítems sin préstamo o notebook, notebooks `prestada` sin préstamo
activo, ni dos ítems activos para la misma notebook. También controla que cada
daño apunte a una notebook, préstamo o administrador existente (o quede con la
referencia histórica) y que cada foto pertenezca a un daño válido.

## Historial de daños

- `netbook_damages` guarda **un registro por episodio**. Nunca se actualiza
  encima del anterior: se agrega una fila nueva.
- `netbook_id` es la clave fuerte mientras la notebook exista; `notebook_ref`
  conserva el identificador histórico si el equipo se elimina. Lo mismo ocurre
  con `loan_id` / `prestamo_ref` y `reported_by` / `reported_by_user`.
- `netbook_damage_photos` permite varias fotos por daño y usa
  `ON DELETE CASCADE`.
- Las fotos no se guardan en MySQL: se escriben en `storage/danios/` con un
  nombre aleatorio (`<32 hex>.jpg|png|webp`) y se sirven solo por
  `GET /api/danos/foto/<archivo>`. El cuerpo máximo de cada foto es de 5 MB.
- Al reimportar un respaldo antiguo sin la clave `danios`, las tablas de daños
  se conservan y se revinculan con las notebooks, préstamos y administradores
  recreados.

## Criterios de orden

- **Historial, avisos y reportes históricos:** del registro más reciente al más
  antiguo. `persistencia.py` lee los préstamos con
  `ORDER BY fecha_prestamo DESC, id DESC` y los avisos con
  `ORDER BY fecha DESC, id DESC`. Las vistas `vw_prestamos` y `vw_avisos`
  repiten ese orden.
- **Pendientes y devoluciones:** del retiro más antiguo al más reciente, para
  atender primero los equipos con más demora.
- **Catálogos:** carros por `id`, notebooks por `carro_id, numero`, docentes por
  `apellido, nombre`.
- Las tablas de la aplicación permiten **alternar el orden** haciendo clic en
  los encabezados ordenables. El criterio elegido se aplica a la tabla, a la
  paginación, a los paneles y a las exportaciones de esa vista.

## Consultas de ejemplo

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

## Respaldos

### Desde la aplicación

**Configuración → Descargar respaldo** genera un JSON completo. Ese mismo
archivo se puede volver a importar con **Importar respaldo**. El respaldo JSON
es independiente del motor y conserva firmas, fotos de devolución, el historial
de daños y la auditoría.

> Las fotos del historial de daños son archivos en `storage/danios/`. El JSON
> guarda su nombre y su URL; para una copia completa hay que respaldar también
> esa carpeta.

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

## Problemas frecuentes

| Mensaje o síntoma | Solución |
| --- | --- |
| `No module named 'pymysql'` | Ejecutar `pip install pymysql`. |
| `Can't connect to MySQL server on '127.0.0.1'` | Iniciar MySQL desde el Panel de Control de XAMPP. |
| `Access denied for user 'root'@'localhost'` | Revisar `MYSQL_USER` y `MYSQL_PASSWORD` en `.env`. |
| `Unknown database 'netbooksla35'` | La app la crea sola al arrancar; verificá que el usuario tenga permiso de `CREATE`. |
| Error al importar en phpMyAdmin | Usar `mysql/netbooksla35_demo.sql` completo, no fragmentos, y elegir utf8mb4. |
| La app dice que no conecta | Confirmar que MySQL sigue activo y que el servidor se inició con `python server.py`. |

## Seguridad

La configuración `root` sin contraseña es cómoda para XAMPP local, pero no debe
usarse en una red compartida. Para un despliegue real, creá un usuario
específico con contraseña y permisos solo sobre `netbooksla35`.
