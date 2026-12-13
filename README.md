# Control de Préstamos de Netbooks

Sistema web para el **Taller de Espacios Digitales** de la **Escuela Técnica N.º 35 Ing. Eduardo Latzina**.

Permite registrar préstamos y devoluciones de netbooks por carro, controlar qué docente tiene cada equipo, generar avisos de devolución por correo, consultar el historial completo de operaciones y exportar reportes en PDF o CSV. Los carros se pueden crear, renombrar, eliminar y reorganizar; las devoluciones admiten observaciones y fotos del daño; cada notebook mantiene un **historial permanente de daños** con fotos y estado de reparación; y cada préstamo puede imprimirse como comprobante con firma en pantalla.

Está construido con **HTML5, CSS3, JavaScript tradicional (sin frameworks)** y un servidor en **Python** que guarda toda la información en **MySQL/MariaDB** (XAMPP). La aplicación y la base corren en la misma computadora; no requiere internet ni servicios externos.

---

## Puesta en marcha

1. Instalar **Python 3.9 o superior** y el conector de MySQL:

   ```powershell
   pip install pymysql
   ```

2. Iniciar **MySQL** desde el Panel de Control de XAMPP.
3. Crear el archivo `.env` a partir de `.env.example` y ajustar los datos de conexión:

   ```ini
   MYSQL_HOST=127.0.0.1
   MYSQL_PORT=3306
   MYSQL_USER=root
   MYSQL_PASSWORD=
   MYSQL_DATABASE=netbooksla35
   ```

   Las variables de entorno del sistema tienen prioridad sobre `.env`.
4. Abrir una terminal en la carpeta del proyecto y ejecutar:

   ```powershell
   python server.py
   ```

5. Abrir en el navegador `http://127.0.0.1:8052/` e ingresar con el usuario administrador:

   | Campo | Valor |
   |---|---|
   | Usuario | `admin` |
   | Contraseña | `latzina2026` |

La primera vez, el servidor crea la base `netbooksla35` con `utf8mb4`, aplica el esquema MySQL y carga la configuración, los 31 carros y las 934 notebooks. Los docentes y préstamos de ejemplo de los archivos semilla solo se cargan al recrear la base (ver **Datos iniciales**). Si la base ya existe, solo aplica las migraciones pendientes.

Opciones del servidor:

```powershell
python server.py --port 8080      # otro puerto
python server.py --host 0.0.0.0   # accesible desde la red local
python server.py --sin-demo       # base nueva sin préstamos de ejemplo
python server.py --abrir          # abre el navegador al iniciar
```

> **Importante:** abrir `index.html` con doble clic ya **no** funciona, porque la aplicación necesita la API que sirve `server.py` para leer y guardar en la base de datos.

### Archivos del proyecto

| Archivo | Contenido |
|---|---|
| `index.html` | Estructura de la pantalla de acceso, la aplicación, los modales y el sprite de íconos SVG. |
| `styles.css` | Sistema visual completo: paleta institucional, layout, tarjetas, tablas, formularios, modales y diseño adaptable. |
| `data.js` | Datos base del inventario (14 carros y 424 notebooks), sin docentes ni préstamos de ejemplo. |
| `app.js` | Toda la lógica: lectura/escritura contra la API, sesión, navegación, préstamos, devoluciones, avisos, reportes, comprobantes, carros, historial, configuración y respaldos. |
| `server.py` | Servidor local: sirve los archivos de la app y expone la API `/api/db` contra MySQL/MariaDB. |
| `.env` / `.env.example` | Configuración local de la conexión MySQL. `.env` no se sirve por HTTP. |
| `database/` | Módulos de persistencia, importación, exportación y creación de la base. |
| `database/mysql/` | Esquema MySQL, semillas, migraciones, volcado para phpMyAdmin y guía de MySQL. |

No se utilizan fuentes, imágenes ni librerías externas: la aplicación funciona sin conexión a internet.

### Base de datos

MySQL/MariaDB es el **único motor**. El frontend mantiene los datos en memoria para trabajar con agilidad y, ante cada cambio, envía el objeto completo a `server.py`, que reemplaza la base dentro de una **transacción InnoDB**: vacía las tablas en orden seguro, importa todo, verifica claves foráneas y recién entonces hace `COMMIT`. Si algo falla, hace `ROLLBACK` y la base anterior queda intacta.

- `database/config_mysql.py`: lee `.env` y las variables de entorno.
- `database/persistencia.py`: traduce entre las tablas MySQL y el JSON que usa la aplicación.
- `database/persistencia_mysql.py`: conexión, transacciones, migraciones, semillas y verificación.
- `database/importar_respaldo.py`: importador reutilizable de respaldos JSON.
- `database/exportar_mysql.py`: genera el volcado completo para phpMyAdmin desde las semillas.
- `database/crear_base.py`: crea o recrea la base desde la consola.
- `database/mysql/esquema_mysql.sql`: esquema MySQL/MariaDB con tablas, índices, vistas y disparadores.
- `database/mysql/datos_iniciales.sql`: configuración, admin, docentes, cursos, carros y notebooks.
- `database/mysql/datos_demo.sql`: préstamos, ítems y avisos de ejemplo.
- `database/mysql/migraciones/`: migraciones aplicadas automáticamente al arrancar.
- `database/mysql/netbooksla35_demo.sql`: volcado completo para importar en phpMyAdmin.

```powershell
# Recrear la base con datos iniciales + demo
python database/crear_base.py --recrear

# Recrear sin préstamos de ejemplo
python database/crear_base.py --recrear --sin-demo

# Regenerar el volcado para phpMyAdmin
python database/exportar_mysql.py
```

La base incluye snapshots históricos, claves foráneas protegidas, un índice único que impide prestar dos veces la misma notebook y disparadores que mantienen sincronizado el estado de las notebooks. El detalle completo está en `database/README.md` y `database/mysql/README.md`.

El **historial de daños** vive en `netbook_damages` (un registro por episodio, con `netbook_id`, `loan_id` opcional, `docente_id` opcional para el responsable docente, `reported_by`, categoría, descripción, estado y fechas) y `netbook_damage_photos` (varias fotos por daño, con `ON DELETE CASCADE`). Los índices `ix_danos_notebook`, `ix_danos_fecha` y `ix_danos_docente` aceleran el historial por equipo, el orden por fecha y el perfil docente. La migración `003_historial_danos.sql` crea ambas tablas, la `004_politica_danos.sql` agrega la regla de bloqueo por daños pendientes y la `005_responsable_danos.sql` agrega el responsable docente.

### Orden de las fechas

- **Historial, avisos y reportes históricos:** del registro más reciente al más antiguo. La consulta a MySQL ya devuelve los préstamos y avisos con `ORDER BY ... DESC`.
- **Pendientes y devoluciones:** del retiro más antiguo al más reciente, para atender primero los equipos con más demora.
- Las tablas permiten **alternar el orden** haciendo clic en los encabezados ordenables. El criterio se aplica a la tabla, a la paginación y a las exportaciones de esa vista.
- Los selectores, paneles y reportes usan los mismos criterios. Los detalles están comentados en `persistencia.py`, `esquema_mysql.sql` y `app.js`.

---

## Funcionalidades

### Acceso
- **Administrador único y compartido**: gestiona docentes, inventario, préstamos, devoluciones, historial, avisos y configuración.
- **No hay acceso de docentes**: los perfiles docentes los crea y administra el administrador; los docentes no necesitan iniciar sesión para usar el sistema.
- Los perfiles inactivos no aparecen al registrar nuevos préstamos.
- **Cierre de sesión por inactividad** configurable entre 10 y 15 minutos.
- **Bloqueo temporal del acceso** tras varios intentos fallidos de contraseña (3 a 10 intentos, bloqueo de 1 a 60 minutos, configurable).
- **Autenticación en el servidor.** El login valida las credenciales contra la base y entrega una cookie de sesión `HttpOnly` (válida 8 horas). Todos los datos de `/api/` exigen esa sesión; sin ella el servidor responde 401. Solo son públicos el estado del servidor y el propio inicio y cierre de sesión.
- **La base no entrega el hash de la contraseña.** `GET /api/db` y el ZIP de respaldo lo omiten, y ningún guardado normal puede cambiarlo. La contraseña se cambia en **Configuración → Cambiar contraseña**, que verifica la actual en el servidor.
- **Límites conocidos:** el hash sigue siendo FNV-1a (no es un mecanismo criptográfico de nivel institucional) y las sesiones viven en memoria, así que reiniciar el servidor obliga a volver a iniciar sesión. Para exponer la aplicación en una red conviene usar HTTPS y un hash de contraseña con sal (por ejemplo, PBKDF2 o scrypt).
- El nombre del administrador en los **daños** lo toma el servidor de la sesión. La auditoría general todavía la arma el navegador.
- Si la sesión vence mientras se trabaja, la app vuelve a la pantalla de acceso; los cambios que no alcanzaron a guardarse en ese momento se pierden al volver a entrar, por eso conviene guardar con frecuencia.

### Inicio (panel de control)
- Tarjetas con **total de notebooks, disponibles, prestadas, pendientes de devolución y préstamos del día**.
- Préstamos pendientes con acceso al detalle y al aviso por correo.
- Actividad reciente, estado del inventario y carros con más equipos prestados.
- Accesos rápidos a las tareas habituales.
- Todos los números se actualizan después de cada operación.

### Registrar préstamo
- Fecha y hora automáticas en horario de Argentina (UTC−3).
- Selección de docente activo, **curso al que se dirige el préstamo**, carro y una o varias notebooks disponibles.
- El curso se puede **elegir de la lista o escribir directamente**, porque el retiro puede ser para un curso distinto de los que figuran en el perfil del docente.
- Los cursos generales del perfil del docente se conservan por separado y **no se modifican** al registrar un préstamo.
- Buscador dentro del carro, selección múltiple, “seleccionar todas” y resumen de equipos elegidos.
- Pantalla de **revisión previa** antes de confirmar.
- Validación de equipos ya prestados para evitar préstamos duplicados.
- **Reglas de política** antes de confirmar: bloqueo a docentes con equipos vencidos sin devolver y límite máximo de notebooks por docente (configurable, `0` = sin límite).
- Notificación de éxito con el resumen de la operación.
- Cada notebook queda asociada a un único préstamo activo hasta su devolución.

### Devoluciones
- Listado de equipos pendientes agrupado por **préstamo + carro**: un carro completo se devuelve con una sola confirmación.
- Filtros por docente, carro y búsqueda libre.
- Confirmación antes de registrar una devolución.
- **Devolución individual** dentro de un préstamo con varias notebooks, con observaciones y fotos del daño.
- **Devolución de carro completo** desde Devoluciones, desde el detalle del carro y desde el detalle del préstamo.
- **Devolución parcial**: se pueden desplegar los equipos de un grupo y devolver solo algunos.
- **Observaciones del estado del equipo** y **fotos del daño** (hasta 4 por devolución) guardadas como miniaturas JPEG comprimidas dentro de la base de datos.
- Al devolver, el equipo vuelve a estado **disponible** y se actualiza el historial.
- En la **devolución individual** hay una casilla **Registrar como daño en el historial**. Si la marcás, la observación se usa como descripción (10 a 1000 caracteres), el daño queda **pendiente** en la notebook, vinculado al préstamo y a cargo del docente que la devolvió, y las fotos se guardan en `storage/danios`. Si no se puede subir una foto, la devolución no se registra.

### Daños y alertas
- Cada notebook tiene una sección **Historial de daños** dentro de su detalle, con los registros del más reciente al más antiguo.
- Un daño es un **registro independiente**: nunca sobrescribe ni borra los anteriores. Una notebook puede acumular todos los episodios que necesite.
- Cada registro guarda **fecha y hora, descripción obligatoria (10 a 1000 caracteres), categoría opcional, responsable, administrador que lo cargó, estado y préstamo asociado** (si el daño ocurrió durante un préstamo).
- **Responsable del daño**: al registrarlo se elige a un **docente específico** o **Administrador / taller (general)**. Si la notebook está prestada, el selector preasigna al docente del préstamo activo. El responsable se ve en la tarjeta del daño, en el historial de la notebook y en el perfil del docente.
- Un daño a cargo de un docente aparece en **su perfil** y, si la política de bloqueo está activa, impide que ese docente retire equipos. Un daño a cargo del administrador no bloquea a ningún docente.
- Botón **Cambiar responsable** en cada daño para corregir una asignación equivocada sin borrar el registro; el cambio queda en la auditoría.
- Botón **Corregir** para cambiar la descripción o la categoría. Es obligatorio indicar el **motivo** (mínimo 5 caracteres); el valor anterior y el motivo quedan en la auditoría y el registro muestra «Corregido el…».
- Botón **Anular** para un daño cargado por error. El registro queda visible, tachado, con su motivo, y deja de contar como pendiente. Un daño anulado no cambia de estado ni se edita.
- **Vista Daños** (menú Administración): todos los daños de todas las notebooks, con contadores y filtros por estado, responsable, texto y fechas. Inicio muestra el total de daños sin reparar, y la tabla de cada carro marca con «Daño pendiente» las notebooks afectadas.
- Cada cambio de un daño (alta, estado, responsable, corrección, anulación y fotos) se guarda por su propio camino en el servidor. Un guardado completo de la aplicación **no** reemplaza los daños, así que una pestaña abierta con datos viejos no puede borrar un daño cargado en otra.
- Categorías: pantalla, teclado, batería, carcasa, puerto u otro.
- Estados: **Pendiente**, **En reparación** y **Reparado**. Marcar un daño como reparado guarda la fecha de reparación y el registro **sigue visible**; también se puede reabrir si fue una equivocación.
- **Varias fotos por daño** (JPG, PNG o WEBP, hasta 5 MB cada una). Se guardan como archivos reales con nombre seguro en `storage/danios/` y se sirven solo por `GET /api/danos/foto/<archivo>`. La app muestra miniatura y vista ampliada.
- Los daños se incluyen en el respaldo JSON y en la restauración. Si se importa un respaldo viejo sin la clave `danios`, los daños existentes se conservan y se revinculan con las notebooks, préstamos y administradores actuales.
- **Respaldo completo (ZIP con fotos)** en Configuración: genera un ZIP con `respaldo.json` y las fotos de los daños. Ese mismo ZIP se puede importar desde **Importar respaldo**, y restaura también las fotos. El JSON común sigue disponible, pero no incluye los archivos de las fotos.
- Las fotos de daños que se subieron y nunca llegaron a guardarse (por ejemplo, al cerrar el formulario) se borran solas al arrancar el servidor y después cada 30 minutos, si tienen más de una hora y ningún daño las usa.
- Si la base de datos no responde, la aplicación muestra un mensaje simple (por ejemplo, revisar que MySQL esté iniciado en XAMPP). El detalle técnico queda en la consola del servidor.
- En el **perfil del docente** se listan los daños a cargo de ese docente, con la cantidad pendiente y la alerta correspondiente. La lista de docentes muestra un distintivo con los daños sin reparar.
- La política **Bloquear nuevos préstamos a docentes con daños pendientes** viene activada: si el docente responsable tiene un daño sin reparar, el sistema impide entregar equipos nuevos y explica el motivo. El administrador puede marcar los daños como reparados o desactivar el bloqueo desde Configuración para dejar solo la alerta; los registros nunca se borran.

### Préstamos pendientes
- Vista por préstamo con los equipos que aún no fueron devueltos.
- Indicador de antigüedad: “Hoy”, “1 día” o cantidad de días.
- Filtros por estado (todos, retirados hoy, con demora) y búsqueda por docente, curso o notebook.
- Registro de avisos preparados o fallidos por préstamo.

### Avisos por correo (manuales)
- El envío **nunca es automático**: siempre se abre una vista previa con destinatario, asunto y cuerpo editable.
- Se muestra el correo del docente y los equipos pendientes.
- Al pulsar **Abrir en mi correo**, el sistema arma un enlace `mailto:` y abre **Outlook** o la aplicación de correo predeterminada de la computadora con el destinatario, el asunto y el mensaje ya cargados.
- El envío final lo realiza el administrador desde su programa de correo. El aviso queda registrado como **Preparado**, porque el sistema no puede confirmar el envío real.
- Si el programa de correo no se abre, se puede usar **Copiar mensaje** y pegar el contenido manualmente.
- **Plantilla editable** desde Configuración: asunto y cuerpo con variables `{{docente}}`, `{{curso}}`, `{{notebooks}}`, `{{cantidad}}`, `{{carros}}`, `{{dias}}`, `{{fecha_prestamo}}`, `{{institucion}}` y `{{area}}`.
- No se necesitan cuentas, claves ni servicios externos: todo se resuelve con el cliente de correo instalado en el equipo.

### Avisos
- Página con el registro completo de avisos **preparados, enviados (histórico) y fallidos**.
- Filtros por docente, estado, rango de fechas y búsqueda libre (docente, asunto, correo, notebook o error).
- Paginación y exportación a **PDF** y **CSV**.

### Carros y notebooks
- Tarjetas de carros con disponibles, prestadas y porcentaje de uso.
- **14 carros iniciales editables**: se pueden crear, renombrar y eliminar carros.
- Para eliminar un carro primero debe estar vacío.
- **Mover notebooks** disponibles entre carros; el equipo se renumera en el destino y conserva su historial.
- Búsqueda de cualquier notebook en todo el inventario (por identificador, carro, docente o curso).
- Detalle por carro con estado y docente actual de cada equipo.
- Filtros por disponibles/prestadas y búsqueda dentro del carro.
- Alta de nuevas notebooks y baja de equipos disponibles con doble confirmación.
- Historial individual de cada notebook, con sus préstamos y su **historial permanente de daños**.
- Los equipos prestados no pueden eliminarse hasta registrar su devolución.

### Docentes
- Alta, edición, activación/desactivación y eliminación de perfiles.
- Nombre, apellido, correo, cursos asociados y **firma del docente**.
- La firma se dibuja una vez en el perfil con mouse o dedo y queda guardada para reutilizarla en los comprobantes de préstamo.
- Validación de correo y de correos duplicados.
- **No se puede eliminar un docente con préstamos activos**: el sistema muestra los equipos pendientes y pide devolverlos primero.
- Desactivar un docente con préstamos activos requiere una advertencia adicional.
- Historial por docente con préstamos, devoluciones y **daños a su cargo**, con alertas por daños pendientes.

### Historial
- Todas las operaciones, sin borrado automático.
- Filtros por docente, fecha desde/hasta, carro, estado y búsqueda libre.
- Orden por defecto del préstamo más reciente al más antiguo, con columnas ordenables.
- Paginación de 12 registros por página.
- Exportación a **PDF** (impresión del navegador) y **CSV** (UTF-8 con BOM, separador `;`, compatible con Excel en español).
- Eliminación manual de un préstamo solo si todos sus equipos fueron devueltos, con doble confirmación.
- **Edición de un préstamo activo** (docente, curso, carro y observaciones) con control de política y registro en la auditoría del préstamo.

### Comprobante imprimible
- Recibo del préstamo con docente, correo, curso, carro, equipos y fecha/hora.
- **Firma del docente en pantalla** (canvas) con mouse o dedo; se guarda en el préstamo y en el perfil del docente.
- Si el docente ya tiene una firma guardada, el comprobante la muestra precargada.
- Botón **Imprimir / PDF** usando los estilos de impresión del navegador (sin librerías externas). Permite elegir **Guardar como PDF**.

### Reportes
- **Reporte general** con estadísticas, estado por carro, docentes con equipos en uso y últimos préstamos.
- **Inventario completo**, **préstamos pendientes**, **historial**, **avisos** y **docentes**.
- Todos los reportes se generan en **PDF** o **CSV** según corresponda.

### Configuración
- Explicación del funcionamiento de los avisos: el correo se abre en **Outlook** o en la aplicación de correo predeterminada.
- Prueba de apertura del cliente de correo con un mensaje ya preparado.
- **Plantilla de aviso editable** (asunto y cuerpo con variables) y opción de restaurar la sugerida.
- **Reglas de préstamo**: bloquear docentes con equipos vencidos, bloquear docentes con daños pendientes y límite máximo de notebooks por docente. El bloqueo por daños se puede desactivar para dejar solo la alerta en el perfil.
- **Seguridad**: minutos de inactividad, intentos fallidos permitidos y duración del bloqueo temporal.
- Cambio de contraseña del administrador.
- Datos de la institución, motor real (MySQL/MariaDB) y tamaño de la base.
- **Respaldo JSON** completo y restauración con doble confirmación.

---

## Datos iniciales

La aplicación se entrega con solo el inventario:

- **14 carros**: 13, 14, 19, 20, 21, 22 y 24 a 29 tienen 30 equipos cada uno; los carros 30 y 31 tienen 32.
- **424 notebooks** en total.
- Identificadores con el formato `C1-NB01`, `C30-NB32`, etc.

No hay docentes, préstamos, daños ni avisos de ejemplo: se cargan desde la aplicación. El usuario y la contraseña del administrador se indican en **Puesta en marcha** y se cambian desde **Configuración**.

> Los archivos `database/mysql/datos_iniciales.sql` y `datos_demo.sql` todavía contienen docentes y préstamos de ejemplo para pruebas internas. Al recrear la base desde cero con `crear_base.py` se cargan, salvo que se use `--sin-demo`.

### Almacenamiento

| Ubicación | Contenido |
|---|---|
| MySQL `netbooksla35` | Toda la información: docentes, cursos, carros, notebooks, préstamos, ítems, fotos de devolución, daños, avisos, comprobantes, auditoría y configuración. |
| `storage/danios/` | Archivos de las fotos de daños, con nombre aleatorio y seguro. La carpeta no se sirve como estático: solo se accede por `GET /api/danos/foto/<archivo>`. |
| `sessionStorage` → `tet35_sesion_v1` | Sesión activa del administrador (se borra al cerrar la pestaña). |
| `sessionStorage` → `tet35_login_intentos_v1` | Intentos fallidos y fecha/hora del bloqueo temporal del acceso. |

Los datos de la aplicación **no** usan `localStorage`: viven en MySQL. La sesión y los intentos de login se guardan en `sessionStorage` porque son datos temporales del navegador. Para conservar o trasladar la información se usa **Descargar respaldo** / **Importar respaldo** o se exporta/importa la base con phpMyAdmin o `mysqldump`.

---

## Avisos por correo en Outlook o en la app de correo

El sistema no envía correos por sí solo ni utiliza servicios externos. Cuando el administrador prepara un aviso, la aplicación arma un enlace `mailto:` con el destinatario, el asunto y el cuerpo, y lo abre en el programa de correo predeterminado del equipo.

1. Ir a **Préstamos pendientes** y pulsar **Aviso** en el préstamo correspondiente.
2. Revisar o editar el **asunto** y el **mensaje**.
3. Pulsar **Abrir en mi correo**. Se abrirá **Outlook** (o Gmail, Thunderbird, etc.) con todo cargado.
4. Enviar el correo desde esa aplicación. El sistema lo registra como **Preparado**.

Si el programa de correo no se abre, revisar que Outlook esté configurado como aplicación predeterminada para `mailto:` en el sistema operativo, o usar **Copiar mensaje** para pegar el contenido manualmente.

### Variables de la plantilla

| Variable | Contenido |
|---|---|
| `{{docente}}` | Nombre completo del docente |
| `{{curso}}` | Curso al que se dirige el préstamo |
| `{{notebooks}}` | Identificadores de notebooks separados por coma |
| `{{cantidad}}` | Cantidad de equipos pendientes |
| `{{carros}}` | Carros involucrados |
| `{{dias}}` | Días transcurridos desde el préstamo |
| `{{fecha_prestamo}}` | Fecha y hora del préstamo |
| `{{institucion}}` | Nombre de la escuela |
| `{{area}}` | Área o taller |

> **Importante:** el aviso queda como **Preparado** porque el sistema no puede verificar si el correo se envió desde Outlook. El envío real siempre lo confirma el administrador en su aplicación de correo.

---

## Pruebas realizadas

Las pruebas de la API de daños están en `tests/test_api_danos.py`. **Reemplazan datos**, por eso solo corren contra un servidor con una base de prueba, nunca contra la base real:

```powershell
$env:MYSQL_DATABASE='netbooksla35_test'; python database/crear_base.py --recrear
python server.py --port 8001      # en otra terminal, desde una copia del proyecto
python tests/test_api_danos.py --confirmar-base-de-prueba --url http://127.0.0.1:8001 --carpeta-fotos "<copia>/storage/danios"
```

Sin `--confirmar-base-de-prueba` el script no hace nada.

Se verificó con el servidor `server.py` y MySQL/MariaDB de XAMPP:

- Creación automática de la base desde cero con el inventario de **14 carros y 424 notebooks** y **8 docentes**.
- Lectura y escritura contra `/api/db`, con persistencia en MySQL tras recargar la página.
- `localStorage` vacío y sesión/intentos guardados solo en `sessionStorage`.
- Lectura de `/api/estado` con el motor real y el tamaño de la base.
- Inicio de sesión de administrador con credenciales correctas e incorrectas.
- Rechazo de sesiones de docente almacenadas y restricción de todas las rutas al administrador.
- Creación de un préstamo con **un único curso de destino**, revisión previa y confirmación.
- Firma del docente guardada en el perfil y reutilizada en el comprobante.
- Devolución individual dentro de un préstamo múltiple.
- Actualización de estados de notebooks, tarjetas y contadores.
- Vista previa del aviso, validación de asunto vacío y apertura del correo preparado en el cliente de correo.
- Detalle del préstamo y listado de avisos.
- Bloqueo de eliminación de docente con préstamos activos.
- Alta, edición, desactivación y eliminación de docentes.
- Alta y baja de notebooks en un carro, con doble confirmación.
- Búsqueda de notebooks y filtros por carro.
- Filtros, paginación y orden alternable del historial y de los pendientes.
- Exportación CSV y respaldo JSON.
- Importación de respaldo con doble confirmación.
- Cambio de contraseña y validación de contraseña actual.
- Creación, renombrado, movimiento de notebooks y eliminación de carros (con bloqueo si el carro tiene equipos).
- Edición de un préstamo activo con registro en la auditoría.
- Generación de reportes PDF de inventario, pendientes, historial, avisos, docentes y reporte general.
- Filtros, paginación y exportación PDF/CSV de la página **Avisos**.
- Plantilla de aviso editable con reemplazo de variables y restauración de la sugerida.
- Reglas de política y configuración de seguridad guardadas correctamente.
- Bloqueo temporal del acceso tras 5 intentos fallidos y desbloqueo al expirar.
- Devolución con observaciones y foto comprimida en miniatura.
- Registro de un daño con foto y descripción, aparición inmediata en el historial de la notebook y persistencia tras recargar.
- Marcado de un daño como reparado: el registro sigue visible con su fecha de reparación.
- Carga de un segundo daño sobre la misma notebook sin borrar el primero y orden del más reciente al más antiguo.
- Rechazo de archivos que no son JPG/PNG/WEBP y de fotos que superan el máximo permitido.
- Registro de un daño con responsable docente y con responsable administrador; el daño aparece en la notebook y en el perfil del docente correspondiente.
- Preasignación del docente del préstamo activo al registrar un daño, y cambio posterior de responsable sin borrar el registro.
- Bloqueo y alerta del perfil docente por daños pendientes, con posibilidad de desactivar el bloqueo desde Configuración.
- Migración limpia desde cero hasta la versión 5, con tablas, índices y clave foránea `ON DELETE CASCADE` de las fotos.
- Comprobante con firma en canvas, guardado y vista de impresión.
- Persistencia de datos en MySQL y de la sesión en `sessionStorage` al recargar.
- Guardado transaccional con `COMMIT`/`ROLLBACK`.
- Generación del volcado MySQL desde las semillas y validación del parser de `DELIMITER`, vistas y disparadores.
- Arranque con un mensaje claro cuando falta PyMySQL o MySQL no está iniciado.
- Ausencia de errores en consola.
- Comportamiento del menú lateral en ancho reducido y ausencia de desbordes horizontales.
- Validación sintáctica de JavaScript, Python y la hoja de estilos.

---

## Notas y limitaciones

- El sistema corre **en una sola computadora**: el servidor Python sirve la app y administra la base MySQL/XAMPP. No hay sincronización automática entre dispositivos.
- MySQL/MariaDB requiere XAMPP iniciado y `pip install pymysql`.
- Las fotos de daño de las **devoluciones** se guardan comprimidas como miniaturas (JPEG) y se limitan a 4 por devolución. Las fotos del **historial de daños** se guardan como archivos JPG/PNG/WEBP de hasta 5 MB en `storage/danios/`; conviene respaldar esa carpeta junto con la base.
- Los PDF se generan con la impresión del navegador: elegí **Guardar como PDF** en el diálogo de impresión.
- El hash de contraseña es local y disuasorio, no reemplaza una autenticación institucional.
- Los avisos se abren en el programa de correo y se envían solo cuando el administrador lo confirma manualmente desde allí.
- El formato de fechas y horas es `DD/MM/AAAA` y `HH:MM hs`, en zona horaria `America/Argentina/Buenos_Aires`.
- Para conservar los datos entre equipos, usar **Descargar respaldo** e **Importar respaldo**, o exportar/importar la base MySQL.
- Si se abre la app mientras el servidor está detenido o falla la API, se muestra un aviso y los cambios no se guardan hasta restablecer la conexión.

---

**Versión:** 1.7.5  
**Institución:** Escuela Técnica N.º 35 Ing. Eduardo Latzina — Taller de Espacios Digitales
