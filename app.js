/* =========================================================================
   app.js — Lógica principal
   Sistema de Control de Préstamos de Netbooks
   Escuela Técnica N.º 35 Ing. Eduardo Latzina
   -------------------------------------------------------------------------
   Organización del archivo:
     1. Utilidades generales y fechas (Argentina)
     2. Persistencia SQL (API local) y datos semilla
     3. Sesión y acceso (administrador / docente)
     4. Interfaz base: notificaciones, modales, confirmaciones, navegación
     5. Lógica de docentes, notebooks, préstamos y devoluciones
     6. Avisos por correo (cliente de correo / mailto)
     7. Vistas (dashboard, préstamos, devoluciones, carros, docentes, historial)
     8. Acciones, formularios y arranque de la aplicación
   ========================================================================= */
(function () {
  'use strict';

  /* =======================================================================
     1. UTILIDADES GENERALES Y FECHAS
     ======================================================================= */

  var ZONA_AR = 'America/Argentina/Buenos_Aires';
  var API_DB = 'api/db';
  var API_SESION = 'api/sesion';
  var KEY_SESION = 'tet35_sesion_v1';
  var KEY_LOGIN = 'tet35_login_intentos_v1';
  var CLAVE_ADMIN_INICIAL = 'latzina2026';
  var POR_PAGINA = 12;
  var VERSION = '1.0';
  var PLANTILLA_ASUNTO = 'Recordatorio de devolución de notebook – Escuela Técnica N.º 35';
  var PLANTILLA_CUERPO = 'Hola, {{docente}}:\n\n' +
    'Desde el Taller de Espacios Digitales de la Escuela Técnica N.º 35 le informamos que, según nuestros registros, todavía no figura la devolución de {{notebooks}}, retirada{{plural}} {{fecha_texto}}.\n\n' +
    'Le solicitamos verificar si el equipo ya fue devuelto o acercarse al taller para realizar la devolución correspondiente.\n\n' +
    'Si ya realizó la devolución, puede ignorar este mensaje.\n\n' +
    'Saludos,\nTaller de Espacios Digitales\n{{institucion}}.';

  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $$(sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); }

  function esc(valor) {
    return String(valor == null ? '' : valor).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function normalizar(valor) {
    return String(valor == null ? '' : valor)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function icon(nombre, clase) {
    return '<svg class="icon ' + (clase || '') + '" aria-hidden="true"><use href="#i-' + nombre + '"></use></svg>';
  }

  function uid(prefijo) {
    return prefijo + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  var FMT_FECHA = new Intl.DateTimeFormat('es-AR', { timeZone: ZONA_AR, day: '2-digit', month: '2-digit', year: 'numeric' });
  var FMT_HORA = new Intl.DateTimeFormat('es-AR', { timeZone: ZONA_AR, hour: '2-digit', minute: '2-digit', hour12: false });
  var FMT_LARGA = new Intl.DateTimeFormat('es-AR', { timeZone: ZONA_AR, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  var FMT_MES = new Intl.DateTimeFormat('es-AR', { timeZone: ZONA_AR, month: 'long', year: 'numeric' });

  function aFecha(valor) {
    if (!valor) return null;
    var d = valor instanceof Date ? valor : new Date(valor);
    return isNaN(d.getTime()) ? null : d;
  }

  function claveFechaAR(valor) {
    var d = aFecha(valor || new Date());
    if (!d) return '';
    var partes = new Intl.DateTimeFormat('en-CA', {
      timeZone: ZONA_AR, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(d);
    var o = {};
    partes.forEach(function (p) { o[p.type] = p.value; });
    return o.year + '-' + o.month + '-' + o.day;
  }

  function fmtFecha(valor) {
    var d = aFecha(valor);
    return d ? FMT_FECHA.format(d) : '—';
  }

  function fmtHora(valor) {
    var d = aFecha(valor);
    return d ? FMT_HORA.format(d) + ' hs' : '—';
  }

  function fmtFechaHora(valor) {
    var d = aFecha(valor);
    return d ? FMT_FECHA.format(d) + ' · ' + FMT_HORA.format(d) + ' hs' : '—';
  }

  function fmtFechaLarga(valor) {
    var d = aFecha(valor);
    if (!d) return '';
    var s = FMT_LARGA.format(d);
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function diasDesde(valor) {
    var clave = claveFechaAR(valor);
    if (!clave) return 0;
    var p = clave.split('-').map(Number);
    var hoy = claveFechaAR(new Date()).split('-').map(Number);
    var a = Date.UTC(p[0], p[1] - 1, p[2]);
    var b = Date.UTC(hoy[0], hoy[1] - 1, hoy[2]);
    return Math.round((b - a) / 86400000);
  }

  function saludoActual() {
    var h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: ZONA_AR, hour: '2-digit', hour12: false }).format(new Date()));
    if (h < 12) return 'Buen día';
    if (h < 20) return 'Buenas tardes';
    return 'Buenas noches';
  }

  function capitalizar(texto) {
    return texto ? texto.charAt(0).toUpperCase() + texto.slice(1) : '';
  }

  function plural(n, singular, plural_) {
    return n === 1 ? singular : (plural_ || singular + 's');
  }

  function iniciales(nombre) {
    var partes = String(nombre || '').trim().split(/\s+/).filter(Boolean);
    if (!partes.length) return '?';
    if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
    return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
  }

  function emailValido(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
  }

  function hashPassword(pass) {
    var texto = 'tet35::' + String(pass);
    var h = 0x811c9dc5;
    for (var i = 0; i < texto.length; i++) {
      h ^= texto.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return ('00000000' + (h >>> 0).toString(16)).slice(-8);
  }

  function descargar(nombre, contenido, tipo) {
    var blob = new Blob([contenido], { type: tipo || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  /* =======================================================================
     2. PERSISTENCIA Y DATOS
     ======================================================================= */

  var DB = null;
  var SESION = null;
  var DB_META = { motor: 'Base de datos', archivo: '', bytes: 0, version: 0, actualizado: 0 };
  var DB_DISPONIBLE = true;
  var SESION_VENCIDA = false;
  var LOGIN_INFO = { seguridad: { maxIntentos: 5, minutosBloqueo: 5, minutosInactividad: 15 }, estadisticas: null };
  var guardadoPendiente = false;
  var RESTAURAR_PROXIMO = false;
  var ULTIMO_CUERPO_GUARDADO = null;
  var guardadoEnCurso = false;
  var guardadoTimer = null;
  var errorGuardadoMostrado = false;

  var UI = {
    ruta: 'inicio',
    prestamo: {
      docenteId: '',
      curso: '',
      carro: '',
      observaciones: '',
      seleccion: new Set(),
      draft: null
    },
    devoluciones: { q: '', docente: '', carro: '', page: 1, orden: 'prestamo-asc' },
    pendientes: { q: '', estado: 'todos', orden: 'prestamo-asc' },
    carros: { abierto: null, filtro: 'todas', busqueda: '', page: 1 },
    historial: { docente: '', desde: '', hasta: '', carro: '', estado: '', q: '', page: 1, orden: 'prestamo-desc' },
    avisos: { q: '', estado: '', docente: '', desde: '', hasta: '', page: 1 }
  };

  function configPorDefecto() {
    return {
      admin: { usuario: 'admin', nombre: 'Administrador', passHash: hashPassword(CLAVE_ADMIN_INICIAL) },
      email: {
        emailPrueba: '',
        plantillaAsunto: PLANTILLA_ASUNTO,
        plantillaCuerpo: PLANTILLA_CUERPO
      },
      institucion: {
        nombre: 'Escuela Técnica N.º 35 Ing. Eduardo Latzina',
        area: 'Taller de Espacios Digitales'
      },
      politica: {
        bloquearVencidos: true,
        bloquearDaniosPendientes: true,
        limitePorDocente: 0
      },
      seguridad: {
        minutosInactividad: 15,
        maxIntentos: 5,
        minutosBloqueo: 5
      },
      creado: new Date().toISOString()
    };
  }

  function normalizarConfig(config) {
    var base = configPorDefecto();
    config = config || {};
    var salida = {
      admin: Object.assign({}, base.admin, config.admin || {}),
      email: Object.assign({}, base.email, config.email || {}),
      institucion: Object.assign({}, base.institucion, config.institucion || {}),
      politica: Object.assign({}, base.politica, config.politica || {}),
      seguridad: Object.assign({}, base.seguridad, config.seguridad || {}),
      creado: config.creado || base.creado
    };
    if (!salida.admin.usuario) salida.admin.usuario = 'admin';
    salida.admin.passHash = config.admin && typeof config.admin.passHash === 'string' ? config.admin.passHash : '';
    if (!String(salida.email.plantillaAsunto || '').trim()) salida.email.plantillaAsunto = PLANTILLA_ASUNTO;
    if (!String(salida.email.plantillaCuerpo || '').trim()) salida.email.plantillaCuerpo = PLANTILLA_CUERPO;
    salida.politica.limitePorDocente = Math.max(0, Number(salida.politica.limitePorDocente) || 0);
    salida.politica.bloquearDaniosPendientes = salida.politica.bloquearDaniosPendientes !== false;
    salida.seguridad.minutosInactividad = Math.min(15, Math.max(10, Number(salida.seguridad.minutosInactividad) || 15));
    salida.seguridad.maxIntentos = Math.min(10, Math.max(3, Number(salida.seguridad.maxIntentos) || 5));
    salida.seguridad.minutosBloqueo = Math.min(60, Math.max(1, Number(salida.seguridad.minutosBloqueo) || 5));
    return salida;
  }

  function normalizarCarros() {
    var lista = Array.isArray(DB.carros) ? DB.carros : [];
    var ids = {};
    DB.notebooks.forEach(function (nb) { ids[Number(nb.carro)] = true; });
    lista = lista.filter(function (c) { return c && Number(c.id) > 0; }).map(function (c) {
      return { id: Number(c.id), nombre: String(c.nombre || ('Carro ' + c.id)).trim() || ('Carro ' + c.id) };
    });
    lista.forEach(function (c) { ids[c.id] = true; });
    Object.keys(ids).forEach(function (id) {
      var n = Number(id);
      if (!n || lista.some(function (c) { return c.id === n; })) return;
      lista.push({ id: n, nombre: 'Carro ' + n });
    });
    lista.sort(function (a, b) { return a.id - b.id; });
    DB.carros = lista;
  }

  function clonarSemilla() {
    var semilla = window.SEED_DATA || { carros: [], docentes: [], notebooks: [], prestamos: [] };
    var datos = JSON.parse(JSON.stringify(semilla));
    datos.config = configPorDefecto();
    datos.auditoria = datos.auditoria || [];
    datos.danios = datos.danios || [];
    return datos;
  }

  function aplicarDB(datos) {
    DB = datos;
    DB.config = normalizarConfig(DB.config);
    DB.auditoria = Array.isArray(DB.auditoria) ? DB.auditoria : [];
    DB.danios = Array.isArray(DB.danios) ? DB.danios : [];
    normalizarCarros();
    reconciliarEstados();
  }

  function sembrarDB() {
    DB_DISPONIBLE = true;
    aplicarDB(clonarSemilla());
    guardarDB();
  }

  async function cargarDB() {
    try {
      var respuesta = await fetch(API_DB, {
        headers: { Accept: 'application/json' },
        cache: 'no-store'
      });
      if (respuesta.status === 401) {
        SESION_VENCIDA = true;
        return false;
      }
      var datos = await respuesta.json().catch(function () { return null; });
      if (!respuesta.ok || !datos || !datos.ok || !datos.db) {
        throw new Error((datos && datos.error) || ('HTTP ' + respuesta.status));
      }
      if (!Array.isArray(datos.db.docentes) || !Array.isArray(datos.db.notebooks) || !Array.isArray(datos.db.prestamos)) {
        throw new Error('La base de datos devolvió un formato inesperado.');
      }
      DB_DISPONIBLE = true;
      DB_META = Object.assign(DB_META, datos.meta || {});
      aplicarDB(datos.db);
      return true;
    } catch (e) {
      DB_DISPONIBLE = false;
      aplicarDB(clonarSemilla());
      setTimeout(function () {
        toast('No se pudo conectar con la base de datos. Abrí la aplicación con <strong>python server.py</strong> y recargá la página.', 'error', 'Base de datos no disponible');
      }, 300);
      return false;
    }
  }

  function guardarDB() {
    guardadoPendiente = true;
    if (guardadoTimer) clearTimeout(guardadoTimer);
    guardadoTimer = setTimeout(enviarDB, 150);
    return true;
  }

  function enviarDB() {
    guardadoTimer = null;
    if (!guardadoPendiente || guardadoEnCurso || !DB) return;
    if (!DB_DISPONIBLE) {
      if (!errorGuardadoMostrado) {
        errorGuardadoMostrado = true;
        toast('Los cambios no se guardaron porque la base de datos no está disponible.', 'error', 'Sin conexión con la base');
      }
      guardadoPendiente = false;
      return;
    }

    var restaurar = RESTAURAR_PROXIMO;
    var cuerpo = JSON.stringify(restaurar ? { db: DB, restaurar: true } : { db: DB });
    RESTAURAR_PROXIMO = false;
    guardadoPendiente = false;
    if (!restaurar && cuerpo === ULTIMO_CUERPO_GUARDADO) return;
    guardadoEnCurso = true;

    fetch(API_DB, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: cuerpo,
      cache: 'no-store'
    }).then(function (respuesta) {
      if (respuesta.status === 401) {
        var vencida = new Error('Tu sesión venció.');
        vencida.sesionVencida = true;
        sesionVencida();
        throw vencida;
      }
      return respuesta.json().catch(function () { return null; }).then(function (datos) {
        if (!respuesta.ok || !datos || !datos.ok) {
          throw new Error((datos && datos.error) || ('HTTP ' + respuesta.status));
        }
        DB_META = Object.assign(DB_META, datos.meta || {});
        return datos;
      });
    }).then(function () {
      ULTIMO_CUERPO_GUARDADO = cuerpo;
      guardadoEnCurso = false;
      errorGuardadoMostrado = false;
      if (guardadoPendiente) enviarDB();
    }).catch(function (e) {
      guardadoEnCurso = false;
      guardadoPendiente = true;
      if (e && e.sesionVencida) return;
      if (!errorGuardadoMostrado) {
        errorGuardadoMostrado = true;
        toast('No se pudieron guardar los cambios en la base de datos: ' + esc(e.message || 'error desconocido') + '. Se reintentará al modificar otro dato.', 'error', 'Error de guardado');
      }
    });
  }

  function volcarDB() {
    if (!guardadoPendiente || !DB) return;
    var cuerpo = JSON.stringify({ db: DB });
    guardadoPendiente = false;
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon(API_DB, new Blob([cuerpo], { type: 'application/json' }));
      } else {
        fetch(API_DB, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: cuerpo,
          keepalive: true
        });
      }
    } catch (e) {
      guardadoPendiente = true;
    }
  }

  function cargarSesion() {
    try {
      var crudo = sessionStorage.getItem(KEY_SESION);
      if (!crudo) return null;
      var s = JSON.parse(crudo);
      if (!s || s.rol !== 'admin') return null;
      return s;
    } catch (e) { /* sesión inválida */ }
    return null;
  }

  function guardarSesion(sesion) {
    SESION = sesion;
    try { sessionStorage.setItem(KEY_SESION, JSON.stringify(sesion)); } catch (e) { /* sin persistencia */ }
    actualizarChrome();
  }

  function borrarSesion() {
    SESION = null;
    try { sessionStorage.removeItem(KEY_SESION); } catch (e) { /* sin persistencia */ }
  }

  /* Pregunta al servidor si la cookie de sesión sigue vigente. */
  function consultarSesionServidor() {
    return fetch(API_SESION, { headers: { Accept: 'application/json' }, cache: 'no-store' })
      .then(function (respuesta) {
        return respuesta.json().catch(function () { return null; }).then(function (datos) {
          if (datos && datos.seguridad) LOGIN_INFO = { seguridad: datos.seguridad, estadisticas: datos.estadisticas || null };
          return respuesta.ok && datos && datos.ok ? datos : null;
        });
      })
      .catch(function () { return null; });
  }

  function sesionVencida() {
    if (!SESION) return;
    borrarSesion();
    cerrarTodosLosModales();
    document.body.classList.remove('sidebar-open');
    mostrarLogin();
    toast('Tu sesión venció. Volvé a iniciar sesión para seguir trabajando.', 'warning', 'Sesión finalizada');
  }

  function registrarAuditoria(accion, detalle, prestamoId) {
    DB.auditoria = Array.isArray(DB.auditoria) ? DB.auditoria : [];
    DB.auditoria.push({
      id: uid('aud'),
      fecha: new Date().toISOString(),
      usuario: usuarioActual() ? usuarioActual().nombre : 'Sistema',
      accion: accion,
      detalle: detalle || '',
      prestamoId: prestamoId || null
    });
    if (DB.auditoria.length > 1500) DB.auditoria = DB.auditoria.slice(-1500);
  }

  function auditoriaDePrestamo(prestamoId) {
    return (DB.auditoria || []).filter(function (a) { return a.prestamoId === prestamoId; })
      .sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); });
  }

  /* -------------------------- Consultas de datos ----------------------- */

  function listaCarros() {
    return (DB.carros || []).slice().sort(function (a, b) { return a.id - b.id; });
  }

  function getCarro(id) {
    return (DB.carros || []).find(function (c) { return Number(c.id) === Number(id); }) || null;
  }

  function nombreCarro(id) {
    var c = getCarro(id);
    return c ? c.nombre : ('Carro ' + id);
  }

  function idsCarros() {
    return listaCarros().map(function (c) { return c.id; });
  }


  function getDocente(id) {
    return DB.docentes.find(function (d) { return d.id === id; }) || null;
  }

  function getNotebook(id) {
    return DB.notebooks.find(function (n) { return n.id === id; }) || null;
  }

  function nombreDocente(docente) {
    return docente ? (docente.nombre + ' ' + docente.apellido).trim() : 'Docente eliminado';
  }

  function inventario() {
    var disponibles = 0;
    var prestadas = 0;
    DB.notebooks.forEach(function (nb) {
      if (nb.estado === 'prestada') prestadas++;
      else disponibles++;
    });
    return { total: DB.notebooks.length, disponibles: disponibles, prestadas: prestadas };
  }

  function itemsPendientes() {
    var salida = [];
    DB.prestamos.forEach(function (p) {
      p.items.forEach(function (it) {
        if (!it.devuelta) salida.push({ prestamo: p, item: it });
      });
    });
    return salida;
  }

  function pendientesDeCarro(carro) {
    var c = Number(carro);
    return itemsPendientes().filter(function (x) {
      return Number(x.item.carro || x.prestamo.carro) === c;
    });
  }

  function gruposPendientesPorCarro() {
    var mapa = {};
    itemsPendientes().forEach(function (x) {
      var carro = Number(x.item.carro || x.prestamo.carro) || 0;
      var clave = x.prestamo.id + '|' + carro;
      if (!mapa[clave]) mapa[clave] = { prestamo: x.prestamo, carro: carro, items: [] };
      mapa[clave].items.push(x.item);
    });
    return Object.keys(mapa).map(function (clave) {
      var grupo = mapa[clave];
      var totalCarro = grupo.carro ? notebooksDeCarro(grupo.carro).length : 0;
      grupo.totalCarro = totalCarro;
      grupo.carroCompleto = totalCarro > 0 && grupo.items.length === totalCarro;
      return grupo;
    });
  }

  function carrosDePrestamo(p) {
    var set = {};
    (p.items || []).forEach(function (it) {
      var c = Number(it.carro || p.carro);
      if (c) set[c] = true;
    });
    if (!Object.keys(set).length && p.carro) set[Number(p.carro)] = true;
    return Object.keys(set).map(Number).sort(function (a, b) { return a - b; });
  }

  function etiquetaCarros(p) {
    var carros = carrosDePrestamo(p);
    if (!carros.length) return '—';
    var nombres = carros.map(function (c) { return nombreCarro(c); });
    if (nombres.length === 1) return nombres[0];
    if (nombres.length === 2) return nombres[0] + ' y ' + nombres[1];
    return nombres.join(', ');
  }

  function marcaDemo(p) {
    return p && p.esPrueba ? ' · Demo' : '';
  }

  function prestamosConPendientes() {
    return DB.prestamos.filter(function (p) {
      return p.items.some(function (i) { return !i.devuelta; });
    });
  }

  function prestamosDeDocente(docenteId) {
    return DB.prestamos.filter(function (p) { return p.docenteId === docenteId; });
  }

  function pendientesDeDocente(docenteId) {
    return itemsPendientes().filter(function (x) { return x.prestamo.docenteId === docenteId; });
  }

  function notebooksDeCarro(carro) {
    return DB.notebooks.filter(function (n) { return n.carro === Number(carro); });
  }

  function disponiblesDeCarro(carro) {
    return notebooksDeCarro(carro).filter(function (n) { return n.estado === 'disponible'; });
  }

  function proximoNumeroPrestamo() {
    var anio = new Date().getFullYear();
    var max = 0;
    DB.prestamos.forEach(function (p) {
      var m = /^P-(\d{4})-(\d+)$/.exec(p.id || '');
      if (m) max = Math.max(max, Number(m[2]));
    });
    return 'P-' + anio + '-' + String(max + 1).padStart(4, '0');
  }

  function etiquetaDias(prestamo) {
    var dias = diasDesde(prestamo.fechaPrestamo);
    if (dias <= 0) return { texto: 'Hoy', clase: 'badge-warn' };
    if (dias === 1) return { texto: '1 día', clase: 'badge-danger' };
    return { texto: dias + ' días', clase: 'badge-danger' };
  }

  function pendientesVencidosDocente(docenteId) {
    return pendientesDeDocente(docenteId).filter(function (x) {
      return diasDesde(x.prestamo.fechaPrestamo) > 0;
    });
  }

  /* ------------------------- Historial de daños ------------------------ */

  var CATEGORIAS_DANO = {
    pantalla: 'Pantalla',
    teclado: 'Teclado',
    bateria: 'Batería',
    carcasa: 'Carcasa',
    puerto: 'Puerto',
    otro: 'Otro'
  };

  var ESTADOS_DANO = {
    pendiente: { etiqueta: 'Pendiente', clase: 'badge-danger' },
    en_reparacion: { etiqueta: 'En reparación', clase: 'badge-warn' },
    reparado: { etiqueta: 'Reparado', clase: 'badge-ok' },
    anulado: { etiqueta: 'Anulado', clase: 'badge-neutral' }
  };

  function esDanoPendiente(dano) {
    var estado = normalizar((dano && dano.estado) || 'pendiente').replace(/ /g, '_');
    return estado === 'pendiente' || estado === 'en_reparacion';
  }

  function tieneDanoPendiente(notebookId) {
    return (DB.danios || []).some(function (d) {
      return String(d.notebookId || d.netbookId || '') === String(notebookId) && esDanoPendiente(d);
    });
  }

  function etiquetaCategoriaDano(categoria) {
    var clave = normalizar(categoria || '');
    return CATEGORIAS_DANO[clave] || 'Sin categoría';
  }

  function infoEstadoDano(estado) {
    var clave = normalizar(estado || 'pendiente').replace(/ /g, '_');
    return ESTADOS_DANO[clave] || ESTADOS_DANO.pendiente;
  }

  function badgeEstadoDano(estado) {
    var info = infoEstadoDano(estado);
    return '<span class="badge ' + info.clase + '">' + esc(info.etiqueta) + '</span>';
  }

  function urlFotoDano(foto) {
    if (!foto) return '';
    if (typeof foto === 'string') {
      if (/^(?:data:|https?:|api\/)/.test(foto)) return foto;
      return 'api/danos/foto/' + encodeURIComponent(foto);
    }
    if (foto.url) return String(foto.url);
    if (foto.archivo) return 'api/danos/foto/' + encodeURIComponent(foto.archivo);
    if (foto.file_path) return 'api/danos/foto/' + encodeURIComponent(String(foto.file_path).split('/').pop());
    return '';
  }

  function fechaDano(dano) {
    var d = aFecha(dano && (dano.reportadoEn || dano.reported_at || dano.fecha));
    return d ? d.getTime() : 0;
  }

  function daniosDeNotebook(notebookId) {
    return (DB.danios || []).filter(function (d) {
      return String(d.notebookId || d.netbookId || '') === String(notebookId);
    }).sort(function (a, b) { return fechaDano(b) - fechaDano(a); });
  }

  function daniosDeDocente(docenteId) {
    return (DB.danios || []).filter(function (d) {
      return d.docenteId && String(d.docenteId) === String(docenteId);
    }).sort(function (a, b) { return fechaDano(b) - fechaDano(a); });
  }

  function responsableDano(dano) {
    if (dano.docenteId) {
      var docente = getDocente(dano.docenteId);
      return { docente: docente, nombre: docente ? nombreDocente(docente) : (dano.docenteNombre || 'Docente eliminado') };
    }
    return { docente: null, nombre: 'Administrador / taller' };
  }

  function daniosPendientesDeDocente(docenteId) {
    return daniosDeDocente(docenteId).filter(function (d) {
      return esDanoPendiente(d);
    });
  }

  function badgeDaniosPendientesDocente(docenteId) {
    var pend = daniosPendientesDeDocente(docenteId).length;
    if (!pend) return '';
    return '<div style="margin-top:5px"><span class="badge badge-danger">' + icon('alert') + pend + ' ' +
      esc(plural(pend, 'daño pendiente', 'daños pendientes')) + '</span></div>';
  }

  function actualizarBadgesDaniosDocentes() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-docente-dano]'), function (slot) {
      slot.innerHTML = badgeDaniosPendientesDocente(slot.getAttribute('data-docente-dano'));
    });
  }

  function evaluarPoliticaPrestamo(docenteId, cantidadNueva) {
    var pol = DB.config.politica || {};
    var vencidos = pendientesVencidosDocente(docenteId);
    if (pol.bloquearVencidos && vencidos.length) {
      var ids = vencidos.map(function (x) { return x.item.notebookId; });
      return {
        bloqueado: true,
        vencidos: vencidos.length,
        error: 'Política de préstamo: el docente tiene ' + vencidos.length + ' ' +
          plural(vencidos.length, 'equipo vencido', 'equipos vencidos') + ' sin devolver (' + ids.join(', ') +
          '). Registrá la devolución antes de entregar nuevos equipos.'
      };
    }
    var danios = daniosPendientesDeDocente(docenteId);
    if (pol.bloquearDaniosPendientes && danios.length) {
      var equipos = danios.map(function (d) { return d.notebookId || d.netbookId || 'equipo'; });
      return {
        bloqueado: true,
        danios: danios.length,
        error: 'Política de préstamo: el docente tiene ' + danios.length + ' ' +
          plural(danios.length, 'daño pendiente', 'daños pendientes') + ' sin reparar (' + equipos.join(', ') +
          '). El administrador debe marcarlos como reparados o desactivar el bloqueo por daños en Configuración.'
      };
    }
    var limite = Number(pol.limitePorDocente) || 0;
    if (limite > 0) {
      var enUso = pendientesDeDocente(docenteId).length;
      var total = enUso + Number(cantidadNueva || 0);
      if (total > limite) {
        return {
          bloqueado: true,
          limite: limite,
          enUso: enUso,
          error: 'Política de préstamo: el límite configurado es de ' + limite + ' ' +
            plural(limite, 'notebook', 'notebooks') + ' por docente. ' +
            (enUso ? 'Actualmente tiene ' + enUso + ' en uso. ' : '') +
            'La operación superaría ese límite.'
        };
      }
    }
    return { bloqueado: false };
  }

  /* =======================================================================
     3. SESIÓN Y ACCESO
     ======================================================================= */

  var ADMIN_NAV = [
    { grupo: 'Principal', items: [
      { id: 'inicio', etiqueta: 'Inicio', icono: 'home' },
      { id: 'prestamo', etiqueta: 'Registrar préstamo', icono: 'plus-circle' },
      { id: 'devoluciones', etiqueta: 'Devoluciones', icono: 'undo' },
      { id: 'pendientes', etiqueta: 'Préstamos pendientes', icono: 'clock', badge: true }
    ] },
    { grupo: 'Administración', items: [
      { id: 'carros', etiqueta: 'Carros y notebooks', icono: 'laptop' },
      { id: 'docentes', etiqueta: 'Docentes', icono: 'users' },
      { id: 'danos', etiqueta: 'Daños', icono: 'alert' },
      { id: 'historial', etiqueta: 'Historial', icono: 'history' },
      { id: 'avisos', etiqueta: 'Avisos', icono: 'mail' }
    ] },
    { grupo: 'Sistema', items: [
      { id: 'reportes', etiqueta: 'Reportes', icono: 'download' },
      { id: 'configuracion', etiqueta: 'Configuración', icono: 'settings' }
    ] }
  ];

  var DOCENTE_NAV = [
    { grupo: 'Mi espacio', items: [
      { id: 'inicio', etiqueta: 'Inicio', icono: 'home' },
      { id: 'mis-prestamos', etiqueta: 'Mis préstamos', icono: 'book', badge: true }
    ] }
  ];

  var TITULOS = {
    inicio: 'Inicio',
    prestamo: 'Registrar préstamo',
    devoluciones: 'Devoluciones',
    pendientes: 'Préstamos pendientes',
    carros: 'Carros y notebooks',
    docentes: 'Docentes',
    danos: 'Daños',
    historial: 'Historial',
    avisos: 'Avisos',
    reportes: 'Reportes',
    configuracion: 'Configuración',
    'mis-prestamos': 'Mis préstamos'
  };

  var EYEBROWS = {
    inicio: 'Panel de control',
    prestamo: 'Nueva operación',
    devoluciones: 'Registro de devoluciones',
    pendientes: 'Equipos sin devolver',
    carros: 'Inventario del taller',
    docentes: 'Perfiles habilitados',
    danos: 'Historial de daños',
    historial: 'Trazabilidad completa',
    avisos: 'Correos preparados',
    reportes: 'Exportación de datos',
    configuracion: 'Sistema',
    'mis-prestamos': 'Mi actividad'
  };

  function rutaDesdeHash() {
    var h = (location.hash || '').replace(/^#\/?/, '').trim();
    return h || 'inicio';
  }

  function permitida(ruta) {
    if (!SESION || SESION.rol !== 'admin') return false;
    return !!TITULOS[ruta] && ruta !== 'mis-prestamos';
  }

  function usuarioActual() {
    if (!SESION) return null;
    if (SESION.rol === 'admin') {
      return {
        nombre: DB.config.admin.nombre || 'Administrador',
        detalle: 'Administrador',
        rol: 'admin'
      };
    }
    var d = getDocente(SESION.docenteId);
    if (!d) return { nombre: 'Docente', detalle: 'Docente', rol: 'docente' };
    return {
      nombre: nombreDocente(d),
      detalle: 'Docente' + (d.cursos && d.cursos.length ? ' · ' + d.cursos[0] : ''),
      rol: 'docente'
    };
  }

  function renderNav() {
    if (!SESION) return;
    var nav = $('#sidebar-nav');
    var grupos = SESION.rol === 'admin' ? ADMIN_NAV : DOCENTE_NAV;
    var pendientes = SESION.rol === 'admin' ? itemsPendientes().length : pendientesDeDocente(SESION.docenteId).length;
    var ruta = UI.ruta;
    var html = '';
    grupos.forEach(function (grupo) {
      html += '<span class="nav-label">' + esc(grupo.grupo) + '</span>';
      grupo.items.forEach(function (item) {
        var activo = item.id === ruta;
        var badge = '';
        if (item.badge) {
          badge = '<span class="nav-badge">' + pendientes + '</span>';
        }
        html += '<a href="#/' + item.id + '" class="nav-item' + (activo ? ' active' : '') + '" data-nav="' + item.id + '">' +
          icon(item.icono) + '<span>' + esc(item.etiqueta) + '</span>' + badge + '</a>';
      });
    });
    nav.innerHTML = html;
  }

  function actualizarChrome() {
    if (!SESION) return;
    var u = usuarioActual();
    var hoy = capitalizar(FMT_LARGA.format(new Date()));
    var fechaEl = $('#topbar-date');
    if (fechaEl) fechaEl.textContent = hoy;

    var contenidoAvatar = '<div class="avatar">' + esc(iniciales(u.nombre)) + '</div>';
    var meta = '<div class="user-meta"><strong>' + esc(u.nombre) + '</strong><span>' + esc(u.detalle) + '</span></div>';
    var topUser = $('#topbar-user');
    if (topUser) topUser.innerHTML = contenidoAvatar + meta;

    var sideUser = $('#sidebar-user');
    if (sideUser) {
      sideUser.innerHTML = '<div class="avatar">' + esc(iniciales(u.nombre)) + '</div>' +
        '<div class="sidebar-user-info"><strong>' + esc(u.nombre) + '</strong><span>' + esc(u.rol === 'admin' ? 'Administrador' : 'Docente') + '</span></div>';
    }

    var pendientes = SESION.rol === 'admin' ? itemsPendientes().length : pendientesDeDocente(SESION.docenteId).length;
    var badge = $('#bell-badge');
    if (badge) {
      badge.textContent = pendientes;
      badge.classList.toggle('zero', pendientes === 0);
    }
    var bell = $('#bell-btn');
    if (bell) bell.classList.toggle('hidden', SESION.rol !== 'admin');
    var dateWrap = $('#topbar-date-wrap');
    if (dateWrap) dateWrap.classList.toggle('hidden', SESION.rol !== 'admin');
  }

  function entrarApp() {
    $('#login-screen').classList.add('hidden');
    $('#app').classList.remove('hidden');
    var destino = 'inicio';
    if (permitida(rutaDesdeHash())) destino = rutaDesdeHash();
    history.replaceState(null, '', '#/' + destino);
    renderNav();
    actualizarChrome();
    renderRoute();
    reiniciarControlInactividad();
  }

  function mostrarLogin() {
    detenerControlInactividad();
    $('#app').classList.add('hidden');
    $('#login-screen').classList.remove('hidden');
    var estad = LOGIN_INFO.estadisticas;
    var stat = $('#login-stat-equipos');
    if (stat) stat.textContent = DB ? DB.notebooks.length : (estad ? estad.notebooks : '—');
    var statCarros = $('#login-stat-carros');
    if (statCarros) statCarros.textContent = DB ? listaCarros().length : (estad ? estad.carros : '—');
    ocultarErrorLogin();
    $('#form-login-admin').reset();
    var usuario = $('#login-usuario');
    if (usuario) usuario.value = 'admin';
    var pass = $('#login-password');
    if (pass) pass.value = '';
    var bloqueo = minutosBloqueoRestantes();
    if (bloqueo > 0) {
      mostrarErrorLogin('Acceso bloqueado temporalmente. Esperá ' + bloqueo + ' ' + plural(bloqueo, 'minuto', 'minutos') + ' para volver a intentar.');
    }
  }

  function mostrarErrorLogin(mensaje) {
    var box = $('#login-error');
    if (!box) return;
    box.innerHTML = icon('alert') + '<span>' + esc(mensaje) + '</span>';
    box.hidden = false;
    box.style.animation = 'none';
    void box.offsetWidth;
    box.style.animation = '';
  }

  function ocultarErrorLogin() {
    var box = $('#login-error');
    if (box) { box.hidden = true; box.textContent = ''; }
  }

  /* ------------------- Intentos fallidos e inactividad ------------------ */

  function leerIntentosLogin() {
    try {
      var crudo = sessionStorage.getItem(KEY_LOGIN);
      var datos = crudo ? JSON.parse(crudo) : null;
      if (!datos || typeof datos !== 'object') return { fallidos: 0, bloqueadoHasta: 0 };
      return {
        fallidos: Number(datos.fallidos) || 0,
        bloqueadoHasta: Number(datos.bloqueadoHasta) || 0
      };
    } catch (e) {
      return { fallidos: 0, bloqueadoHasta: 0 };
    }
  }

  function guardarIntentosLogin(datos) {
    try { sessionStorage.setItem(KEY_LOGIN, JSON.stringify(datos)); } catch (e) { /* sin persistencia */ }
  }

  function minutosBloqueoRestantes() {
    var estado = leerIntentosLogin();
    if (!estado.bloqueadoHasta) return 0;
    var restante = estado.bloqueadoHasta - Date.now();
    if (restante <= 0) {
      guardarIntentosLogin({ fallidos: 0, bloqueadoHasta: 0 });
      return 0;
    }
    return Math.max(1, Math.ceil(restante / 60000));
  }

  function seguridadLogin() {
    return DB && DB.config && DB.config.seguridad ? DB.config.seguridad : LOGIN_INFO.seguridad;
  }

  function registrarIntentoFallido(seguridad) {
    var cfg = seguridad || seguridadLogin();
    var estado = leerIntentosLogin();
    if (estado.bloqueadoHasta && estado.bloqueadoHasta > Date.now()) return estado;
    if (estado.bloqueadoHasta && estado.bloqueadoHasta <= Date.now()) estado = { fallidos: 0, bloqueadoHasta: 0 };
    estado.fallidos += 1;
    if (estado.fallidos >= cfg.maxIntentos) {
      estado.bloqueadoHasta = Date.now() + cfg.minutosBloqueo * 60000;
      estado.fallidos = 0;
    }
    guardarIntentosLogin(estado);
    return estado;
  }

  function limpiarIntentosLogin() {
    guardarIntentosLogin({ fallidos: 0, bloqueadoHasta: 0 });
  }

  var timerInactividad = null;
  var ultimaActividad = 0;

  function detenerControlInactividad() {
    if (timerInactividad) { clearTimeout(timerInactividad); timerInactividad = null; }
  }

  function reiniciarControlInactividad() {
    detenerControlInactividad();
    if (!SESION) return;
    var minutos = (DB && DB.config && DB.config.seguridad && DB.config.seguridad.minutosInactividad) || 15;
    timerInactividad = setTimeout(function () {
      if (!SESION) return;
      cerrarSesion('inactividad');
    }, minutos * 60000);
  }

  function marcarActividad() {
    if (!SESION) return;
    var ahora = Date.now();
    if (ahora - ultimaActividad < 20000) return;
    ultimaActividad = ahora;
    reiniciarControlInactividad();
  }

  /* =======================================================================
     4. INTERFAZ BASE: TOASTS, MODALES, CONFIRMACIONES
     ======================================================================= */

  var ICONOS_TOAST = { success: 'check-circle', error: 'x-circle', warning: 'alert', info: 'info' };
  var TITULOS_TOAST = { success: 'Operación exitosa', error: 'No se pudo completar', warning: 'Atención', info: 'Información' };

  function toast(mensaje, tipo, titulo) {
    tipo = tipo || 'success';
    var root = $('#toast-root');
    if (!root) return;
    var el = document.createElement('div');
    el.className = 'toast ' + tipo;
    el.innerHTML = '<span class="toast-icon">' + icon(ICONOS_TOAST[tipo] || 'info') + '</span>' +
      '<div class="toast-body"><strong>' + esc(titulo || TITULOS_TOAST[tipo] || 'Aviso') + '</strong>' +
      '<p>' + esc(mensaje) + '</p></div>' +
      '<button type="button" class="toast-x" data-toast-close aria-label="Cerrar">×</button>';
    root.appendChild(el);
    requestAnimationFrame(function () { el.classList.add('show'); });
    setTimeout(function () {
      el.classList.remove('show');
      setTimeout(function () { el.remove(); }, 260);
    }, 4800);
  }

  function crearOverlay(html, opciones) {
    var ov = document.createElement('div');
    ov.className = 'modal-overlay';
    ov.innerHTML = html;
    var root = $('#modal-root');
    root.appendChild(ov);
    void ov.offsetWidth;
    ov.classList.add('open');
    if (opciones && opciones.onClose) ov._onClose = opciones.onClose;
    return ov;
  }

  function cerrarOverlay(ov) {
    if (!ov || ov.dataset.cerrado === '1') return;
    ov.dataset.cerrado = '1';
    ov.classList.remove('open');
    var cb = ov._onClose;
    if (typeof cb === 'function') {
      try { cb(); } catch (e) { /* sin acción */ }
    }
    setTimeout(function () { ov.remove(); }, 200);
  }

  function cerrarTodosLosModales() {
    $$('.modal-overlay').forEach(cerrarOverlay);
  }

  function openModal(opciones) {
    var tam = opciones.size || 'md';
    var header = '<div class="modal-head">' +
      (opciones.icono ? '<div class="modal-icon-badge ' + (opciones.tono || '') + '">' + icon(opciones.icono) + '</div>' : '') +
      '<div style="min-width:0"><h3>' + esc(opciones.title || '') + '</h3>' +
      (opciones.subtitle ? '<p>' + esc(opciones.subtitle) + '</p>' : '') + '</div>' +
      '<button type="button" class="icon-btn modal-close" data-close-modal aria-label="Cerrar">' + icon('x') + '</button>' +
      '</div>';
    var body = '<div class="modal-body">' + (opciones.body || '') + '</div>';
    var footer = opciones.footer ? '<div class="modal-foot">' + opciones.footer + '</div>' : '';
    var html = '<div class="modal modal-' + tam + '" role="dialog" aria-modal="true">' + header + body + footer + '</div>';
    var ov = crearOverlay(html, opciones);
    return ov;
  }

  function alertDialog(opciones) {
    return new Promise(function (resolve) {
      var tono = opciones.tono === 'danger' ? 'danger' : (opciones.tono || 'warn');
      var ov = openModal({
        title: opciones.title || 'Aviso',
        subtitle: opciones.subtitle || '',
        size: 'sm',
        icono: opciones.icono || 'alert',
        tono: tono,
        body: '<div class="confirm-message">' + (opciones.message || '') + '</div>' +
          (opciones.details ? '<div class="confirm-details">' + opciones.details + '</div>' : ''),
        footer: '<button type="button" class="btn btn-primary" data-close-modal>Entendido</button>'
      });
      var cerrado = false;
      ov._onClose = function () { if (!cerrado) { cerrado = true; resolve(); } };
    });
  }

  function confirmDialog(opciones) {
    return new Promise(function (resolve) {
      var paso = 1;
      var finalizado = false;
      var ov = document.createElement('div');
      ov.className = 'modal-overlay';
      document.getElementById('modal-root').appendChild(ov);

      function terminar(valor) {
        if (finalizado) return;
        finalizado = true;
        cerrarOverlay(ov);
        resolve(valor);
      }

      ov._onClose = function () {
        if (finalizado) return;
        finalizado = true;
        resolve(false);
      };

      function cfgPaso() {
        var cfg = Object.assign({}, opciones);
        if (paso === 2 && opciones.secondWarning) {
          cfg = Object.assign({}, opciones, opciones.secondWarning);
          cfg.danger = true;
        }
        return cfg;
      }

      function pintar() {
        var cfg = cfgPaso();
        var tono = cfg.danger ? 'danger' : (cfg.tono || 'warn');
        var frase = cfg.requirePhrase
          ? '<div class="confirm-phrase"><label>Para continuar, escribí <strong>' + esc(cfg.requirePhrase) + '</strong></label>' +
            '<input class="input js-frase" autocomplete="off" placeholder="' + esc(cfg.requirePhrase) + '">' +
            '<div class="modal-error js-frase-error" hidden>El texto no coincide.</div></div>'
          : '';
        ov.innerHTML = '<div class="modal modal-sm" role="alertdialog" aria-modal="true">' +
          '<div class="modal-head">' +
          '<div class="modal-icon-badge ' + tono + '">' + icon(cfg.icono || 'alert') + '</div>' +
          '<div style="min-width:0"><h3>' + esc(cfg.title || 'Confirmar acción') + '</h3>' +
          (cfg.subtitle ? '<p>' + esc(cfg.subtitle) + '</p>' : '') + '</div>' +
          '<button type="button" class="icon-btn modal-close" data-modal-action="cancel" aria-label="Cerrar">' + icon('x') + '</button>' +
          '</div>' +
          '<div class="modal-body">' +
          '<div class="confirm-message">' + (cfg.message || '') + '</div>' +
          (cfg.details ? '<div class="confirm-details">' + cfg.details + '</div>' : '') +
          frase +
          '<div class="modal-error js-error" hidden></div>' +
          '</div>' +
          '<div class="modal-foot">' +
          (paso === 2 ? '<span class="left text-muted" style="font-size:11.5px">Segunda confirmación</span>' : '') +
          '<button type="button" class="btn btn-ghost" data-modal-action="cancel">' + esc(cfg.cancelText || 'Cancelar') + '</button>' +
          '<button type="button" class="btn ' + (cfg.danger ? 'btn-danger' : 'btn-primary') + '" data-modal-action="confirm">' + esc(cfg.confirmText || 'Confirmar') + '</button>' +
          '</div></div>';
        ov._modalAction = manejarAccion;
      }

      function manejarAccion(boton) {
        var accion = boton.dataset.modalAction;
        if (accion === 'cancel') { terminar(false); return; }
        if (accion !== 'confirm') return;
        var cfg = cfgPaso();
        if (cfg.requirePhrase) {
          var input = $('.js-frase', ov);
          var err = $('.js-frase-error', ov);
          if (!input || input.value.trim().toUpperCase() !== String(cfg.requirePhrase).toUpperCase()) {
            if (err) err.hidden = false;
            if (input) { input.classList.add('invalid'); input.focus(); }
            return;
          }
        }
        if (paso === 1 && opciones.secondWarning) {
          paso = 2;
          pintar();
          return;
        }
        terminar(true);
      }

      pintar();
      void ov.offsetWidth;
      ov.classList.add('open');
      setTimeout(function () {
        var foco = $('[data-modal-action="confirm"]', ov);
        if (foco) foco.focus();
      }, 60);
    });
  }

  function paginaHTML(total, pagina, alcance) {
    var paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    var actual = Math.min(Math.max(1, pagina), paginas);
    if (total === 0) return '';
    var desde = (actual - 1) * POR_PAGINA + 1;
    var hasta = Math.min(total, actual * POR_PAGINA);
    var botones = '';
    botones += '<button type="button" class="page-btn" data-action="pagina" data-scope="' + alcance + '" data-page="' + (actual - 1) + '" ' + (actual === 1 ? 'disabled' : '') + ' aria-label="Anterior">' + icon('chevron-left') + '</button>';
    var inicio = Math.max(1, actual - 2);
    var fin = Math.min(paginas, inicio + 4);
    inicio = Math.max(1, fin - 4);
    if (inicio > 1) {
      botones += '<button type="button" class="page-btn" data-action="pagina" data-scope="' + alcance + '" data-page="1">1</button>';
      if (inicio > 2) botones += '<span class="page-ellipsis">…</span>';
    }
    for (var i = inicio; i <= fin; i++) {
      botones += '<button type="button" class="page-btn' + (i === actual ? ' active' : '') + '" data-action="pagina" data-scope="' + alcance + '" data-page="' + i + '">' + i + '</button>';
    }
    if (fin < paginas) {
      if (fin < paginas - 1) botones += '<span class="page-ellipsis">…</span>';
      botones += '<button type="button" class="page-btn" data-action="pagina" data-scope="' + alcance + '" data-page="' + paginas + '">' + paginas + '</button>';
    }
    botones += '<button type="button" class="page-btn" data-action="pagina" data-scope="' + alcance + '" data-page="' + (actual + 1) + '" ' + (actual === paginas ? 'disabled' : '') + ' aria-label="Siguiente">' + icon('chevron-right') + '</button>';
    return '<div class="pagination"><span class="pagination-info">Mostrando ' + desde + '–' + hasta + ' de ' + total + ' registros</span>' +
      '<div class="pagination-controls">' + botones + '</div></div>';
  }

  /* =======================================================================
     5. LÓGICA DE NEGOCIO
     ======================================================================= */

  function cursoDePrestamo(p) {
    if (!p) return 'Sin curso';
    var curso = String(p.curso || '').trim();
    return curso || 'Sin curso';
  }

  function crearPrestamo(datos) {
    var docente = getDocente(datos.docenteId);
    if (!docente) return { ok: false, error: 'El docente seleccionado no existe.' };
    if (!docente.activo) return { ok: false, error: 'El perfil del docente está inactivo.' };
    var ids = Array.from(new Set(datos.notebookIds || []));
    if (!ids.length) return { ok: false, error: 'Seleccioná al menos una notebook.' };
    var curso = String(datos.curso || '').trim();
    if (!curso) return { ok: false, error: 'Indicá el curso al que se dirige el préstamo.' };
    if (!datos.carro) return { ok: false, error: 'Seleccioná el carro.' };

    var politica = evaluarPoliticaPrestamo(docente.id, ids.length);
    if (politica.bloqueado) return { ok: false, error: politica.error };

    var conflictos = [];
    ids.forEach(function (id) {
      var nb = getNotebook(id);
      if (!nb) conflictos.push(id + ' (no existe)');
      else if (nb.estado !== 'disponible') conflictos.push(id + ' (ya está prestada)');
    });
    if (conflictos.length) {
      return { ok: false, error: 'Los siguientes equipos ya no están disponibles: ' + conflictos.join(', ') + '.' };
    }

    var prestamo = {
      id: proximoNumeroPrestamo(),
      docenteId: docente.id,
      docenteNombre: nombreDocente(docente),
      docenteEmail: docente.email,
      curso: curso,
      carro: Number(datos.carro),
      fechaPrestamo: datos.fecha || new Date().toISOString(),
      fechaDevolucion: null,
      estado: 'activo',
      observaciones: (datos.observaciones || '').trim(),
      esPrueba: false,
      avisos: [],
      items: ids.map(function (id) {
        var nb = getNotebook(id);
        return { notebookId: id, carro: nb.carro, devuelta: false, fechaDevolucion: null };
      })
    };

    DB.prestamos.push(prestamo);
    ids.forEach(function (id) {
      var nb = getNotebook(id);
      nb.estado = 'prestada';
      nb.prestamoActivo = prestamo.id;
    });
    registrarAuditoria('Préstamo registrado', 'Se entregaron ' + ids.length + ' notebook(s) a ' + nombreDocente(docente) + ' para ' + prestamo.curso + '.', prestamo.id);
    guardarDB();
    return { ok: true, prestamo: prestamo };
  }

  function devolverItemsDePrestamo(p, items, extras) {
    var ahora = new Date().toISOString();
    var devueltos = [];
    (items || []).forEach(function (it) {
      if (!it || it.devuelta) return;
      it.devuelta = true;
      it.fechaDevolucion = ahora;
      if (extras) {
        if (extras.notaDanio) it.notaDanio = String(extras.notaDanio).trim();
        if (Array.isArray(extras.fotos) && extras.fotos.length) {
          it.fotos = extras.fotos.map(function (f) {
            return { dataUrl: f.dataUrl, nombre: f.nombre || 'foto.jpg', fecha: ahora };
          });
        }
      }
      var nb = getNotebook(it.notebookId);
      if (nb) {
        nb.estado = 'disponible';
        nb.prestamoActivo = null;
      }
      devueltos.push(it.notebookId);
    });
    var todoDevuelto = p.items.every(function (x) { return x.devuelta; });
    p.fechaDevolucion = todoDevuelto ? ahora : null;
    p.estado = todoDevuelto ? 'cerrado' : 'activo';
    return { devueltos: devueltos, todoDevuelto: todoDevuelto, fecha: ahora };
  }

  function devolverNotebook(prestamoId, notebookId, extras) {
    var p = DB.prestamos.find(function (x) { return x.id === prestamoId; });
    if (!p) return { ok: false, error: 'No se encontró el préstamo.' };
    var it = p.items.find(function (x) { return x.notebookId === notebookId; });
    if (!it) return { ok: false, error: 'La notebook no pertenece a ese préstamo.' };
    if (it.devuelta) return { ok: false, error: 'Esa notebook ya fue devuelta.' };
    var r = devolverItemsDePrestamo(p, [it], extras);
    var detalle = 'Devolución de ' + notebookId + ' (' + p.docenteNombre + ').';
    if (extras && extras.notaDanio) detalle += ' Daño informado: ' + String(extras.notaDanio).trim() + '.';
    if (extras && extras.fotos && extras.fotos.length) detalle += ' Fotos: ' + extras.fotos.length + '.';
    registrarAuditoria('Devolución registrada', detalle, p.id);
    guardarDB();
    return { ok: true, todoDevuelto: r.todoDevuelto, prestamo: p };
  }

  function devolverGrupo(prestamoId, carro, extras) {
    var p = DB.prestamos.find(function (x) { return x.id === prestamoId; });
    if (!p) return { ok: false, error: 'No se encontró el préstamo.' };
    var c = Number(carro);
    var items = p.items.filter(function (it) {
      return !it.devuelta && Number(it.carro || p.carro) === c;
    });
    if (!items.length) return { ok: false, error: 'No hay equipos pendientes de ese carro en el préstamo.' };
    var r = devolverItemsDePrestamo(p, items, extras);
    var detalle = 'Devolución de ' + items.length + ' notebook(s) del ' + nombreCarro(c) + ' (' + p.docenteNombre + ', ' + p.curso + ').';
    if (extras && extras.notaDanio) detalle += ' Observación: ' + String(extras.notaDanio).trim() + '.';
    registrarAuditoria('Devolución de carro', detalle, p.id);
    guardarDB();
    return { ok: true, devueltos: r.devueltos.length, todoDevuelto: r.todoDevuelto, prestamo: p };
  }

  function devolverTodoPrestamo(prestamoId, extras) {
    var p = DB.prestamos.find(function (x) { return x.id === prestamoId; });
    if (!p) return { ok: false, error: 'No se encontró el préstamo.' };
    var items = p.items.filter(function (it) { return !it.devuelta; });
    if (!items.length) return { ok: false, error: 'El préstamo ya fue devuelto por completo.' };
    var r = devolverItemsDePrestamo(p, items, extras);
    var detalle = 'Devolución total del préstamo: ' + items.length + ' notebook(s) (' + p.docenteNombre + ', ' + p.curso + ').';
    if (extras && extras.notaDanio) detalle += ' Observación: ' + String(extras.notaDanio).trim() + '.';
    registrarAuditoria('Devolución total', detalle, p.id);
    guardarDB();
    return { ok: true, devueltos: r.devueltos.length, todoDevuelto: r.todoDevuelto, prestamo: p };
  }

  function devolverCarro(carro, extras) {
    var c = Number(carro);
    var pendientes = pendientesDeCarro(c);
    if (!pendientes.length) return { ok: false, error: 'No hay equipos pendientes en ese carro.' };
    var porPrestamo = {};
    pendientes.forEach(function (x) {
      if (!porPrestamo[x.prestamo.id]) porPrestamo[x.prestamo.id] = { prestamo: x.prestamo, items: [] };
      porPrestamo[x.prestamo.id].items.push(x.item);
    });
    var total = 0;
    Object.keys(porPrestamo).forEach(function (pid) {
      var grupo = porPrestamo[pid];
      var r = devolverItemsDePrestamo(grupo.prestamo, grupo.items, extras);
      total += r.devueltos.length;
      var detalle = 'Devolución de ' + r.devueltos.length + ' notebook(s) del ' + nombreCarro(c) + ' (' + grupo.prestamo.docenteNombre + ', ' + grupo.prestamo.curso + ').';
      if (extras && extras.notaDanio) detalle += ' Observación: ' + String(extras.notaDanio).trim() + '.';
      registrarAuditoria('Devolución de carro', detalle, grupo.prestamo.id);
    });
    guardarDB();
    return { ok: true, devueltos: total };
  }

  function registrarAviso(prestamo, asunto, cuerpo, metodo, estado, detalleError) {
    var aviso = {
      id: uid('aviso'),
      fecha: new Date().toISOString(),
      email: prestamo.docenteEmail || '',
      asunto: asunto || '',
      cuerpo: cuerpo || '',
      metodo: metodo,
      estado: estado,
      notebooks: prestamo.items.filter(function (i) { return !i.devuelta; }).map(function (i) { return i.notebookId; })
    };
    if (detalleError) aviso.error = String(detalleError).slice(0, 300);
    prestamo.avisos = prestamo.avisos || [];
    prestamo.avisos.push(aviso);
    registrarAuditoria('Aviso ' + estado, 'Aviso a ' + (prestamo.docenteEmail || '') + ' con asunto "' + (asunto || '') + '".', prestamo.id);
    guardarDB();
    return aviso;
  }

  function eliminarPrestamoCerrado(prestamoId) {
    var p = DB.prestamos.find(function (x) { return x.id === prestamoId; });
    if (!p) return { ok: false, error: 'No se encontró el préstamo.' };
    if (p.items.some(function (i) { return !i.devuelta; })) {
      return { ok: false, error: 'No se puede eliminar un préstamo con equipos pendientes de devolución.' };
    }
    DB.prestamos = DB.prestamos.filter(function (x) { return x.id !== prestamoId; });
    guardarDB();
    return { ok: true };
  }

  function reconciliarEstados() {
    DB.notebooks.forEach(function (nb) {
      nb.estado = 'disponible';
      nb.prestamoActivo = null;
    });
    DB.prestamos.forEach(function (p) {
      p.items = p.items || [];
      p.avisos = Array.isArray(p.avisos) ? p.avisos : [];
      p.curso = cursoDePrestamo(p);
      p.items.forEach(function (it) {
        if (!it.carro) it.carro = p.carro;
        if (it.devuelta) return;
        var nb = getNotebook(it.notebookId);
        if (!nb) return;
        nb.estado = 'prestada';
        nb.prestamoActivo = p.id;
      });
      var pendientes = p.items.filter(function (it) { return !it.devuelta; });
      if (pendientes.length) {
        p.estado = 'activo';
        p.fechaDevolucion = null;
      } else {
        p.estado = 'cerrado';
        if (!p.fechaDevolucion) {
          var fechas = p.items.map(function (it) { return it.fechaDevolucion; })
            .filter(Boolean)
            .sort();
          p.fechaDevolucion = fechas.length ? fechas[fechas.length - 1] : null;
        }
      }
    });
  }

  function totalBytesDB() {
    if (DB_META && DB_META.bytes) return DB_META.bytes;
    try { return new Blob([JSON.stringify(DB)]).size; } catch (e) { return 0; }
  }

  function formatearBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  /* --------------------- Fotos comprimidas y reportes ------------------- */

  function comprimirImagen(file, maxLado, calidad) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type)) {
        reject(new Error('El archivo no es una imagen válida.'));
        return;
      }
      if (file.size > 12 * 1024 * 1024) {
        reject(new Error('La imagen es demasiado grande (máximo 12 MB).'));
        return;
      }
      var lector = new FileReader();
      lector.onerror = function () { reject(new Error('No se pudo leer la imagen.')); };
      lector.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('No se pudo procesar la imagen.')); };
        img.onload = function () {
          var lado = Math.max(img.width, img.height) || 1;
          var escala = Math.min(1, (maxLado || 420) / lado);
          var w = Math.max(1, Math.round(img.width * escala));
          var h = Math.max(1, Math.round(img.height * escala));
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          var dataUrl = canvas.toDataURL('image/jpeg', calidad || 0.62);
          if (dataUrl.length > 85000) dataUrl = canvas.toDataURL('image/jpeg', 0.45);
          resolve({ dataUrl: dataUrl, nombre: String(file.name || 'foto.jpg').replace(/\.[^.]+$/, '') + '.jpg' });
        };
        img.src = String(lector.result || '');
      };
      lector.readAsDataURL(file);
    });
  }

  function tamanoDataUrl(dataUrl) {
    var s = String(dataUrl || '');
    var i = s.indexOf(',');
    if (i === -1) return 0;
    return Math.round((s.length - i - 1) * 0.75);
  }

  function imprimirHTML(html) {
    var root = document.getElementById('print-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'print-root';
      root.className = 'print-root';
      document.body.appendChild(root);
    }
    root.innerHTML = html;
    var limpiar = function () {
      window.removeEventListener('afterprint', limpiar);
      setTimeout(function () {
        if (root) root.innerHTML = '';
      }, 400);
    };
    window.addEventListener('afterprint', limpiar);
    setTimeout(function () { window.print(); }, 80);
  }

  function documentoImpresion(titulo, subtitulo, cuerpo) {
    return '<div class="print-page">' +
      '<header class="print-head"><div class="print-brand"><span class="print-mark">35</span>' +
      '<div><strong>' + esc(DB.config.institucion.nombre) + '</strong>' +
      '<span>' + esc(DB.config.institucion.area) + '</span></div></div>' +
      '<div class="print-meta"><strong>' + esc(titulo) + '</strong><span>' + esc(subtitulo || '') + '</span>' +
      '<span>Generado: ' + esc(fmtFechaHora(new Date())) + '</span></div></header>' +
      '<div class="print-body">' + cuerpo + '</div>' +
      '<footer class="print-foot"><span>NetbooksLa35 · Sistema de Control de Préstamos de Netbooks</span>' +
      '<span>' + esc(fmtFechaLarga(new Date())) + '</span></footer></div>';
  }

  function descargarCSV(nombre, encabezados, filas) {
    function celda(v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }
    var lineas = [encabezados.map(celda).join(';')];
    filas.forEach(function (fila) { lineas.push(fila.map(celda).join(';')); });
    descargar(nombre + '-' + claveFechaAR(new Date()) + '.csv', '\uFEFF' + lineas.join('\r\n'), 'text/csv;charset=utf-8');
  }

  /* =======================================================================
     Helpers de vistas
     ======================================================================= */

  function pageHead(titulo, subtitulo, acciones) {
    return '<div class="page-head"><div><h1>' + esc(titulo) + '</h1><p>' + esc(subtitulo || '') + '</p></div>' +
      (acciones ? '<div class="page-actions">' + acciones + '</div>' : '') + '</div>';
  }

  function statCard(opciones) {
    return '<article class="stat-card stat-' + (opciones.tono || 'red') + '">' +
      '<div class="stat-top"><span class="stat-label">' + esc(opciones.etiqueta) + '</span>' +
      '<span class="stat-icon">' + icon(opciones.icono) + '</span></div>' +
      '<div class="stat-value">' + esc(opciones.valor) + '</div>' +
      '<div class="stat-hint">' + (opciones.detalle || '') + '</div></article>';
  }

  function emptyState(icono, titulo, texto, accion) {
    return '<div class="empty-state"><div class="empty-icon">' + icon(icono) + '</div>' +
      '<h3>' + esc(titulo) + '</h3><p>' + esc(texto) + '</p>' + (accion || '') + '</div>';
  }

  function avatarHtml(nombre, clase) {
    return '<div class="avatar ' + (clase || '') + '">' + esc(iniciales(nombre)) + '</div>';
  }

  function badgeItem(item) {
    return item.devuelta
      ? '<span class="badge badge-ok">' + icon('check') + 'Devuelta</span>'
      : '<span class="badge badge-warn">' + icon('clock') + 'Pendiente</span>';
  }

  function fotosItemHtml(item) {
    var html = '';
    if (item.notaDanio) {
      html += '<div class="cell-sub" style="max-width:260px;white-space:normal">' + icon('alert') + ' ' + esc(item.notaDanio) + '</div>';
    }
    if (Array.isArray(item.fotos) && item.fotos.length) {
      html += '<div class="foto-thumbs">' + item.fotos.map(function (f, i) {
        return '<a href="' + esc(f.dataUrl) + '" target="_blank" rel="noopener" title="' + esc(f.nombre || ('Foto ' + (i + 1))) + '">' +
          '<img src="' + esc(f.dataUrl) + '" alt="Foto del daño ' + (i + 1) + '"></a>';
      }).join('') + '</div>';
    }
    return html;
  }

  function listaAuditoriaPrestamo(prestamoId) {
    var registros = auditoriaDePrestamo(prestamoId).slice(0, 8);
    if (!registros.length) return '<p class="text-muted" style="font-size:12.5px">Sin registros de auditoría para este préstamo.</p>';
    return '<div class="audit-list">' + registros.map(function (a) {
      return '<div class="audit-item"><span class="audit-dot"></span><div><strong>' + esc(a.accion) + '</strong>' +
        '<span>' + esc(fmtFechaHora(a.fecha)) + ' · ' + esc(a.usuario || 'Sistema') + '</span>' +
        '<p>' + esc(a.detalle) + '</p></div></div>';
    }).join('') + '</div>';
  }

  /* =======================================================================
     VISTA: INICIO (ADMINISTRADOR)
     ======================================================================= */

  function renderInicio() {
    if (SESION.rol === 'docente') return renderInicioDocente();

    var inv = inventario();
    var pend = itemsPendientes();
    var activos = prestamosConPendientes();
    var hoyClave = claveFechaAR(new Date());
    var prestamosHoy = DB.prestamos.filter(function (p) { return claveFechaAR(p.fechaPrestamo) === hoyClave; }).length;
    var atrasados = pend.filter(function (x) { return diasDesde(x.prestamo.fechaPrestamo) > 0; }).length;
    var avisosPreparados = DB.prestamos.reduce(function (acc, p) {
      return acc + (p.avisos || []).filter(function (a) { return a.estado === 'preparado' || a.estado === 'enviado'; }).length;
    }, 0);

    var html = '<div class="welcome-banner">' +
      '<div><h1>' + esc(saludoActual()) + ', ' + esc(DB.config.admin.nombre || 'Administrador') + '</h1>' +
      '<p>' + esc(fmtFechaLarga(new Date())) + ' · ' + DB.notebooks.length + ' notebooks en ' + listaCarros().length + ' carros · ' + pend.length + ' equipos pendientes de devolución.</p></div>' +
      '<div class="welcome-actions">' +
      '<button type="button" class="btn btn-primary" data-nav="prestamo">' + icon('plus') + 'Registrar préstamo</button>' +
      '<button type="button" class="btn btn-outline" data-nav="devoluciones">' + icon('undo') + 'Registrar devolución</button>' +
      '</div></div>';

    html += '<div class="stat-grid">' +
      statCard({ etiqueta: 'Total de notebooks', valor: inv.total, detalle: listaCarros().length + ' carros en el taller', icono: 'laptop', tono: 'dark' }) +
      statCard({ etiqueta: 'Disponibles', valor: inv.disponibles, detalle: pct(inv.disponibles, inv.total) + '% del inventario', icono: 'check-circle', tono: 'success' }) +
      statCard({ etiqueta: 'Prestadas', valor: inv.prestadas, detalle: plural(activos.length, 'préstamo activo', 'préstamos activos'), icono: 'book', tono: 'red' }) +
      statCard({ etiqueta: 'Pendientes de devolución', valor: pend.length, detalle: atrasados ? atrasados + ' con más de un día' : 'Todas retiradas hoy', icono: 'clock', tono: 'warn' }) +
      statCard({ etiqueta: 'Préstamos de hoy', valor: prestamosHoy, detalle: avisosPreparados + ' avisos preparados en total', icono: 'calendar', tono: 'muted' }) +
      statCard({ etiqueta: 'Daños sin reparar', valor: (DB.danios || []).filter(esDanoPendiente).length, detalle: 'Ver en la sección Daños', icono: 'alert', tono: 'red' }) +
      '</div>';

    var alertas = activos.slice().sort(function (a, b) {
      return new Date(a.fechaPrestamo) - new Date(b.fechaPrestamo);
    }).slice(0, 5);

    var alertasHtml = alertas.length ? alertas.map(function (p) {
      var pendientesP = p.items.filter(function (i) { return !i.devuelta; });
      var etiqueta = etiquetaDias(p);
      var ids = pendientesP.map(function (i) { return i.notebookId; });
      return '<div class="alert-item">' +
        '<div class="alert-indicator ' + (diasDesde(p.fechaPrestamo) > 0 ? 'danger' : '') + '">' + icon('clock') + '</div>' +
        '<div class="alert-main"><div class="alert-title">' + esc(p.docenteNombre) + ' <span class="badge ' + etiqueta.clase + '">' + esc(etiqueta.texto) + '</span>' +
        '<span class="badge badge-neutral">' + pendientesP.length + ' ' + esc(plural(pendientesP.length, 'equipo', 'equipos')) + '</span></div>' +
        '<div class="alert-meta"><span>' + icon('calendar') + esc(fmtFechaHora(p.fechaPrestamo)) + '</span>' +
        '<span>' + icon('laptop') + esc(ids.slice(0, 3).join(', ') + (ids.length > 3 ? ' +' + (ids.length - 3) : '')) + '</span>' +
        '<span>' + icon('book') + esc(p.curso) + '</span></div></div>' +
        '<div class="alert-actions">' +
        '<button type="button" class="btn btn-ghost" data-action="detalle-prestamo" data-prestamo="' + esc(p.id) + '">' + icon('eye') + 'Ver</button>' +
        '<button type="button" class="btn btn-outline" data-action="aviso" data-prestamo="' + esc(p.id) + '">' + icon('mail') + 'Avisar</button>' +
        '</div></div>';
    }).join('') : emptyState('check-circle', 'Sin préstamos pendientes', 'Todos los equipos retirados ya fueron devueltos.', '<button type="button" class="btn btn-outline btn-sm" data-nav="prestamo">Registrar un préstamo</button>');

    var eventos = actividadReciente(7);
    var actividadHtml = eventos.length ? eventos.map(function (ev) {
      var esPrestamo = ev.tipo === 'prestamo';
      return '<div class="activity-item">' +
        '<div class="activity-icon ' + (esPrestamo ? 'out' : 'in') + '">' + icon(esPrestamo ? 'arrow-up' : 'arrow-down') + '</div>' +
        '<div class="activity-main"><div class="activity-text">' +
        (esPrestamo
          ? '<strong>' + esc(ev.prestamo.docenteNombre) + '</strong> retiró <span class="activity-device">' + esc(ev.detalle) + '</span>'
          : '<strong>' + esc(ev.prestamo.docenteNombre) + '</strong> devolvió <span class="activity-device">' + esc(ev.detalle) + '</span>') +
        '</div><div class="activity-time">' + esc(fmtFechaHora(ev.fecha)) + ' · ' + esc(ev.prestamo.curso) + '</div></div></div>';
    }).join('') : emptyState('history', 'Sin actividad todavía', 'Los movimientos de préstamos y devoluciones aparecerán acá.');

    var porcentaje = inv.total ? Math.round((inv.disponibles / inv.total) * 100) : 0;

    var porCarro = {};
    pend.forEach(function (x) {
      var c = Number(x.item.carro || x.prestamo.carro);
      porCarro[c] = (porCarro[c] || 0) + 1;
    });
    var topCarros = Object.keys(porCarro).map(function (c) {
      return { carro: Number(c), cantidad: porCarro[c] };
    }).sort(function (a, b) { return b.cantidad - a.cantidad; }).slice(0, 5);
    var maxCarro = topCarros.length ? topCarros[0].cantidad : 1;
    var barrasHtml = topCarros.length ? topCarros.map(function (t) {
      return '<div class="mini-bar-row"><span class="mini-bar-label">' + esc(nombreCarro(t.carro)) + '</span>' +
        '<div class="mini-bar-track"><div class="mini-bar-fill" style="width:' + Math.max(6, Math.round((t.cantidad / maxCarro) * 100)) + '%"></div></div>' +
        '<span class="mini-bar-value">' + t.cantidad + ' ' + esc(plural(t.cantidad, 'equipo', 'equipos')) + '</span></div>';
    }).join('') : '<p class="text-muted" style="font-size:12.5px">No hay equipos prestados en este momento.</p>';

    html += '<div class="grid-main">' +
      '<div class="card"><div class="card-head with-border"><div><div class="card-title">' + icon('clock') + 'Préstamos pendientes</div>' +
      '<div class="card-sub">Equipos que todavía no registraron su devolución</div></div>' +
      '<button type="button" class="card-link" data-nav="pendientes">Ver todos' + icon('chevron-right') + '</button></div>' +
      '<div class="alert-list">' + alertasHtml + '</div></div>' +

      '<div class="card"><div class="card-head with-border"><div><div class="card-title">' + icon('history') + 'Actividad reciente</div>' +
      '<div class="card-sub">Últimos movimientos registrados</div></div></div>' +
      '<div class="activity-list">' + actividadHtml + '</div></div>' +
      '</div>';

    html += '<div class="grid-2">' +
      '<div class="card"><div class="card-head"><div><div class="card-title">' + icon('laptop') + 'Estado del inventario</div>' +
      '<div class="card-sub">Distribución actual de los ' + inv.total + ' equipos</div></div></div>' +
      '<div class="card-body"><div class="donut-wrap">' +
      '<div class="donut" style="--p:' + porcentaje + '"><div class="donut-center"><strong>' + porcentaje + '%</strong><span>Disponible</span></div></div>' +
      '<div class="legend">' +
      '<div class="legend-item"><span class="legend-dot ok"></span>Disponibles<strong>' + inv.disponibles + '</strong></div>' +
      '<div class="legend-item"><span class="legend-dot red"></span>Prestadas<strong>' + inv.prestadas + '</strong></div>' +
      '<div class="legend-item"><span class="legend-dot gray"></span>Total<strong>' + inv.total + '</strong></div>' +
      '</div></div></div>' +
      '<div class="card-foot"><button type="button" class="card-link" data-nav="carros">Consultar por carro' + icon('chevron-right') + '</button></div></div>' +

      '<div class="card"><div class="card-head"><div><div class="card-title">' + icon('grid') + 'Carros con más equipos prestados</div>' +
      '<div class="card-sub">Según los préstamos pendientes actuales</div></div></div>' +
      '<div class="card-body"><div class="mini-bars">' + barrasHtml + '</div></div>' +
      '<div class="card-foot"><button type="button" class="card-link" data-nav="carros">Ver los ' + listaCarros().length + ' carros' + icon('chevron-right') + '</button></div></div>' +
      '</div>';

    html += '<div class="card"><div class="card-head with-border"><div><div class="card-title">' + icon('grid') + 'Accesos rápidos</div>' +
      '<div class="card-sub">Las tareas más habituales del taller</div></div></div>' +
      '<div class="quick-actions">' +
      '<button type="button" class="quick-action" data-nav="prestamo"><span class="qa-icon">' + icon('plus') + '</span><span><strong>Registrar préstamo</strong><span>Entrega de equipos</span></span></button>' +
      '<button type="button" class="quick-action" data-nav="devoluciones"><span class="qa-icon">' + icon('undo') + '</span><span><strong>Devoluciones</strong><span>Equipos que regresan</span></span></button>' +
      '<button type="button" class="quick-action" data-nav="pendientes"><span class="qa-icon">' + icon('mail') + '</span><span><strong>Avisos por correo</strong><span>Recordar devoluciones</span></span></button>' +
      '<button type="button" class="quick-action" data-nav="historial"><span class="qa-icon">' + icon('history') + '</span><span><strong>Consultar historial</strong><span>Todas las operaciones</span></span></button>' +
      '</div></div>';

    return html;
  }

  function pct(parte, total) {
    if (!total) return '0';
    return Math.round((parte / total) * 100);
  }

  function actividadReciente(limite) {
    var eventos = [];
    DB.prestamos.forEach(function (p) {
      var pendientesP = p.items.filter(function (i) { return !i.devuelta; });
      var idsPrestamo = p.items.slice(0, 2).map(function (i) { return i.notebookId; }).join(', ');
      eventos.push({
        fecha: p.fechaPrestamo,
        tipo: 'prestamo',
        prestamo: p,
        detalle: idsPrestamo + (p.items.length > 2 ? ' +' + (p.items.length - 2) : '') + (pendientesP.length < p.items.length ? ' (parcial)' : '')
      });
      p.items.forEach(function (it) {
        if (it.devuelta && it.fechaDevolucion) {
          eventos.push({ fecha: it.fechaDevolucion, tipo: 'devolucion', prestamo: p, detalle: it.notebookId });
        }
      });
    });
    return eventos.filter(function (e) { return !!aFecha(e.fecha); })
      .sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); })
      .slice(0, limite || 8);
  }

  /* =======================================================================
     VISTA: INICIO DEL DOCENTE
     ======================================================================= */

  function renderInicioDocente() {
    var docente = getDocente(SESION.docenteId);
    if (!docente) return emptyState('alert', 'Perfil no disponible', 'El perfil fue desactivado o eliminado. Comunicate con el Taller.');

    var pend = pendientesDeDocente(docente.id);
    var propios = prestamosDeDocente(docente.id);
    var activos = propios.filter(function (p) { return p.items.some(function (i) { return !i.devuelta; }); });
    var devueltos = propios.reduce(function (acc, p) {
      return acc + p.items.filter(function (i) { return i.devuelta; }).length;
    }, 0);

    var html = '<div class="welcome-banner"><div><h1>' + esc(saludoActual()) + ', ' + esc(docente.nombre) + '</h1>' +
      '<p>Este es el resumen de tus equipos retirados del Taller de Espacios Digitales.</p></div>' +
      '<div class="welcome-actions"><button type="button" class="btn btn-primary" data-nav="mis-prestamos">' + icon('book') + 'Ver mis préstamos</button></div></div>';

    html += '<div class="stat-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">' +
      statCard({ etiqueta: 'Equipos en uso', valor: pend.length, detalle: 'Pendientes de devolución', icono: 'laptop', tono: 'red' }) +
      statCard({ etiqueta: 'Préstamos activos', valor: activos.length, detalle: 'Operaciones abiertas', icono: 'book', tono: 'warn' }) +
      statCard({ etiqueta: 'Devoluciones registradas', valor: devueltos, detalle: 'Historial a tu nombre', icono: 'check-circle', tono: 'success' }) +
      '</div>';

    var pendientesHtml = activos.length ? activos.map(function (p) {
      return tarjetaPrestamoDocente(p);
    }).join('') : emptyState('check-circle', 'No tenés equipos pendientes', 'Cuando retires una notebook, la vas a ver reflejada en esta sección.');

    html += '<div class="card"><div class="card-head with-border"><div><div class="card-title">' + icon('clock') + 'Equipos pendientes de devolución</div>' +
      '<div class="card-sub">Acercate al taller para registrar la devolución</div></div></div>' +
      '<div class="card-body"><div class="grid-2">' + pendientesHtml + '</div></div></div>';

    html += '<div class="notice-banner info">' + icon('info') +
      '<div><strong>Recordatorio:</strong> los equipos se devuelven en el Taller de Espacios Digitales. Si ya realizaste la devolución, comunicate con el taller para actualizar el registro.</div></div>';

    return html;
  }

  function tarjetaPrestamoDocente(p) {
    var pendientesP = p.items.filter(function (i) { return !i.devuelta; });
    var estado = pendientesP.length ? (pendientesP.length === p.items.length ? 'Pendiente' : 'Parcial') : 'Devuelto';
    var tono = pendientesP.length ? (pendientesP.length === p.items.length ? 'badge-warn' : 'badge-info') : 'badge-ok';
    return '<div class="card" style="border-radius:10px"><div class="card-head"><div><div class="card-title" style="font-size:13.5px">' +
      icon('laptop') + 'Préstamo ' + esc(p.curso) + '</div><div class="card-sub">' + esc(fmtFechaHora(p.fechaPrestamo)) + '</div></div>' +
      '<span class="badge ' + tono + '">' + esc(estado) + '</span></div>' +
      '<div class="card-body" style="padding-top:12px">' +
      '<div class="chips">' + p.items.map(function (it) {
        return '<span class="chip" style="padding-right:10px">' + esc(it.notebookId) + (it.devuelta ? ' ✓' : '') + '</span>';
      }).join('') + '</div>' +
      '<p class="text-muted mt-3" style="font-size:12px">' + esc(etiquetaCarros(p)) + ' · ' + p.items.length + ' ' + esc(plural(p.items.length, 'equipo', 'equipos')) + '</p>' +
      '</div></div>';
  }

  /* =======================================================================
     VISTA: MIS PRÉSTAMOS (DOCENTE)
     ======================================================================= */

  function renderMisPrestamos() {
    if (SESION.rol !== 'docente') {
      history.replaceState(null, '', '#/inicio');
      return renderInicio();
    }
    var docente = getDocente(SESION.docenteId);
    if (!docente) return emptyState('alert', 'Perfil no disponible', 'Comunicate con el Taller de Espacios Digitales.');

    var propios = prestamosDeDocente(docente.id).slice().sort(function (a, b) {
      return new Date(b.fechaPrestamo) - new Date(a.fechaPrestamo);
    });
    var activos = propios.filter(function (p) { return p.items.some(function (i) { return !i.devuelta; }); });

    var html = pageHead('Mis préstamos', 'Historial de equipos retirados a tu nombre: ' + nombreDocente(docente) + '.');

    var activosHtml = activos.length ? '<div class="grid-2">' + activos.map(tarjetaPrestamoDocente).join('') + '</div>'
      : emptyState('check-circle', 'No tenés préstamos activos', 'Todos tus equipos fueron devueltos.');

    html += '<div class="card"><div class="card-head with-border"><div><div class="card-title">' + icon('clock') + 'Préstamos activos</div>' +
      '<div class="card-sub">Equipos que todavía tenés en uso</div></div><span class="badge badge-neutral">' + activos.length + '</span></div>' +
      '<div class="card-body">' + activosHtml + '</div></div>';

    var filas = [];
    propios.forEach(function (p) {
      p.items.forEach(function (it) {
        filas.push({ p: p, it: it });
      });
    });

    var tabla = filas.length ? '<div class="table-wrap"><table class="table"><thead><tr>' +
      '<th>Fecha del préstamo</th><th>Devolución</th><th>Curso</th><th>Notebook</th><th>Carro</th><th>Estado</th></tr></thead><tbody>' +
      filas.map(function (f) {
        return '<tr><td><div class="cell-main">' + esc(fmtFecha(f.p.fechaPrestamo)) + '</div><div class="cell-sub">' + esc(fmtHora(f.p.fechaPrestamo)) + '</div></td>' +
          '<td>' + (f.it.devuelta ? '<div class="cell-main">' + esc(fmtFecha(f.it.fechaDevolucion)) + '</div><div class="cell-sub">' + esc(fmtHora(f.it.fechaDevolucion)) + '</div>' : '<span class="text-muted">—</span>') + '</td>' +
          '<td><div class="cell-main">' + esc(f.p.curso) + '</div></td><td class="cell-mono">' + esc(f.it.notebookId) + '</td><td>' + esc(nombreCarro(f.it.carro || f.p.carro)) + '</td><td>' + badgeItem(f.it) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : emptyState('history', 'Sin operaciones registradas', 'Todavía no hay préstamos asociados a tu perfil.');

    html += '<div class="card"><div class="card-head with-border"><div><div class="card-title">' + icon('history') + 'Historial completo</div>' +
      '<div class="card-sub">Todas tus operaciones, devueltas o pendientes</div></div></div>' + tabla + '</div>';

    return html;
  }

  /* =======================================================================
     VISTA: REGISTRAR PRÉSTAMO
     ======================================================================= */

  function renderPrestamo() {
    if (SESION.rol !== 'admin') return renderInicio();
    if (UI.prestamo.draft) return renderPrestamoRevision(UI.prestamo.draft);

    var st = UI.prestamo;
    var docentes = DB.docentes.filter(function (d) { return d.activo; }).slice().sort(function (a, b) {
      return (a.apellido || '').localeCompare(b.apellido || '', 'es');
    });
    var docenteSel = getDocente(st.docenteId);
    var inv = inventario();
    var cursos = {};
    DB.docentes.forEach(function (d) {
      (d.cursos || []).forEach(function (c) { cursos[c] = true; });
    });
    var listaCursos = Object.keys(cursos).sort(function (a, b) { return a.localeCompare(b, 'es'); });

    var opcionesDocente = '<option value="">Seleccioná un docente…</option>' + docentes.map(function (d) {
      return '<option value="' + esc(d.id) + '"' + (d.id === st.docenteId ? ' selected' : '') + '>' +
        esc(nombreDocente(d)) + ' — ' + esc(d.email) + '</option>';
    }).join('');

    var opcionesCarro = '<option value="">Seleccioná un carro…</option>';
    listaCarros().forEach(function (carro) {
      var nbs = notebooksDeCarro(carro.id);
      var disp = nbs.filter(function (n) { return n.estado === 'disponible'; }).length;
      opcionesCarro += '<option value="' + carro.id + '"' + (String(carro.id) === String(st.carro) ? ' selected' : '') + '>' +
        esc(carro.nombre) + ' — ' + disp + ' de ' + nbs.length + ' disponibles</option>';
    });

    var formError = '<div id="prestamo-error" class="form-error-box hidden"></div>';

    var html = pageHead('Registrar préstamo', 'Seleccioná el docente, el curso al que se dirige el préstamo y los equipos que se retiran del taller.', '');

    html += '<form id="form-prestamo" data-form="prestamo" novalidate>' +
      '<div class="prestamo-layout">' +

      '<div class="card prestamo-form-card"><div class="card-head with-border"><div>' +
      '<div class="card-title">' + icon('plus-circle') + 'Datos del préstamo</div>' +
      '<div class="card-sub">Los campos marcados con * son obligatorios</div></div>' +
      '<span class="badge badge-neutral">' + icon('calendar') + 'Hoy</span></div>' +
      '<div class="card-body">' +

      '<div class="form-grid">' +
      '<div class="field"><label>Fecha del préstamo</label>' +
      '<input class="input" value="' + esc(fmtFechaHora(new Date())) + '" readonly>' +
      '<p class="field-hint">Se asigna automáticamente al confirmar la operación.</p></div>' +
      '<div class="field"><label for="prestamo-docente">Docente <span class="req">*</span></label>' +
      '<select id="prestamo-docente" name="docenteId" class="select">' + opcionesDocente + '</select></div>' +
      '</div>' +

      '<div id="docente-info">' + (docenteSel ? htmlDocenteInfo(docenteSel) : '') + '</div>' +

      '<div class="form-grid">' +
      '<div class="field span-2"><label for="prestamo-curso">Curso <span class="req">*</span></label>' +
      '<input id="prestamo-curso" name="curso" class="input" list="cursos-datalist" placeholder="Ej.: 3° B" autocomplete="off" value="' + esc(st.curso || (docenteSel && docenteSel.cursos.length ? docenteSel.cursos[0] : '')) + '">' +
      '<p class="field-hint">Curso al que se dirige el préstamo. Podés elegirlo de la lista o escribirlo directamente.</p>' +
      '<datalist id="cursos-datalist">' + listaCursos.map(function (c) { return '<option value="' + esc(c) + '"></option>'; }).join('') + '</datalist></div>' +
      '</div>' +

      '<div class="form-grid">' +
      '<div class="field span-2"><label for="prestamo-carro">Carro <span class="req">*</span></label>' +
      '<select id="prestamo-carro" name="carro" class="select">' + opcionesCarro + '</select></div>' +
      '</div>' +

      '<div class="field"><label>Notebooks a retirar <span class="req">*</span></label>' +
      '<div id="picker-wrap">' + htmlPicker() + '</div></div>' +

      '<div class="field"><label for="prestamo-obs">Observaciones <span class="text-muted" style="font-weight:400">(opcional)</span></label>' +
      '<textarea id="prestamo-obs" name="observaciones" class="textarea" rows="2" placeholder="Ej.: se entregan para el taller de programación.">' + esc(st.observaciones) + '</textarea></div>' +

      formError +
      '</div></div>' +

      '<aside class="card"><div class="card-head with-border"><div><div class="card-title">' + icon('info') + 'Información útil</div>' +
      '<div class="card-sub">Antes de registrar</div></div></div>' +
      '<div class="card-body">' +
      '<div class="config-list">' +
      '<div class="config-row"><span>Equipos disponibles</span><strong class="text-ok">' + inv.disponibles + ' de ' + inv.total + '</strong></div>' +
      '<div class="config-row"><span>Carros habilitados</span><strong>' + listaCarros().length + '</strong></div>' +
      '<div class="config-row"><span>Docentes activos</span><strong>' + docentes.length + '</strong></div>' +
      '</div>' +
      '<div class="form-note mt-3">' + icon('info') +
      '<div>Podés seleccionar <strong>varias notebooks</strong> para un mismo docente. Cada equipo queda asociado a un único préstamo hasta que se registre su devolución.</div></div>' +
      '<ol style="display:flex;flex-direction:column;gap:10px;margin-top:4px">' +
      '<li style="display:flex;gap:9px;font-size:12.5px;color:var(--texto-suave)"><span class="lp-icon" style="width:21px;height:21px;color:var(--rojo);border-color:#F0CFCF;background:var(--rojo-suave);font-size:10px">1</span>Elegí el docente y el curso al que se dirige el préstamo.</li>' +
      '<li style="display:flex;gap:9px;font-size:12.5px;color:var(--texto-suave)"><span class="lp-icon" style="width:21px;height:21px;color:var(--rojo);border-color:#F0CFCF;background:var(--rojo-suave);font-size:10px">2</span>Seleccioná el carro y los equipos.</li>' +
      '<li style="display:flex;gap:9px;font-size:12.5px;color:var(--texto-suave)"><span class="lp-icon" style="width:21px;height:21px;color:var(--rojo);border-color:#F0CFCF;background:var(--rojo-suave);font-size:10px">3</span>Revisá y confirmá la operación.</li>' +
      '</ol></div></aside>' +

      '</div></form>';

    return html;
  }

  function htmlDocenteInfo(docente) {
    return '<div class="docente-info">' + avatarHtml(nombreDocente(docente)) +
      '<div><strong>' + esc(nombreDocente(docente)) + '</strong><span>' + esc(docente.email) + '</span>' +
      '<span>' + esc((docente.cursos || []).join(' · ') || 'Sin cursos asignados') + '</span></div>' +
      '<span class="badge badge-ok">Activo</span></div>' + htmlPoliticaDocente(docente);
  }

  function htmlPoliticaDocente(docente) {
    if (!docente) return '';
    var pol = DB.config.politica || {};
    var vencidos = pendientesVencidosDocente(docente.id);
    var enUso = pendientesDeDocente(docente.id).length;
    var danios = daniosPendientesDeDocente(docente.id);
    var notas = [];
    if (pol.bloquearVencidos && vencidos.length) {
      notas.push('<div class="form-note warn" style="margin-top:10px">' + icon('ban') +
        '<div><strong>Préstamo bloqueado por política.</strong> El docente tiene ' + vencidos.length + ' ' +
        esc(plural(vencidos.length, 'equipo vencido', 'equipos vencidos')) + ' sin devolver: ' +
        esc(vencidos.map(function (x) { return x.item.notebookId; }).join(', ')) + '.</div></div>');
    }
    if (danios.length) {
      var equipos = danios.map(function (d) { return d.notebookId || d.netbookId || 'equipo'; });
      notas.push('<div class="form-note ' + (pol.bloquearDaniosPendientes ? 'warn' : 'info') + '" style="margin-top:10px">' +
        icon(pol.bloquearDaniosPendientes ? 'ban' : 'alert') +
        '<div><strong>' + (pol.bloquearDaniosPendientes ? 'Préstamo bloqueado por daños.' : 'Alerta de daños registrados.') + '</strong> ' +
        'El docente tiene ' + danios.length + ' ' + esc(plural(danios.length, 'daño pendiente', 'daños pendientes')) +
        ' sin reparar: ' + esc(equipos.join(', ')) + '. ' +
        (pol.bloquearDaniosPendientes
          ? 'Marcá los daños como reparados en el perfil del docente antes de entregar nuevos equipos.'
          : 'El bloqueo automático está desactivado; el registro queda guardado en el perfil.') +
        '</div></div>');
    }
    var limite = Number(pol.limitePorDocente) || 0;
    if (limite > 0) {
      notas.push('<div class="form-note info" style="margin-top:10px">' + icon('info') +
        '<div>Política activa: máximo <strong>' + limite + '</strong> ' + esc(plural(limite, 'notebook', 'notebooks')) +
        ' por docente. En uso actualmente: <strong>' + enUso + '</strong>.</div></div>');
    }
    return notas.join('');
  }

  function htmlPicker() {
    var carro = Number(UI.prestamo.carro);
    if (!carro) {
      return '<div class="notebook-picker"><div class="picker-empty">' + icon('laptop') + '<p style="margin-top:8px">Seleccioná un carro para ver sus notebooks disponibles.</p></div></div>' +
        '<div class="selection-bar"><span class="selection-count"><span id="sel-count">0</span> equipos seleccionados</span>' +
        '<div class="chips" id="sel-chips"><span class="chips-empty">Todavía no seleccionaste equipos</span></div>' +
        '<button type="button" class="btn btn-primary" data-action="revisar-prestamo" disabled>Revisar préstamo' + icon('chevron-right') + '</button></div>';
    }

    var disponibles = disponiblesDeCarro(carro).sort(function (a, b) { return a.numero - b.numero; });
    if (!disponibles.length) {
      return '<div class="notebook-picker"><div class="picker-empty">' + icon('alert') + '<p style="margin-top:8px">No quedan equipos disponibles en el ' + esc(nombreCarro(carro)) + '.</p></div></div>' +
        '<div class="selection-bar"><span class="selection-count"><span id="sel-count">0</span> equipos seleccionados</span>' +
        '<div class="chips" id="sel-chips"><span class="chips-empty">Elegí otro carro para continuar</span></div>' +
        '<button type="button" class="btn btn-primary" data-action="revisar-prestamo" disabled>Revisar préstamo' + icon('chevron-right') + '</button></div>';
    }

    var seleccion = Array.from(UI.prestamo.seleccion).sort();
    var items = disponibles.map(function (nb) {
      var sel = UI.prestamo.seleccion.has(nb.id);
      return '<label class="nb-item' + (sel ? ' selected' : '') + '" data-nb-row data-id="' + esc(nb.id) + '" data-search="' + esc(normalizar(nb.id + ' ' + carro)) + '">' +
        '<input type="checkbox" data-nb-check value="' + esc(nb.id) + '"' + (sel ? ' checked' : '') + '>' +
        '<span class="nb-check">✓</span><span class="nb-id">' + esc(nb.id) + '</span></label>';
    }).join('');

    return '<div class="notebook-picker">' +
      '<div class="picker-head">' +
      '<div class="search-box">' + icon('search') + '<input id="buscar-nb" class="input" placeholder="Buscar dentro del carro…" autocomplete="off"></div>' +
      '<div class="picker-tools">' +
      '<button type="button" class="btn btn-ghost" data-action="seleccionar-todas">' + icon('check') + 'Seleccionar todas</button>' +
      '<button type="button" class="btn btn-ghost" data-action="limpiar-seleccion">' + icon('x') + 'Limpiar</button>' +
      '</div></div>' +
      '<div class="nb-grid" id="nb-grid">' + items + '</div>' +
      '<div class="picker-empty hidden" id="picker-vacio">No hay equipos que coincidan con la búsqueda.</div>' +
      '</div>' +
      '<div class="selection-bar">' +
      '<span class="selection-count"><span id="sel-count">' + seleccion.length + '</span> ' + esc(plural(seleccion.length, 'equipo seleccionado', 'equipos seleccionados')) + '</span>' +
      '<div class="chips" id="sel-chips">' + htmlChipsSeleccion() + '</div>' +
      '<button type="button" class="btn btn-primary" data-action="revisar-prestamo"' + (seleccion.length ? '' : ' disabled') + '>Revisar préstamo' + icon('chevron-right') + '</button>' +
      '</div>';
  }

  function htmlChipsSeleccion() {
    var ids = Array.from(UI.prestamo.seleccion).sort();
    if (!ids.length) return '<span class="chips-empty">Todavía no seleccionaste equipos</span>';
    return ids.map(function (id) {
      return '<span class="chip">' + esc(id) + '<button type="button" data-action="quitar-seleccion" data-id="' + esc(id) + '" aria-label="Quitar ' + esc(id) + '">×</button></span>';
    }).join('');
  }

  function actualizarResumenSeleccion() {
    var ids = Array.from(UI.prestamo.seleccion).sort();
    var contador = $('#sel-count');
    if (contador) contador.textContent = ids.length;
    var chips = $('#sel-chips');
    if (chips) chips.innerHTML = htmlChipsSeleccion();
    var barra = $('.selection-bar .btn-primary');
    if (barra) barra.disabled = ids.length === 0;
    $$('#nb-grid .nb-item').forEach(function (el) {
      var marcado = UI.prestamo.seleccion.has(el.dataset.id);
      el.classList.toggle('selected', marcado);
      var cb = el.querySelector('input[type="checkbox"]');
      if (cb) cb.checked = marcado;
    });
  }

  function mostrarErrorPrestamo(mensaje) {
    var box = $('#prestamo-error');
    if (!box) { toast(mensaje, 'error'); return; }
    box.innerHTML = icon('alert') + '<span>' + esc(mensaje) + '</span>';
    box.classList.remove('hidden');
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function revisarPrestamo() {
    var docenteId = $('#prestamo-docente') ? $('#prestamo-docente').value : '';
    var curso = $('#prestamo-curso') ? $('#prestamo-curso').value.trim() : '';
    var carro = $('#prestamo-carro') ? $('#prestamo-carro').value : '';
    var observaciones = $('#prestamo-obs') ? $('#prestamo-obs').value.trim() : '';
    var docente = getDocente(docenteId);

    if (!docente || !docente.activo) { mostrarErrorPrestamo('Seleccioná un docente activo.'); return; }
    if (!curso) { mostrarErrorPrestamo('Indicá el curso al que se dirige el préstamo.'); return; }
    if (!carro) { mostrarErrorPrestamo('Seleccioná el carro del que se retiran las notebooks.'); return; }

    var ids = Array.from(UI.prestamo.seleccion);
    if (!ids.length) { mostrarErrorPrestamo('Seleccioná al menos una notebook.'); return; }

    var politica = evaluarPoliticaPrestamo(docente.id, ids.length);
    if (politica.bloqueado) { mostrarErrorPrestamo(politica.error); return; }

    UI.prestamo.docenteId = docente.id;
    UI.prestamo.curso = curso;
    UI.prestamo.carro = String(carro);
    UI.prestamo.observaciones = observaciones;

    var conflictos = ids.filter(function (id) {
      var nb = getNotebook(id);
      return !nb || nb.estado !== 'disponible';
    });
    if (conflictos.length) {
      mostrarErrorPrestamo('Los siguientes equipos dejaron de estar disponibles: ' + conflictos.join(', ') + '. Actualizá la selección.');
      UI.prestamo.seleccion = new Set(ids.filter(function (id) { return conflictos.indexOf(id) === -1; }));
      var wrap = $('#picker-wrap');
      if (wrap) wrap.innerHTML = htmlPicker();
      return;
    }

    UI.prestamo.draft = {
      docenteId: docente.id,
      curso: curso,
      carro: Number(carro),
      notebookIds: ids.slice().sort(),
      observaciones: observaciones,
      fecha: new Date().toISOString()
    };
    renderRoute();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderPrestamoRevision(draft) {
    var docente = getDocente(draft.docenteId);
    if (!docente) {
      UI.prestamo.draft = null;
      return renderPrestamo();
    }
    var faltantes = draft.notebookIds.filter(function (id) {
      var nb = getNotebook(id);
      return !nb || nb.estado !== 'disponible';
    });
    var etiqueta = docente.cursos && docente.cursos.length ? docente.cursos.join(' · ') : 'Sin cursos asignados';

    var html = pageHead('Revisar préstamo', 'Verificá que los datos sean correctos antes de confirmar la operación.', '');

    html += '<div class="card review-card">' +
      '<div class="review-hero"><div class="review-icon">' + icon('clipboard') + '</div>' +
      '<div><h3>Confirmación de entrega</h3><p>Préstamo de ' + draft.notebookIds.length + ' ' + esc(plural(draft.notebookIds.length, 'equipo', 'equipos')) + ' · ' + esc(fmtFechaHora(draft.fecha)) + '</p></div>' +
      '<span class="badge badge-warn" style="margin-left:auto">Pendiente de confirmar</span></div>' +
      '<div class="detail-grid">' +
      '<div class="detail-item span-2"><span class="detail-label">Docente</span><span class="detail-value">' + esc(nombreDocente(docente)) + '</span><span class="field-hint">' + esc(docente.email) + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Curso</span><span class="detail-value">' + esc(draft.curso) + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Carro</span><span class="detail-value">' + esc(nombreCarro(draft.carro)) + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Cantidad de equipos</span><span class="detail-value">' + draft.notebookIds.length + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Fecha y hora</span><span class="detail-value">' + esc(fmtFechaHora(draft.fecha)) + '</span></div>' +
      '<div class="detail-item span-3"><span class="detail-label">Notebooks</span><div class="chips" style="margin-top:3px">' +
      draft.notebookIds.map(function (id) { return '<span class="chip" style="padding-right:10px">' + esc(id) + '</span>'; }).join('') + '</div></div>' +
      '<div class="detail-item span-3"><span class="detail-label">Observaciones</span><span class="detail-value">' + esc(draft.observaciones || 'Sin observaciones.') + '</span></div>' +
      (faltantes.length ? '<div class="detail-item span-3"><div class="form-error-box">' + icon('alert') + '<span>Estos equipos ya no están disponibles: ' + esc(faltantes.join(', ')) + '. Volvé a editar la selección.</span></div></div>' : '') +
      '</div>' +
      '<div class="review-note"><div class="form-note warn">' + icon('alert') +
      '<div>Al confirmar, los equipos quedarán marcados como <strong>prestados</strong> y asociados al docente hasta que se registre la devolución.</div></div></div>' +
      '<div class="review-foot">' +
      '<span class="hint">' + icon('shield') + 'La operación se guarda en el historial.</span>' +
      '<div class="flex gap-2 flex-wrap">' +
      '<button type="button" class="btn btn-ghost" data-action="editar-prestamo">' + icon('back') + 'Volver a editar</button>' +
      '<button type="button" class="btn btn-primary" data-action="confirmar-prestamo"' + (faltantes.length ? ' disabled' : '') + '>' + icon('check') + 'Confirmar préstamo</button>' +
      '</div></div></div>';

    return html;
  }

  function abrirExitoPrestamo(prestamo) {
    var cantidad = prestamo.items.length;
    var body = '<div class="success-hero"><div class="success-check">' + icon('check') + '</div>' +
      '<h3>Préstamo registrado</h3>' +
      '<p>Se registraron ' + cantidad + ' ' + esc(plural(cantidad, 'equipo', 'equipos')) + ' a nombre de ' + esc(prestamo.docenteNombre) + '.</p></div>' +
      '<div class="success-summary" style="margin:0 0 4px">' +
      '<div><span>Docente</span><strong>' + esc(prestamo.docenteNombre) + '</strong></div>' +
      '<div><span>Curso</span><strong>' + esc(prestamo.curso) + '</strong></div>' +
      '<div><span>Carro</span><strong>' + esc(nombreCarro(prestamo.carro)) + '</strong></div>' +
      '<div><span>Fecha y hora</span><strong>' + esc(fmtFechaHora(prestamo.fechaPrestamo)) + '</strong></div>' +
      '<div style="grid-column:1/-1"><span>Notebooks</span><strong class="mono" style="font-size:12px">' + esc(prestamo.items.map(function (i) { return i.notebookId; }).join(', ')) + '</strong></div>' +
      '</div>';
    openModal({
      title: 'Operación exitosa',
      subtitle: 'El préstamo ya está disponible en el historial.',
      size: 'sm',
      icono: 'check-circle',
      tono: 'ok',
      body: body,
      footer: '<button type="button" class="btn btn-ghost" data-close-modal data-action="nuevo-prestamo">Registrar otro</button>' +
        '<button type="button" class="btn btn-outline" data-close-modal data-action="comprobante" data-prestamo="' + esc(prestamo.id) + '">' + icon('clipboard') + 'Comprobante</button>' +
        '<button type="button" class="btn btn-primary" data-close-modal>' + icon('clock') + 'Ver pendientes</button>'
    });
  }

  function resetPrestamo() {
    UI.prestamo = { docenteId: '', curso: '', carro: '', observaciones: '', seleccion: new Set(), draft: null };
  }

  /* =======================================================================
     VISTA: DEVOLUCIONES
     ======================================================================= */

  function renderDevoluciones() {
    if (SESION.rol !== 'admin') return renderInicio();
    var f = UI.devoluciones;
    var pend = itemsPendientes();
    var gruposTodos = gruposPendientesPorCarro();
    var hoyClave = claveFechaAR(new Date());
    var hoy = pend.filter(function (x) { return claveFechaAR(x.prestamo.fechaPrestamo) === hoyClave; }).length;
    var atrasados = pend.filter(function (x) { return diasDesde(x.prestamo.fechaPrestamo) > 0; }).length;

    var grupos = gruposTodos.filter(function (g) {
      var p = g.prestamo;
      if (f.docente && p.docenteId !== f.docente) return false;
      if (f.carro && String(g.carro) !== String(f.carro)) return false;
      if (f.q) {
        var texto = normalizar([p.docenteNombre, p.curso, 'carro ' + g.carro, nombreCarro(g.carro)]
          .concat(g.items.map(function (it) { return it.notebookId; })).join(' '));
        if (!texto.includes(normalizar(f.q))) return false;
      }
      return true;
    });
    /* Devoluciones: por defecto del retiro más antiguo al más reciente. */
    grupos = ordenarFilas(grupos, f.orden || 'prestamo-asc', {
      prestamo: function (g) { return new Date(g.prestamo.fechaPrestamo).getTime(); },
      docente: function (g) { return g.prestamo.docenteNombre; },
      curso: function (g) { return g.prestamo.curso; },
      carro: function (g) { return Number(g.carro) || 0; },
      equipos: function (g) { return g.items.length; },
      estado: function (g) { return diasDesde(g.prestamo.fechaPrestamo); }
    });

    var total = grupos.length;
    var paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    var pagina = Math.min(Math.max(1, f.page), paginas);
    var visibles = grupos.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

    var opcionesDocente = '<option value="">Todos los docentes</option>' + DB.docentes.filter(function (d) {
      return (d.activo !== false) || DB.docentes.some(function (x) { return x.id === f.docente; });
    }).sort(function (a, b) { return (a.apellido || '').localeCompare(b.apellido || '', 'es'); }).map(function (d) {
      return '<option value="' + esc(d.id) + '"' + (f.docente === d.id ? ' selected' : '') + '>' + esc(nombreDocente(d)) + '</option>';
    }).join('');

    var opcionesCarro = '<option value="">Todos los carros</option>';
    listaCarros().forEach(function (carro) {
      opcionesCarro += '<option value="' + carro.id + '"' + (String(carro.id) === String(f.carro) ? ' selected' : '') + '>' + esc(carro.nombre) + '</option>';
    });

    var html = pageHead('Devoluciones', 'Registrá el ingreso de equipos. Las notebooks de un mismo carro y préstamo se devuelven juntas con una sola confirmación.', '');

    html += '<div class="stats-strip">' +
      '<span class="stat-pill red">' + icon('laptop') + 'Pendientes: <strong>' + pend.length + '</strong></span>' +
      '<span class="stat-pill">' + icon('book') + 'Carros con pendientes: <strong>' + gruposTodos.length + '</strong></span>' +
      '<span class="stat-pill warn">' + icon('clock') + 'Retiradas hoy: <strong>' + hoy + '</strong></span>' +
      '<span class="stat-pill">' + icon('alert') + 'Con demora: <strong>' + atrasados + '</strong></span>' +
      '</div>';

    var tabla = visibles.length ? '<div class="table-wrap"><table class="table"><thead><tr>' +
      thOrden('devoluciones', 'docente', 'Docente', f.orden) +
      thOrden('devoluciones', 'prestamo', 'Fecha del préstamo', f.orden) +
      thOrden('devoluciones', 'curso', 'Curso', f.orden) +
      thOrden('devoluciones', 'carro', 'Carro', f.orden) +
      thOrden('devoluciones', 'equipos', 'Equipos', f.orden) +
      thOrden('devoluciones', 'estado', 'Estado', f.orden) +
      '<th style="text-align:right">Acción</th>' +
      '</tr></thead><tbody>' +
      visibles.map(function (g) {
        var p = g.prestamo;
        var dias = diasDesde(p.fechaPrestamo);
        var idDetalle = 'grupo-dev-' + String(p.id).replace(/[^a-zA-Z0-9_-]/g, '') + '-' + g.carro;
        var accion = g.items.length > 1
          ? '<button type="button" class="btn btn-success btn-sm" data-action="devolver-grupo" data-prestamo="' + esc(p.id) + '" data-carro="' + g.carro + '">' + icon('undo') + (g.carroCompleto ? 'Devolver carro completo' : 'Devolver ' + g.items.length + ' equipos') + '</button>'
          : '<button type="button" class="btn btn-success btn-sm" data-action="devolver" data-prestamo="' + esc(p.id) + '" data-notebook="' + esc(g.items[0].notebookId) + '">' + icon('undo') + 'Registrar devolución</button>';
        return '<tr><td><div class="cell-main">' + esc(p.docenteNombre) + '</div><div class="cell-sub">' + esc(p.docenteEmail || '') + marcaDemo(p) + '</div></td>' +
          '<td><div class="cell-main">' + esc(fmtFecha(p.fechaPrestamo)) + '</div><div class="cell-sub">' + esc(fmtHora(p.fechaPrestamo)) + '</div></td>' +
          '<td><div class="cell-main">' + esc(p.curso) + '</div></td>' +
          '<td><div class="cell-main">' + esc(nombreCarro(g.carro)) + '</div>' + (g.carroCompleto ? '<div class="cell-sub"><span class="badge badge-ok">Carro completo</span></div>' : '<div class="cell-sub">' + g.items.length + ' de ' + g.totalCarro + ' equipos</div>') + '</td>' +
          '<td><button type="button" class="btn btn-ghost btn-sm" data-action="toggle-grupo-devolucion" data-target="' + idDetalle + '" aria-expanded="false">' + icon('eye') + g.items.length + ' ' + esc(plural(g.items.length, 'notebook', 'notebooks')) + '</button></td>' +
          '<td>' + (dias > 0 ? '<span class="badge badge-danger">' + (dias === 1 ? '1 día' : dias + ' días') + '</span>' : '<span class="badge badge-warn">Hoy</span>') + '</td>' +
          '<td><div class="cell-actions">' + accion + '</div></td></tr>' +
          '<tr class="devolucion-grupo-row hidden" id="' + idDetalle + '"><td colspan="7">' +
          '<div class="devolucion-grupo">' +
          '<div class="devolucion-grupo-head"><div class="devolucion-grupo-title">' + icon('laptop') + 'Equipos de ' + esc(nombreCarro(g.carro)) + ' · ' + esc(p.docenteNombre) + '</div>' +
          '<span class="text-muted" style="font-size:12px">' + g.items.length + ' pendientes de devolución</span></div>' +
          '<div class="devolucion-grupo-items">' +
          g.items.map(function (it) {
            return '<div class="devolucion-grupo-item"><span>' + esc(it.notebookId) + '</span>' +
              '<button type="button" class="btn btn-outline btn-sm" data-action="devolver" data-prestamo="' + esc(p.id) + '" data-notebook="' + esc(it.notebookId) + '">Devolver</button></div>';
          }).join('') +
          '</div></div></td></tr>';
      }).join('') + '</tbody></table></div>' + paginaHTML(total, pagina, 'devoluciones') :
      emptyState('check-circle', 'No hay devoluciones pendientes', pend.length ? 'Probá con otros filtros de búsqueda.' : 'Todos los equipos retirados ya fueron devueltos.');

    html += '<div class="card"><div class="toolbar">' +
      '<form data-form="filtro-devoluciones" class="toolbar" style="padding:0;border:0;background:none;flex:1;flex-wrap:wrap">' +
      '<div class="search-box">' + icon('search') + '<input class="input" name="q" value="' + esc(f.q) + '" placeholder="Buscar docente, carro o notebook…" autocomplete="off"></div>' +
      '<div class="field" style="min-width:180px"><select class="select" name="docente">' + opcionesDocente + '</select></div>' +
      '<div class="field" style="min-width:130px"><select class="select" name="carro">' + opcionesCarro + '</select></div>' +
      '<button type="submit" class="btn btn-dark btn-sm">' + icon('filter') + 'Filtrar</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-action="limpiar-devoluciones">Limpiar</button>' +
      '</form></div>' + tabla + '</div>';

    return html;
  }

  /* =======================================================================
     VISTA: PRÉSTAMOS PENDIENTES
     ======================================================================= */

  function renderPendientes() {
    if (SESION.rol !== 'admin') return renderInicio();
    var f = UI.pendientes;
    var pend = itemsPendientes();
    var activos = prestamosConPendientes();
    var hoyClave = claveFechaAR(new Date());
    var atrasados = pend.filter(function (x) { return diasDesde(x.prestamo.fechaPrestamo) > 0; }).length;

    var filas = activos.filter(function (p) {
      var pendientesP = p.items.filter(function (i) { return !i.devuelta; });
      var dias = diasDesde(p.fechaPrestamo);
      if (f.estado === 'hoy' && dias !== 0) return false;
      if (f.estado === 'atrasados' && dias <= 0) return false;
      if (f.q) {
        var texto = normalizar([p.docenteNombre, p.curso, carrosDePrestamo(p).map(function (c) { return 'carro ' + c; }).join(' '), pendientesP.map(function (i) { return i.notebookId; }).join(' ')].join(' '));
        if (!texto.includes(normalizar(f.q))) return false;
      }
      return true;
    });
    /* Pendientes: por defecto del retiro más antiguo al más reciente, para
       atender primero las devoluciones que llevan más tiempo sin resolverse. */
    filas = ordenarFilas(filas, f.orden || 'prestamo-asc', {
      prestamo: function (p) { return new Date(p.fechaPrestamo).getTime(); },
      docente: function (p) { return p.docenteNombre; },
      curso: function (p) { return p.curso; },
      carro: function (p) { var c = carrosDePrestamo(p); return c.length ? c[0] : (Number(p.carro) || 0); },
      equipos: function (p) { return p.items.filter(function (i) { return !i.devuelta; }).length; },
      avisos: function (p) { return (p.avisos || []).length; },
      estado: function (p) { return diasDesde(p.fechaPrestamo); }
    });

    var html = pageHead('Préstamos pendientes', 'Equipos sin devolución registrada. Desde acá podés enviar un aviso manual por correo al docente.',
      '<button type="button" class="btn btn-outline" data-action="reporte-pendientes-pdf">' + icon('printer') + 'Exportar PDF</button>' +
      '<button type="button" class="btn btn-outline" data-action="reporte-pendientes-csv">' + icon('download') + 'Exportar CSV</button>');

    html += '<div class="stats-strip">' +
      '<span class="stat-pill red">' + icon('laptop') + 'Equipos pendientes: <strong>' + pend.length + '</strong></span>' +
      '<span class="stat-pill">' + icon('book') + 'Préstamos abiertos: <strong>' + activos.length + '</strong></span>' +
      '<span class="stat-pill warn">' + icon('alert') + 'Con demora: <strong>' + atrasados + '</strong></span>' +
      '<span class="stat-pill">' + icon('mail') + 'Avisos preparados: <strong>' + DB.prestamos.reduce(function (a, p) {
        return a + (p.avisos || []).filter(function (x) { return x.estado === 'preparado' || x.estado === 'enviado'; }).length;
      }, 0) + '</strong></span>' +
      '</div>';

    html += '<div class="notice-banner">' + icon('info') +
      '<div><strong>El envío de avisos es manual.</strong> El sistema arma el correo y lo abre en Outlook o en tu aplicación de correo predeterminada, con el destinatario, el asunto y el mensaje ya cargados. El envío final lo hacés vos desde esa aplicación.</div></div>';

    var tabla = filas.length ? '<div class="table-wrap"><table class="table"><thead><tr>' +
      thOrden('pendientes', 'docente', 'Docente', f.orden) +
      thOrden('pendientes', 'curso', 'Curso', f.orden) +
      thOrden('pendientes', 'prestamo', 'Fecha del préstamo', f.orden) +
      thOrden('pendientes', 'carro', 'Carro', f.orden) +
      thOrden('pendientes', 'equipos', 'Equipos pendientes', f.orden) +
      thOrden('pendientes', 'avisos', 'Avisos', f.orden) +
      thOrden('pendientes', 'estado', 'Estado', f.orden) +
      '<th style="text-align:right">Acciones</th>' +
      '</tr></thead><tbody>' +
      filas.map(function (p) {
        var pendientesP = p.items.filter(function (i) { return !i.devuelta; });
        var etiqueta = etiquetaDias(p);
        var enviados = (p.avisos || []).filter(function (a) { return a.estado === 'enviado'; }).length;
        var preparados = (p.avisos || []).filter(function (a) { return a.estado === 'preparado'; }).length;
        var avisosHtml = (enviados || preparados) ?
          (enviados ? '<span class="badge badge-ok">' + enviados + ' enviado' + (enviados > 1 ? 's' : '') + '</span> ' : '') +
          (preparados ? '<span class="badge badge-warn">' + preparados + ' preparado' + (preparados > 1 ? 's' : '') + '</span>' : '') :
          '<span class="text-muted">Sin avisos</span>';
        return '<tr><td><div class="cell-main">' + esc(p.docenteNombre) + '</div><div class="cell-sub">' + esc(p.docenteEmail || '') + marcaDemo(p) + '</div></td>' +
          '<td><div class="cell-main">' + esc(p.curso) + '</div></td>' +
          '<td><div class="cell-main">' + esc(fmtFecha(p.fechaPrestamo)) + '</div><div class="cell-sub">' + esc(fmtHora(p.fechaPrestamo)) + '</div></td>' +
          '<td>' + esc(etiquetaCarros(p)) + '</td>' +
          '<td><div class="chips">' + pendientesP.map(function (i) { return '<span class="chip" style="padding-right:10px">' + esc(i.notebookId) + '</span>'; }).join('') + '</div></td>' +
          '<td>' + avisosHtml + '</td>' +
          '<td><span class="badge ' + etiqueta.clase + '">' + esc(etiqueta.texto) + '</span></td>' +
          '<td><div class="cell-actions">' +
          '<button type="button" class="btn btn-outline btn-sm" data-action="detalle-prestamo" data-prestamo="' + esc(p.id) + '">' + icon('eye') + 'Detalle</button>' +
          (pendientesP.length > 1
            ? '<button type="button" class="btn btn-success btn-sm" data-action="devolver-todos" data-prestamo="' + esc(p.id) + '">' + icon('undo') + 'Devolver todo</button>'
            : '<button type="button" class="btn btn-success btn-sm" data-action="devolver" data-prestamo="' + esc(p.id) + '" data-notebook="' + esc(pendientesP[0].notebookId) + '">' + icon('undo') + 'Devolver</button>') +
          '<button type="button" class="btn btn-primary btn-sm" data-action="aviso" data-prestamo="' + esc(p.id) + '">' + icon('mail') + 'Aviso</button>' +
          '</div></td></tr>';
      }).join('') + '</tbody></table></div>' :
      emptyState('check-circle', 'No hay préstamos pendientes', 'Todos los equipos retirados fueron devueltos o no coinciden con los filtros.');

    html += '<div class="card"><div class="toolbar">' +
      '<form data-form="filtro-pendientes" class="toolbar" style="padding:0;border:0;background:none;flex:1;flex-wrap:wrap">' +
      '<div class="search-box">' + icon('search') + '<input class="input" name="q" value="' + esc(f.q) + '" placeholder="Buscar docente, curso o notebook…" autocomplete="off"></div>' +
      '<div class="field" style="min-width:170px"><select class="select" name="estado">' +
      '<option value="todos"' + (f.estado === 'todos' ? ' selected' : '') + '>Todos</option>' +
      '<option value="hoy"' + (f.estado === 'hoy' ? ' selected' : '') + '>Retirados hoy</option>' +
      '<option value="atrasados"' + (f.estado === 'atrasados' ? ' selected' : '') + '>Con demora</option>' +
      '</select></div>' +
      '<button type="submit" class="btn btn-dark btn-sm">' + icon('filter') + 'Filtrar</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-action="limpiar-pendientes">Limpiar</button>' +
      '</form></div>' + tabla + '</div>';

    return html;
  }

  function listaAvisos(p) {
    var avisos = (p.avisos || []).slice().sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); });
    if (!avisos.length) return '<p class="text-muted" style="font-size:12.5px">Todavía no se registraron avisos para este préstamo.</p>';
    return '<div class="aviso-list">' + avisos.map(function (a) {
      var etiqueta = a.estado === 'enviado' ? '<span class="badge badge-ok">Enviado</span>' :
        (a.estado === 'preparado' ? '<span class="badge badge-warn">Preparado (no enviado)</span>' : '<span class="badge badge-danger">Fallido</span>');
      var metodo = metodoAviso(a.metodo);
      return '<div class="aviso-item">' + icon('mail') + '<span>' + esc(fmtFechaHora(a.fecha)) + '</span>' +
        '<span class="aviso-date">' + esc(metodo) + ' · ' + esc(a.email || '') + '</span>' + etiqueta + '</div>';
    }).join('') + '</div>';
  }

  function abrirDetallePrestamo(prestamoId) {
    var p = DB.prestamos.find(function (x) { return x.id === prestamoId; });
    if (!p) { toast('No se encontró el préstamo.', 'error'); return; }
    var pendientesP = p.items.filter(function (i) { return !i.devuelta; });

    var filas = p.items.map(function (it) {
      return '<tr><td class="cell-mono">' + esc(it.notebookId) + fotosItemHtml(it) + '</td>' +
        '<td>' + esc(nombreCarro(it.carro || p.carro)) + '</td>' +
        '<td>' + badgeItem(it) + '</td>' +
        '<td>' + (it.devuelta ? (esc(fmtFecha(it.fechaDevolucion)) + ' · ' + esc(fmtHora(it.fechaDevolucion))) : '<span class="text-muted">—</span>') + '</td>' +
        '<td><div class="cell-actions">' + (it.devuelta ? '' :
          '<button type="button" class="btn btn-success btn-sm" data-action="devolver" data-prestamo="' + esc(p.id) + '" data-notebook="' + esc(it.notebookId) + '">' + icon('undo') + 'Devolver</button>') +
        '</div></td></tr>';
    }).join('');

    var body = '<div class="detail-grid" style="padding:0">' +
      '<div class="detail-item span-2"><span class="detail-label">Docente</span><span class="detail-value">' + esc(p.docenteNombre) + '</span><span class="field-hint">' + esc(p.docenteEmail || '') + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Curso</span><span class="detail-value">' + esc(p.curso) + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Carro</span><span class="detail-value">' + esc(etiquetaCarros(p)) + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Fecha del préstamo</span><span class="detail-value">' + esc(fmtFechaHora(p.fechaPrestamo)) + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Estado</span><span class="detail-value">' + (pendientesP.length ? '<span class="badge badge-warn">' + pendientesP.length + ' pendiente' + (pendientesP.length > 1 ? 's' : '') + '</span>' : '<span class="badge badge-ok">Devuelto</span>') + '</span></div>' +
      (p.observaciones ? '<div class="detail-item span-3"><span class="detail-label">Observaciones</span><span class="detail-value">' + esc(p.observaciones) + '</span></div>' : '') +
      '</div>' +
      '<div><div class="form-section-title" style="margin-bottom:6px">Equipos del préstamo</div>' +
      '<div class="table-wrap" style="border:1px solid var(--borde);border-radius:8px"><table class="table"><thead><tr><th>Notebook / daño</th><th>Carro</th><th>Estado</th><th>Devolución</th><th></th></tr></thead><tbody>' + filas + '</tbody></table></div></div>' +
      '<div><div class="form-section-title" style="margin-bottom:6px">Avisos registrados</div>' + listaAvisos(p) + '</div>' +
      '<div><div class="form-section-title" style="margin-bottom:6px">Auditoría del préstamo</div>' + listaAuditoriaPrestamo(p.id) + '</div>';

    openModal({
      title: 'Detalle del préstamo',
      subtitle: 'Préstamo ' + p.id + ' · ' + fmtFechaHora(p.fechaPrestamo) + (p.esPrueba ? ' · Registro de demostración' : ''),
      size: 'lg',
      icono: 'book',
      body: body,
      footer: '<button type="button" class="btn btn-ghost" data-close-modal>Cerrar</button>' +
        '<button type="button" class="btn btn-outline" data-action="comprobante" data-prestamo="' + esc(p.id) + '">' + icon('clipboard') + 'Comprobante</button>' +
        (pendientesP.length ? '<button type="button" class="btn btn-outline" data-action="editar-prestamo-activo" data-prestamo="' + esc(p.id) + '">' + icon('edit') + 'Editar préstamo</button>' : '') +
        (pendientesP.length ? '<button type="button" class="btn btn-outline" data-action="aviso" data-prestamo="' + esc(p.id) + '">' + icon('mail') + 'Preparar aviso</button>' : '') +
        (pendientesP.length > 1 ? '<button type="button" class="btn btn-success" data-action="devolver-todos" data-prestamo="' + esc(p.id) + '">' + icon('undo') + 'Devolver todos</button>' : '')
    });
  }

  /* =======================================================================
     AVISOS POR CORREO
     ======================================================================= */

  function datosPlantilla(p, extra) {
    var pendientesP = p ? p.items.filter(function (i) { return !i.devuelta; }) : [];
    var ids = pendientesP.map(function (i) { return i.notebookId; });
    var fechaTxt = p ? (diasDesde(p.fechaPrestamo) === 0 ? 'el día de hoy' : 'el día ' + fmtFecha(p.fechaPrestamo)) : '';
    var carros = p ? carrosDePrestamo(p).map(function (c) { return nombreCarro(c); }).join(', ') : '';
    var base = {
      docente: p ? p.docenteNombre : '',
      docente_nombre: p ? p.docenteNombre : '',
      docente_email: p ? (p.docenteEmail || '') : '',
      curso: p ? p.curso : '',
      notebooks: ids.join(', '),
      equipos: ids.join(', '),
      cantidad: String(ids.length),
      plural: ids.length === 1 ? '' : 's',
      carros: carros,
      fecha_prestamo: p ? fmtFechaHora(p.fechaPrestamo) : '',
      fecha_texto: fechaTxt,
      dias: p ? String(diasDesde(p.fechaPrestamo)) : '0',
      id_prestamo: p ? p.id : '',
      institucion: DB.config.institucion.nombre,
      area: DB.config.institucion.area,
      fecha_actual: fmtFechaHora(new Date())
    };
    if (p && p.comprobante && p.comprobante.fecha) base.fecha_firma = fmtFechaHora(p.comprobante.fecha);
    if (extra) Object.keys(extra).forEach(function (k) { base[k] = extra[k]; });
    return base;
  }

  function aplicarPlantilla(texto, datos) {
    return String(texto || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, function (todo, clave) {
      return Object.prototype.hasOwnProperty.call(datos, clave) ? String(datos[clave]) : todo;
    });
  }

  function asuntoAviso(p) {
    var plantilla = (DB.config.email && DB.config.email.plantillaAsunto) || PLANTILLA_ASUNTO;
    return aplicarPlantilla(plantilla, datosPlantilla(p));
  }

  function cuerpoAviso(p) {
    var plantilla = (DB.config.email && DB.config.email.plantillaCuerpo) || PLANTILLA_CUERPO;
    return aplicarPlantilla(plantilla, datosPlantilla(p));
  }

  function abrirEnClienteCorreo(destinatario, asunto, cuerpo) {
    var url = 'mailto:' + String(destinatario || '') +
      '?subject=' + encodeURIComponent(String(asunto || '')) +
      '&body=' + encodeURIComponent(String(cuerpo || ''));
    var enlace = document.createElement('a');
    enlace.href = url;
    enlace.style.display = 'none';
    document.body.appendChild(enlace);
    enlace.click();
    setTimeout(function () {
      if (enlace.parentNode) enlace.parentNode.removeChild(enlace);
    }, 0);
    return url;
  }

  function copiarTextoSinAPI(texto) {
    var area = document.createElement('textarea');
    area.value = texto;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    if (area.parentNode) area.parentNode.removeChild(area);
    return ok;
  }

  function copiarTexto(texto) {
    var contenido = String(texto == null ? '' : texto);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(contenido).then(function () {
        return true;
      }).catch(function () {
        return copiarTextoSinAPI(contenido);
      });
    }
    return Promise.resolve(copiarTextoSinAPI(contenido));
  }

  function abrirAviso(prestamoId) {
    var p = DB.prestamos.find(function (x) { return x.id === prestamoId; });
    if (!p) { toast('No se encontró el préstamo.', 'error'); return; }
    if (!p.items.some(function (i) { return !i.devuelta; })) {
      toast('Este préstamo ya no tiene equipos pendientes de devolución.', 'warning');
      return;
    }
    if (!p.docenteEmail) {
      toast('El docente no tiene un correo electrónico registrado.', 'warning');
      return;
    }

    var asunto = asuntoAviso(p);
    var cuerpo = cuerpoAviso(p);

    var body = '<div class="email-preview"><div class="email-preview-head">' +
      '<div class="email-field-row"><span>Para</span><strong>' + esc(p.docenteEmail) + '</strong></div>' +
      '<div class="email-field-row"><span>Docente</span><strong>' + esc(p.docenteNombre) + '</strong></div>' +
      '<div class="email-field-row"><span>Notebooks</span><strong class="mono" style="font-size:12px">' + esc(p.items.filter(function (i) { return !i.devuelta; }).map(function (i) { return i.notebookId; }).join(', ')) + '</strong></div>' +
      '</div>' +
      '<div style="padding:14px 16px;display:flex;flex-direction:column;gap:12px">' +
      '<div class="field"><label for="aviso-asunto">Asunto</label><input id="aviso-asunto" class="input" value="' + esc(asunto) + '"></div>' +
      '<div class="field"><label for="aviso-cuerpo">Mensaje</label><textarea id="aviso-cuerpo" class="textarea" rows="11" style="min-height:230px">' + esc(cuerpo) + '</textarea></div>' +
      '</div></div>' +
      '<div class="email-status ok">' + icon('mail') +
      '<div><strong>Se abrirá tu aplicación de correo con este mensaje ya escrito.</strong> Revisalo y envialo desde Outlook o desde la aplicación que tengas configurada. El aviso quedará registrado como <strong>preparado</strong>.</div></div>' +
      '<div id="aviso-feedback"></div>';

    openModal({
      title: 'Aviso por correo electrónico',
      subtitle: 'El correo se abre en tu aplicación con el destinatario, el asunto y el mensaje listos.',
      size: 'lg',
      icono: 'mail',
      body: body,
      footer: '<button type="button" class="btn btn-ghost" data-close-modal>Cancelar</button>' +
        '<button type="button" class="btn btn-outline" data-action="aviso-copiar" data-prestamo="' + esc(p.id) + '">' + icon('clipboard') + 'Copiar mensaje</button>' +
        '<button type="button" class="btn btn-primary" data-action="aviso-mailto" data-prestamo="' + esc(p.id) + '">' + icon('mail') + 'Abrir en mi correo</button>'
    });
  }

  function leerAvisoDesdeModal(boton) {
    var ov = boton.closest('.modal-overlay');
    var asunto = ov ? $('#aviso-asunto', ov) : null;
    var cuerpo = ov ? $('#aviso-cuerpo', ov) : null;
    return {
      overlay: ov,
      asunto: asunto ? asunto.value.trim() : '',
      cuerpo: cuerpo ? cuerpo.value : '',
      feedback: ov ? $('#aviso-feedback', ov) : null
    };
  }

  function mostrarFeedbackAviso(contenedor, tipo, mensaje) {
    if (!contenedor) return;
    contenedor.innerHTML = '<div class="email-status ' + tipo + '">' + icon(tipo === 'error' ? 'alert' : 'info') + '<div>' + esc(mensaje) + '</div></div>';
  }

  function accionAvisoCopiar(boton) {
    var datos = leerAvisoDesdeModal(boton);
    if (!datos.asunto || !datos.cuerpo.trim()) {
      mostrarFeedbackAviso(datos.feedback, 'error', 'Completá el asunto y el mensaje antes de copiar.');
      return;
    }
    var texto = 'Asunto: ' + datos.asunto + '\n\n' + datos.cuerpo;
    copiarTexto(texto).then(function (ok) {
      if (ok) {
        mostrarFeedbackAviso(datos.feedback, 'ok', 'Mensaje copiado. Ya podés pegarlo en tu aplicación de correo.');
        toast('El mensaje fue copiado al portapapeles.', 'success', 'Mensaje copiado');
      } else {
        mostrarFeedbackAviso(datos.feedback, 'error', 'No se pudo copiar automáticamente. Seleccioná el texto y copialo manualmente.');
      }
    });
  }

  function accionAvisoMailto(boton) {
    var prestamoId = boton.dataset.prestamo;
    var p = DB.prestamos.find(function (x) { return x.id === prestamoId; });
    if (!p) { toast('No se encontró el préstamo.', 'error'); return; }
    if (!p.items.some(function (i) { return !i.devuelta; })) { toast('El préstamo ya fue devuelto.', 'warning'); return; }
    var datos = leerAvisoDesdeModal(boton);
    if (!datos.asunto || !datos.cuerpo.trim()) { mostrarFeedbackAviso(datos.feedback, 'error', 'Completá el asunto y el mensaje antes de abrir el correo.'); return; }
    if (!emailValido(p.docenteEmail)) { mostrarFeedbackAviso(datos.feedback, 'error', 'El correo del docente no es válido.'); return; }
    registrarAviso(p, datos.asunto, datos.cuerpo, 'mailto', 'preparado');
    cerrarTodosLosModales();
    renderRoute();
    abrirEnClienteCorreo(p.docenteEmail, datos.asunto, datos.cuerpo);
    toast('Se abrió tu aplicación de correo con el aviso preparado. Envialo desde allí.', 'info', 'Correo preparado');
  }

  /* =======================================================================
     VISTA: CARROS Y NOTEBOOKS
     ======================================================================= */

  function renderCarros() {
    if (SESION.rol !== 'admin') return renderInicio();
    if (UI.carros.abierto) return renderCarroDetalle(UI.carros.abierto);

    var inv = inventario();
    var busqueda = UI.carros.busqueda;

    var html = pageHead('Carros y notebooks', 'Inventario completo del taller: ' + inv.total + ' equipos distribuidos en ' + listaCarros().length + ' carros.',
      '<button type="button" class="btn btn-outline" data-action="reporte-inventario-pdf">' + icon('download') + 'PDF</button>' +
      '<button type="button" class="btn btn-outline" data-action="reporte-inventario-csv">' + icon('download') + 'CSV</button>' +
      '<button type="button" class="btn btn-primary" data-action="carro-nuevo">' + icon('plus') + 'Nuevo carro</button>');

    html += '<div class="card"><div class="toolbar">' +
      '<form data-form="buscar-notebook" class="toolbar" style="padding:0;border:0;background:none;flex:1;flex-wrap:wrap">' +
      '<div class="search-box" style="max-width:420px">' + icon('search') +
      '<input class="input" name="q" value="' + esc(busqueda) + '" placeholder="Buscar notebook en todo el inventario (ej.: C12-NB03)…" autocomplete="off"></div>' +
      '<button type="submit" class="btn btn-dark btn-sm">' + icon('search') + 'Buscar</button>' +
      (busqueda ? '<button type="button" class="btn btn-ghost btn-sm" data-action="limpiar-busqueda-notebook">Limpiar búsqueda</button>' : '') +
      '</form></div>';

    if (busqueda) {
      var resultados = buscarNotebooks(busqueda);
      html += '<div class="search-results-note">' + icon('search') +
        '<span>Resultados para <strong>"' + esc(busqueda) + '"</strong>: ' + resultados.length + ' ' + esc(plural(resultados.length, 'equipo encontrado', 'equipos encontrados')) + '.</span>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="limpiar-busqueda-notebook">Limpiar</button></div>';
      if (resultados.length) {
        html += '<div class="table-wrap"><table class="table"><thead><tr><th>Notebook</th><th>Carro</th><th>Estado</th><th>Docente actual</th><th style="text-align:right">Acciones</th></tr></thead><tbody>' +
          resultados.slice(0, 80).map(function (nb) {
            var info = infoActualNotebook(nb);
            return '<tr><td class="cell-mono">' + esc(nb.id) + '</td><td>' + esc(nombreCarro(nb.carro)) + '</td>' +
              '<td>' + (nb.estado === 'prestada' ? '<span class="badge badge-danger">Prestada</span>' : '<span class="badge badge-ok">Disponible</span>') + '</td>' +
              '<td>' + (info ? '<div class="cell-main">' + esc(info.docente) + '</div><div class="cell-sub">' + esc(info.curso) + '</div>' : '<span class="text-muted">—</span>') + '</td>' +
              '<td><div class="cell-actions">' +
              '<button type="button" class="btn btn-outline btn-sm" data-action="historial-notebook" data-id="' + esc(nb.id) + '">' + icon('history') + 'Historial</button>' +
              '<button type="button" class="btn btn-ghost btn-sm" data-action="abrir-carro" data-carro="' + nb.carro + '">Ver carro' + icon('chevron-right') + '</button>' +
              '</div></td></tr>';
          }).join('') + '</tbody></table></div>';
        if (resultados.length > 80) {
          html += '<div style="padding:12px 18px;font-size:12px;color:var(--muted)">Se muestran los primeros 80 resultados. Afiná la búsqueda para ver menos equipos.</div>';
        }
      } else {
        html += emptyState('search', 'Sin resultados', 'No se encontró ninguna notebook con ese identificador. Probá con el formato C1-NB01.');
      }
    }

    var tarjetas = '';
    listaCarros().forEach(function (carro) {
      var nbs = notebooksDeCarro(carro.id);
      var disp = nbs.filter(function (n) { return n.estado === 'disponible'; }).length;
      var pre = nbs.length - disp;
      var porcentaje = nbs.length ? Math.round((pre / nbs.length) * 100) : 0;
      tarjetas += '<div class="carro-card-wrap">' +
        '<button type="button" class="carro-card' + (nbs.length ? '' : ' carro-card-empty') + '" data-action="abrir-carro" data-carro="' + carro.id + '">' +
        '<div class="carro-card-head"><span class="carro-name">' + esc(carro.nombre) + '</span>' +
        '<span class="carro-total">' + nbs.length + ' equipos</span></div>' +
        '<div class="carro-metrics"><span class="ok"><strong>' + disp + '</strong> disp.</span><span class="red"><strong>' + pre + '</strong> prest.</span></div>' +
        '<div class="carro-bar"><div class="carro-bar-fill" style="width:' + porcentaje + '%"></div></div>' +
        '<span class="carro-arrow">' + icon('chevron-right') + '</span>' +
        '</button>' +
        '<div class="carro-card-tools">' +
        '<button type="button" class="icon-btn" data-action="carro-editar" data-carro="' + carro.id + '" title="Renombrar carro" aria-label="Renombrar carro">' + icon('edit') + '</button>' +
        '<button type="button" class="icon-btn" data-action="carro-eliminar" data-carro="' + carro.id + '" title="Eliminar carro" aria-label="Eliminar carro">' + icon('trash') + '</button>' +
        '</div></div>';
    });

    html += '<div class="form-note info" style="margin:16px 18px 0">' + icon('info') +
      '<div>Podés <strong>crear, renombrar y eliminar carros</strong>. Para eliminar un carro primero tiene que estar vacío; usá <strong>Mover notebooks</strong> dentro del carro para trasladar equipos disponibles a otro carro.</div></div>' +
      '<div class="carro-grid">' + tarjetas + '</div></div>';

    return html;
  }

  function buscarNotebooks(texto) {
    var q = normalizar(texto);
    return DB.notebooks.filter(function (nb) {
      if (!q) return true;
      var info = infoActualNotebook(nb);
      var campos = [nb.id, 'carro ' + nb.carro, info ? info.docente : '', info ? info.curso : ''].join(' ');
      return normalizar(campos).includes(q);
    }).sort(function (a, b) {
      return a.carro - b.carro || a.numero - b.numero;
    });
  }

  function infoActualNotebook(nb) {
    if (nb.estado !== 'prestada' || !nb.prestamoActivo) return null;
    var p = DB.prestamos.find(function (x) { return x.id === nb.prestamoActivo; });
    if (!p) return null;
    return { docente: p.docenteNombre, curso: p.curso, prestamo: p };
  }

  function renderCarroDetalle(carro) {
    carro = Number(carro);
    var infoCarro = getCarro(carro);
    if (!infoCarro) {
      UI.carros.abierto = null;
      return renderCarros();
    }
    var nombre = infoCarro.nombre;
    var nbs = notebooksDeCarro(carro).sort(function (a, b) { return a.numero - b.numero; });
    var disp = nbs.filter(function (n) { return n.estado === 'disponible'; }).length;
    var pre = nbs.length - disp;
    var pendientes = nbs.filter(function (n) { return n.estado === 'prestada'; });
    var filtro = UI.carros.filtro;
    var visibles = nbs.filter(function (n) {
      if (filtro === 'disponibles') return n.estado === 'disponible';
      if (filtro === 'prestadas') return n.estado === 'prestada';
      return true;
    });

    var html = '<div class="page-head"><div>' +
      '<div class="breadcrumb"><button type="button" data-action="volver-carros">' + icon('back') + 'Carros y notebooks</button>' + icon('chevron-right') + '<span>' + esc(nombre) + '</span></div>' +
      '<h1>' + esc(nombre) + '</h1><p>' + nbs.length + ' notebooks · ' + disp + ' disponibles · ' + pre + ' prestadas.</p></div>' +
      '<div class="page-actions">' +
      (pendientes.length ? '<button type="button" class="btn btn-success" data-action="devolver-carro" data-carro="' + carro + '">' + icon('undo') + (pendientes.length === nbs.length ? 'Devolver carro completo' : 'Devolver ' + pendientes.length + ' equipos') + '</button>' : '') +
      '<button type="button" class="btn btn-outline" data-action="carro-editar" data-carro="' + carro + '">' + icon('edit') + 'Editar carro</button>' +
      '<button type="button" class="btn btn-outline" data-action="mover-notebooks" data-carro="' + carro + '">' + icon('arrow-up') + 'Mover notebooks</button>' +
      '<button type="button" class="btn btn-danger-soft" data-action="carro-eliminar" data-carro="' + carro + '">' + icon('trash') + 'Eliminar carro</button>' +
      '<button type="button" class="btn btn-primary" data-action="agregar-notebook" data-carro="' + carro + '">' + icon('plus') + 'Agregar notebook</button>' +
      '</div></div>';

    var filas = visibles.map(function (nb) {
      var info = infoActualNotebook(nb);
      return '<tr data-search="' + esc(normalizar(nb.id + ' ' + (info ? info.docente + ' ' + info.curso : ''))) + '">' +
        '<td class="cell-mono">' + esc(nb.id) +
        ((nb.nombre || nb.serie || nb.modelo)
          ? '<div class="cell-sub" style="font-family:inherit">' + esc([nb.nombre, nb.modelo, nb.serie ? 'Serie ' + nb.serie : ''].filter(Boolean).join(' · ')) + '</div>'
          : '') + '</td>' +
        '<td>' + (nb.estado === 'prestada' ? '<span class="badge badge-danger">' + icon('clock') + 'Prestada</span>' : '<span class="badge badge-ok">' + icon('check') + 'Disponible</span>') +
        (tieneDanoPendiente(nb.id) ? ' <span class="badge badge-danger">' + icon('alert') + 'Daño pendiente</span>' : '') + '</td>' +
        '<td>' + (info ? '<div class="cell-main">' + esc(info.docente) + '</div><div class="cell-sub">' + esc(info.curso) + ' · ' + esc(fmtFechaHora(info.prestamo.fechaPrestamo)) + '</div>' : '<span class="text-muted">—</span>') + '</td>' +
        '<td><div class="cell-actions">' +
        '<button type="button" class="btn btn-outline btn-sm" data-action="historial-notebook" data-id="' + esc(nb.id) + '">' + icon('history') + 'Historial</button>' +
        '<button type="button" class="btn btn-outline btn-sm" data-action="editar-notebook" data-id="' + esc(nb.id) + '">' + icon('edit') + 'Editar</button>' +
        '<button type="button" class="btn btn-danger-soft btn-sm" data-action="eliminar-notebook" data-id="' + esc(nb.id) + '"' + (nb.estado === 'prestada' ? ' disabled title="No se puede eliminar un equipo prestado"' : '') + '>' + icon('trash') + 'Eliminar</button>' +
        '</div></td></tr>';
    }).join('');

    html += '<div class="card">' +
      '<div class="carro-detail-head">' +
      '<div class="carro-detail-title"><div class="cd-icon">' + icon('laptop') + '</div>' +
      '<div><h2>Notebooks de ' + esc(nombre) + '</h2><p>Consultá el estado y el docente que tiene cada equipo.</p></div></div>' +
      '<div class="stats-strip">' +
      '<span class="stat-pill">' + icon('laptop') + 'Total <strong>' + nbs.length + '</strong></span>' +
      '<span class="stat-pill ok">' + icon('check') + 'Disponibles <strong>' + disp + '</strong></span>' +
      '<span class="stat-pill red">' + icon('clock') + 'Prestadas <strong>' + pre + '</strong></span>' +
      '</div></div>' +
      '<div class="toolbar">' +
      '<div class="search-box">' + icon('search') + '<input id="buscar-carro" class="input" placeholder="Buscar notebook o docente…" autocomplete="off"></div>' +
      '<div class="segmented">' +
      '<button type="button" class="' + (filtro === 'todas' ? 'active' : '') + '" data-action="filtro-carro" data-filtro="todas">Todas</button>' +
      '<button type="button" class="' + (filtro === 'disponibles' ? 'active' : '') + '" data-action="filtro-carro" data-filtro="disponibles">Disponibles</button>' +
      '<button type="button" class="' + (filtro === 'prestadas' ? 'active' : '') + '" data-action="filtro-carro" data-filtro="prestadas">Prestadas</button>' +
      '</div>' +
      '<span class="results-count" id="carro-results-count">' + visibles.length + ' de ' + nbs.length + '</span>' +
      '</div>' +
      '<div class="table-wrap"><table class="table" id="tabla-carro"><thead><tr>' +
      '<th>Notebook</th><th>Estado</th><th>Docente actual</th><th style="text-align:right">Acciones</th>' +
      '</tr></thead><tbody>' +
      filas +
      '<tr id="carro-filtro-vacio" class="' + (visibles.length ? 'hidden' : '') + '"><td colspan="4" style="text-align:center;padding:28px;color:var(--muted)">' +
      (nbs.length ? 'No hay notebooks que coincidan con la búsqueda o el filtro.' : 'Este carro todavía no tiene notebooks.') +
      '</td></tr>' +
      '</tbody></table></div>' +
      '<div class="pagination" style="justify-content:flex-start"><span class="pagination-info">' + icon('info') + ' Los equipos prestados no pueden eliminarse hasta registrar su devolución.</span></div>' +
      '</div>';

    return html;
  }

  function agregarNotebook(carro, boton) {
    carro = Number(carro);
    var nbs = notebooksDeCarro(carro);
    var maximo = nbs.reduce(function (max, n) { return Math.max(max, n.numero || 0); }, 0);
    var siguiente = maximo + 1;
    if (siguiente > 99) {
      toast('Este carro alcanzó el máximo de 99 identificadores disponibles.', 'error');
      return;
    }
    var nuevoId = 'C' + carro + '-NB' + pad2(siguiente);
    confirmDialog({
      title: 'Agregar notebook',
      subtitle: 'Se incorporará un nuevo equipo al inventario.',
      icono: 'plus',
      tono: 'info',
      confirmText: 'Agregar equipo',
      message: '¿Confirmás la incorporación de una nueva notebook al ' + esc(nombreCarro(carro)) + '?',
      details: '<ul><li><strong>Identificador:</strong> ' + nuevoId + '</li><li><strong>Carro:</strong> ' + esc(nombreCarro(carro)) + '</li><li><strong>Estado inicial:</strong> Disponible</li></ul>'
    }).then(function (ok) {
      if (!ok) return;
      DB.notebooks.push({ id: nuevoId, carro: carro, numero: siguiente, estado: 'disponible', prestamoActivo: null });
      guardarDB();
      toast('Se agregó la notebook ' + nuevoId + '.', 'success');
      renderRoute();
      actualizarChrome();
    });
  }

  function eliminarNotebook(id) {
    var nb = getNotebook(id);
    if (!nb) { toast('La notebook no existe.', 'error'); return; }
    if (nb.estado === 'prestada') {
      toast('No se puede eliminar una notebook que está prestada.', 'warning');
      return;
    }
    confirmDialog({
      title: 'Eliminar notebook',
      subtitle: 'Esta acción no se puede deshacer.',
      icono: 'trash',
      danger: true,
      confirmText: 'Eliminar notebook',
      message: '¿Estás seguro de que querés eliminar la notebook <strong>' + esc(id) + '</strong> del inventario?',
      details: '<ul><li>El equipo se quitará del ' + esc(nombreCarro(nb.carro)) + '.</li><li>Los registros históricos de préstamos se conservan.</li></ul>',
      secondWarning: {
        title: 'Última advertencia',
        message: 'La notebook <strong>' + esc(id) + '</strong> se eliminará de forma permanente. ¿Querés continuar?',
        confirmText: 'Sí, eliminar definitivamente'
      }
    }).then(function (ok) {
      if (!ok) return;
      DB.notebooks = DB.notebooks.filter(function (n) { return n.id !== id; });
      guardarDB();
      toast('Notebook ' + id + ' eliminada del inventario.', 'success');
      renderRoute();
      actualizarChrome();
    });
  }

  function abrirEditarNotebook(id) {
    var nb = getNotebook(id);
    if (!nb) { toast('La notebook no existe.', 'error'); return; }
    var ov = openModal({
      title: 'Editar ' + nb.id,
      subtitle: 'Datos generales del equipo. El código de inventario no cambia.',
      size: 'md',
      icono: 'laptop',
      body: '<form data-form="notebook-editar" class="form-stack" novalidate>' +
        '<input type="hidden" name="id" value="' + esc(nb.id) + '">' +
        '<div class="form-grid">' +
        '<div class="field span-2"><label for="nb-nombre">Nombre visible</label>' +
        '<input id="nb-nombre" class="input" name="nombre" maxlength="255" value="' + esc(nb.nombre || '') + '" placeholder="Ej.: Notebook HP del aula 2"></div>' +
        '<div class="field"><label for="nb-serie">Código de serie</label>' +
        '<input id="nb-serie" class="input" name="serie" maxlength="191" value="' + esc(nb.serie || '') + '" placeholder="Número de serie del fabricante"></div>' +
        '<div class="field"><label for="nb-modelo">Marca y modelo</label>' +
        '<input id="nb-modelo" class="input" name="modelo" maxlength="191" value="' + esc(nb.modelo || '') + '" placeholder="Ej.: Lenovo 100e"></div>' +
        '<div class="field span-2"><label for="nb-notas">Notas</label>' +
        '<textarea id="nb-notas" class="textarea" name="notas" rows="3" placeholder="Observaciones del equipo, accesorios, etc.">' + esc(nb.notas || '') + '</textarea></div>' +
        '</div>' +
        '<div class="form-note info">' + icon('info') + '<div>Código de inventario: <strong>' + esc(nb.id) + '</strong> · ' +
        esc(nombreCarro(nb.carro)) + ' · equipo ' + esc(String(nb.numero)) + '. Para moverlo de carro usá <strong>Mover notebooks</strong>.</div></div>' +
        '</form>',
      footer: '<button type="button" class="btn btn-ghost" data-close-modal>Cancelar</button>' +
        '<button type="button" class="btn btn-primary" data-action="guardar-notebook" data-id="' + esc(nb.id) + '">' +
        icon('save') + 'Guardar</button>'
    });
    return ov;
  }

  function guardarEdicionNotebook(boton) {
    var ov = boton.closest('.modal-overlay');
    var nb = getNotebook(boton.dataset.id);
    if (!ov || !nb) { toast('La notebook no existe.', 'error'); return; }
    var form = ov.querySelector('form[data-form="notebook-editar"]');
    nb.nombre = String(form.nombre.value || '').trim();
    nb.serie = String(form.serie.value || '').trim();
    nb.modelo = String(form.modelo.value || '').trim();
    nb.notas = String(form.notas.value || '').trim();
    registrarAuditoria('Notebook editada', nb.id + ' · ' + ([nb.nombre, nb.modelo, nb.serie ? 'Serie ' + nb.serie : ''].filter(Boolean).join(' · ') || 'sin datos generales'));
    guardarDB();
    cerrarOverlay(ov);
    toast('Los datos de ' + nb.id + ' se actualizaron.', 'success');
    renderRoute();
  }

  function abrirFormCarro(id) {
    var carro = id ? getCarro(id) : null;
    var siguiente = listaCarros().reduce(function (max, c) { return Math.max(max, c.id); }, 0) + 1;
    var body = '<form id="carro-form" data-form="carro-form" novalidate>' +
      '<input type="hidden" name="id" value="' + esc(carro ? carro.id : '') + '">' +
      '<div class="field"><label for="carro-nombre">Nombre del carro <span class="req">*</span></label>' +
      '<input id="carro-nombre" class="input" name="nombre" value="' + esc(carro ? carro.nombre : ('Carro ' + siguiente)) + '" placeholder="Ej.: Carro 32 o Carro de 2° piso" autocomplete="off">' +
      '<p class="field-hint">Los identificadores de las notebooks (C' + (carro ? carro.id : siguiente) + '-NB01) se mantienen según el número interno del carro.</p></div>' +
      '<div class="form-error-box hidden" id="carro-form-error"></div>' +
      '</form>';
    openModal({
      title: carro ? 'Editar carro' : 'Nuevo carro',
      subtitle: carro ? 'Cambiá el nombre visible del carro.' : 'Se creará un carro vacío listo para agregar notebooks.',
      size: 'sm',
      icono: carro ? 'edit' : 'grid',
      body: body,
      footer: '<button type="button" class="btn btn-ghost" data-close-modal>Cancelar</button>' +
        '<button type="submit" form="carro-form" class="btn btn-primary">' + icon('save') + (carro ? 'Guardar cambios' : 'Crear carro') + '</button>'
    });
  }

  function guardarCarro(form) {
    var id = Number(form.id.value) || 0;
    var nombre = String(form.nombre.value || '').trim();
    var caja = $('#carro-form-error', form);
    function fallar(msg) {
      if (caja) { caja.innerHTML = icon('alert') + '<span>' + esc(msg) + '</span>'; caja.classList.remove('hidden'); }
      else toast(msg, 'error');
    }
    if (nombre.length < 2) { fallar('Ingresá un nombre de carro válido.'); return; }
    var repetido = listaCarros().some(function (c) {
      return c.id !== id && normalizar(c.nombre) === normalizar(nombre);
    });
    if (repetido) { fallar('Ya existe un carro con ese nombre.'); return; }
    if (id) {
      var carro = getCarro(id);
      if (!carro) { fallar('El carro ya no existe.'); return; }
      carro.nombre = nombre;
      registrarAuditoria('Carro editado', 'Carro ' + id + ' renombrado a "' + nombre + '".');
      toast('Se actualizó el nombre del carro.', 'success');
    } else {
      var nuevoId = listaCarros().reduce(function (max, c) { return Math.max(max, c.id); }, 0) + 1;
      DB.carros.push({ id: nuevoId, nombre: nombre });
      UI.carros.abierto = null;
      registrarAuditoria('Carro creado', 'Se creó el carro ' + nuevoId + ' ("' + nombre + '").');
      toast('Se creó el ' + nombre + '.', 'success');
    }
    guardarDB();
    cerrarTodosLosModales();
    renderRoute();
    actualizarChrome();
  }

  function accionEliminarCarro(id) {
    var carro = getCarro(id);
    if (!carro) { toast('El carro no existe.', 'error'); return; }
    var nbs = notebooksDeCarro(id);
    if (nbs.length) {
      alertDialog({
        title: 'No se puede eliminar el carro',
        subtitle: 'Todavía tiene notebooks asignadas.',
        icono: 'ban',
        tono: 'danger',
        message: 'El <strong>' + esc(carro.nombre) + '</strong> tiene ' + nbs.length + ' ' + esc(plural(nbs.length, 'notebook', 'notebooks')) + '.',
        details: '<p>Para eliminarlo, primero mové los equipos disponibles a otro carro. Los equipos prestados deben devolverse antes de poder moverlos.</p>' +
          '<p style="margin-top:8px">Usá el botón <strong>Mover notebooks</strong> dentro del carro.</p>'
      });
      return;
    }
    confirmDialog({
      title: 'Eliminar carro',
      subtitle: 'Esta acción no se puede deshacer.',
      icono: 'trash',
      danger: true,
      confirmText: 'Eliminar carro',
      message: '¿Querés eliminar el <strong>' + esc(carro.nombre) + '</strong>?',
      details: '<ul><li>El carro está vacío.</li><li>Los registros históricos que mencionan este carro se conservan.</li></ul>',
      secondWarning: {
        title: 'Última advertencia',
        message: 'El carro se eliminará de forma permanente. ¿Continuar?',
        confirmText: 'Sí, eliminar carro'
      }
    }).then(function (ok) {
      if (!ok) return;
      DB.carros = DB.carros.filter(function (c) { return c.id !== Number(id); });
      if (UI.carros.abierto === Number(id)) UI.carros.abierto = null;
      registrarAuditoria('Carro eliminado', 'Se eliminó el carro ' + id + ' ("' + carro.nombre + '").');
      guardarDB();
      toast('El carro fue eliminado.', 'success');
      renderRoute();
      actualizarChrome();
    });
  }

  function abrirMoverNotebooks(carroId) {
    carroId = Number(carroId);
    var disponibles = notebooksDeCarro(carroId).filter(function (n) { return n.estado === 'disponible'; })
      .sort(function (a, b) { return a.numero - b.numero; });
    if (!disponibles.length) {
      toast('No hay notebooks disponibles para mover en este carro. Los equipos prestados deben devolverse primero.', 'warning');
      return;
    }
    var destinos = listaCarros().filter(function (c) { return c.id !== carroId; });
    if (!destinos.length) {
      toast('Necesitás al menos otro carro para mover equipos.', 'warning');
      return;
    }
    var body = '<form id="mover-form" data-form="mover-notebooks" data-carro="' + carroId + '" novalidate>' +
      '<div class="field"><label for="mover-destino">Carro de destino <span class="req">*</span></label>' +
      '<select id="mover-destino" class="select" name="destino">' + destinos.map(function (c) {
        return '<option value="' + c.id + '">' + esc(c.nombre) + '</option>';
      }).join('') + '</select>' +
      '<p class="field-hint">Los equipos seleccionados se renumerarán en el carro de destino y conservarán su historial.</p></div>' +
      '<div class="field"><label>Notebooks disponibles en ' + esc(nombreCarro(carroId)) + ' <span class="req">*</span></label>' +
      '<div class="form-note info" style="margin-bottom:4px">' + icon('info') + '<div>Seleccioná los equipos que querés mover. Solo se muestran los disponibles.</div></div>' +
      '<div class="move-list">' + disponibles.map(function (nb) {
        return '<label class="move-item"><input type="checkbox" name="nbmove" value="' + esc(nb.id) + '">' +
          '<span class="cell-mono">' + esc(nb.id) + '</span><span class="badge badge-ok">Disponible</span></label>';
      }).join('') + '</div></div>' +
      '<div class="form-error-box hidden" id="mover-form-error"></div>' +
      '</form>';
    openModal({
      title: 'Mover notebooks',
      subtitle: 'Trasladá equipos disponibles a otro carro.',
      size: 'md',
      icono: 'arrow-up',
      body: body,
      footer: '<button type="button" class="btn btn-ghost" data-close-modal>Cancelar</button>' +
        '<button type="button" class="btn btn-outline" data-action="mover-todos">Seleccionar todos</button>' +
        '<button type="submit" form="mover-form" class="btn btn-primary">' + icon('save') + 'Mover seleccionados</button>'
    });
  }

  function moverNotebook(nbId, destino) {
    destino = Number(destino);
    var nb = getNotebook(nbId);
    if (!nb) return { ok: false, error: 'La notebook no existe.' };
    if (nb.estado !== 'disponible') return { ok: false, error: 'La notebook está prestada.' };
    if (!getCarro(destino)) return { ok: false, error: 'El carro de destino no existe.' };
    if (Number(nb.carro) === destino) return { ok: false, error: 'La notebook ya está en ese carro.' };
    var destinoNbs = notebooksDeCarro(destino);
    var siguiente = destinoNbs.reduce(function (max, n) { return Math.max(max, Number(n.numero) || 0); }, 0) + 1;
    var nuevoId = 'C' + destino + '-NB' + pad2(siguiente);
    while (getNotebook(nuevoId)) {
      siguiente += 1;
      if (siguiente > 99) return { ok: false, error: 'El carro de destino alcanzó el máximo de 99 notebooks.' };
      nuevoId = 'C' + destino + '-NB' + pad2(siguiente);
    }
    var viejoId = nb.id;
    var viejoCarro = Number(nb.carro);
    nb.id = nuevoId;
    nb.carro = destino;
    nb.numero = siguiente;
    DB.prestamos.forEach(function (p) {
      (p.items || []).forEach(function (it) {
        if (it.notebookId === viejoId) {
          it.notebookId = nuevoId;
          it.carro = destino;
        }
      });
      (p.avisos || []).forEach(function (a) {
        if (Array.isArray(a.notebooks)) {
          a.notebooks = a.notebooks.map(function (id) { return id === viejoId ? nuevoId : id; });
        }
      });
    });
    registrarAuditoria('Notebook movida', viejoId + ' pasó de ' + nombreCarro(viejoCarro) + ' a ' + nombreCarro(destino) + ' (nuevo ID ' + nuevoId + ').');
    guardarDB();
    return { ok: true, viejoId: viejoId, nuevoId: nuevoId };
  }

  function moverNotebooks(form) {
    var destino = Number(form.destino.value);
    var origen = Number(form.dataset.carro);
    var ids = $$('input[name="nbmove"]:checked', form).map(function (x) { return x.value; });
    var caja = $('#mover-form-error', form);
    if (!ids.length) {
      if (caja) { caja.innerHTML = icon('alert') + '<span>Seleccioná al menos una notebook.</span>'; caja.classList.remove('hidden'); }
      return;
    }
    confirmDialog({
      title: 'Mover notebooks',
      subtitle: 'Los identificadores cambiarán según el carro de destino.',
      icono: 'arrow-up',
      tono: 'info',
      confirmText: 'Mover ' + ids.length + ' ' + plural(ids.length, 'equipo', 'equipos'),
      message: '¿Confirmás mover los equipos seleccionados de <strong>' + esc(nombreCarro(origen)) + '</strong> a <strong>' + esc(nombreCarro(destino)) + '</strong>?',
      details: '<ul><li><strong>Equipos:</strong> ' + esc(ids.slice(0, 6).join(', ')) + (ids.length > 6 ? ' +' + (ids.length - 6) : '') + '</li>' +
        '<li>Se les asignará un nuevo identificador en el carro de destino.</li><li>El historial se conserva y se actualiza al nuevo identificador.</li></ul>'
    }).then(function (ok) {
      if (!ok) return;
      var movidos = 0;
      var errores = [];
      ids.forEach(function (id) {
        var res = moverNotebook(id, destino);
        if (res.ok) movidos++;
        else errores.push(res.error);
      });
      cerrarTodosLosModales();
      if (movidos) toast('Se movieron ' + movidos + ' ' + plural(movidos, 'notebook', 'notebooks') + ' a ' + nombreCarro(destino) + '.', 'success');
      if (errores.length) toast(errores[0], 'warning');
      renderRoute();
      actualizarChrome();
    });
  }

  /* ------------------------- Historial de daños ------------------------- */

  var MAX_FOTO_DANO = 5 * 1024 * 1024;
  var MAX_FOTOS_DANO = 6;

  function htmlFotosDano(fotos) {
    fotos = Array.isArray(fotos) ? fotos.filter(function (f) { return urlFotoDano(f); }) : [];
    if (!fotos.length) return '<span class="dano-sin-fotos">' + icon('camera') + 'Sin fotos adjuntas</span>';
    return '<div class="dano-fotos">' + fotos.map(function (foto, i) {
      var url = urlFotoDano(foto);
      return '<button type="button" class="dano-foto" data-action="ver-foto-dano" data-url="' + esc(url) +
        '" data-alt="Foto del daño ' + (i + 1) + '" title="Ver foto ampliada">' +
        '<img src="' + esc(url) + '" alt="Foto del daño ' + (i + 1) + '" loading="lazy"></button>';
    }).join('') + '</div>';
  }

  function htmlAccionesDano(dano) {
    var estado = normalizar(dano.estado || 'pendiente').replace(/ /g, '_');
    var id = esc(dano.id);
    if (estado === 'anulado') return '';
    var botones = [];
    if (estado === 'reparado') {
      botones.push('<button type="button" class="btn btn-ghost btn-sm" data-action="estado-dano" data-id="' +
        id + '" data-estado="pendiente">' + icon('refresh') + 'Reabrir daño</button>');
    } else {
      if (estado !== 'en_reparacion') {
        botones.push('<button type="button" class="btn btn-outline btn-sm" data-action="estado-dano" data-id="' +
          id + '" data-estado="en_reparacion">' + icon('settings') + 'En reparación</button>');
      }
      botones.push('<button type="button" class="btn btn-success btn-sm" data-action="estado-dano" data-id="' +
        id + '" data-estado="reparado">' + icon('check') + 'Marcar reparado</button>');
    }
    botones.push('<button type="button" class="btn btn-ghost btn-sm" data-action="cambiar-responsable-dano" data-id="' +
      id + '">' + icon('users') + 'Cambiar responsable</button>');
    botones.push('<button type="button" class="btn btn-ghost btn-sm" data-action="editar-dano" data-id="' +
      id + '">' + icon('edit') + 'Corregir</button>');
    botones.push('<button type="button" class="btn btn-danger-soft btn-sm" data-action="anular-dano" data-id="' +
      id + '">' + icon('x') + 'Anular</button>');
    return '<div class="dano-actions">' + botones.join('') + '</div>';
  }

  function htmlDanoCard(dano, opciones) {
    opciones = opciones || {};
    var estado = normalizar(dano.estado || 'pendiente').replace(/ /g, '_');
    var anulado = estado === 'anulado';
    var categoria = String(dano.categoria || '').trim();
    var prestamo = dano.prestamoId ? DB.prestamos.find(function (p) { return p.id === dano.prestamoId; }) : null;
    var reportado = dano.reportadoPor || dano.reportadoPorUsuario || 'Administrador';
    var reparado = dano.reparadoEn ? fmtFechaHora(dano.reparadoEn) : '';
    var editado = dano.editadoEn ? fmtFechaHora(dano.editadoEn) : '';
    var anulacion = dano.anuladoEn ? fmtFechaHora(dano.anuladoEn) : '';
    return '<article class="dano-card dano-' + esc(estado) + '" data-dano-id="' + esc(dano.id) + '">' +
      '<div class="dano-head"><div class="dano-head-main">' +
      (opciones.mostrarNotebook ? '<span class="dano-nb">' + icon('laptop') + esc(dano.notebookId || dano.netbookId || 'Equipo') + '</span>' : '') +
      (categoria ? '<span class="badge badge-neutral">' + esc(etiquetaCategoriaDano(categoria)) + '</span>' : '<span class="badge badge-neutral">Sin categoría</span>') +
      '<span class="dano-date">' + icon('calendar') + esc(fmtFechaHora(dano.reportadoEn)) + '</span>' +
      '</div>' + badgeEstadoDano(estado) + '</div>' +
      '<p class="dano-desc">' + esc(dano.descripcion || '') + '</p>' +
      (anulado
        ? '<div class="dano-anulado-motivo">' + icon('x') + '<span>Anulado' + (anulacion ? ' el ' + esc(anulacion) : '') +
          '. Motivo: ' + esc(dano.motivoAnulacion || 'sin motivo') + '</span></div>'
        : '') +
      '<div class="dano-meta">' +
      '<span>Responsable <strong>' + esc(responsableDano(dano).nombre) + '</strong></span>' +
      '<span>Registrado por <strong>' + esc(reportado) + '</strong></span>' +
      (prestamo ? '<span>Préstamo <strong>' + esc(prestamo.id) + '</strong> · ' + esc(prestamo.docenteNombre) + ' · ' + esc(prestamo.curso) + '</span>'
        : '<span class="text-muted">Sin préstamo asociado</span>') +
      (reparado ? '<span class="dano-reparado">' + icon('check-circle') + 'Reparado el ' + esc(reparado) + '</span>' : '') +
      (editado ? '<span class="text-muted">Corregido el ' + esc(editado) + '</span>' : '') +
      '</div>' +
      htmlFotosDano(dano.fotos) +
      htmlAccionesDano(dano) +
      '</article>';
  }

  function htmlSelectResponsableDano(id, nombre, docenteSeleccionado) {
    var docentes = DB.docentes.slice().sort(function (a, b) {
      return (a.apellido || '').localeCompare(b.apellido || '', 'es');
    });
    return '<select id="' + id + '" class="input select" name="' + nombre + '">' +
      '<option value="">Administrador / taller (general)</option>' +
      docentes.map(function (d) {
        return '<option value="' + esc(d.id) + '"' + (d.id === docenteSeleccionado ? ' selected' : '') + '>' +
          esc(nombreDocente(d)) + (d.activo ? '' : ' (inactivo)') + '</option>';
      }).join('') + '</select>';
  }

  function htmlFormDano(notebookId) {
    var nb = getNotebook(notebookId);
    var activo = nb ? infoActualNotebook(nb) : null;
    var docenteActivo = activo && activo.prestamo ? activo.prestamo.docenteId : '';
    return '<details class="dano-form-box">' +
      '<summary>' + icon('plus-circle') + '<span>Registrar un daño en esta notebook</span>' +
      '<span class="dano-form-hint">Cada daño se guarda como un registro independiente.</span></summary>' +
      '<form data-form="dano-nuevo" class="form-stack" novalidate>' +
      '<input type="hidden" name="notebookId" value="' + esc(notebookId) + '">' +
      '<div class="form-grid">' +
      '<div class="field span-2"><label for="dano-responsable">Responsable del daño <span class="req">*</span></label>' +
      htmlSelectResponsableDano('dano-responsable', 'responsable', docenteActivo) +
      '<p class="field-hint">' + (activo
        ? 'La notebook está prestada: por defecto se asigna al docente del préstamo activo. Podés elegir otro docente o el administrador.'
        : 'Elegí el docente a cuyo cargo queda el daño, o el administrador / taller si no corresponde a un docente.') + '</p></div>' +
      '<div class="field"><label for="dano-categoria">Categoría <span class="text-muted" style="font-weight:400">(opcional)</span></label>' +
      '<select id="dano-categoria" class="input select" name="categoria">' +
      '<option value="">Sin categoría</option>' +
      Object.keys(CATEGORIAS_DANO).map(function (clave) {
        return '<option value="' + esc(clave) + '">' + esc(CATEGORIAS_DANO[clave]) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field span-2"><label for="dano-descripcion">Descripción del daño <span class="req">*</span></label>' +
      '<textarea id="dano-descripcion" class="textarea" name="descripcion" rows="3" maxlength="1000" ' +
      'placeholder="Ej.: la pantalla tiene una raya en el borde inferior y una tecla del teclado no responde."></textarea>' +
      '<p class="field-hint">Entre 10 y 1000 caracteres. La descripción no se puede modificar desde el historial.</p></div>' +
      '<div class="field span-2"><label for="dano-fotos">Fotos del daño <span class="text-muted" style="font-weight:400">(opcional)</span></label>' +
      '<input id="dano-fotos" class="input" type="file" accept="image/jpeg,image/png,image/webp" multiple data-dano-fotos>' +
      '<p class="field-hint">JPG, PNG o WEBP · máximo 5 MB por foto · hasta ' + MAX_FOTOS_DANO + ' fotos. Se guardan en el servidor con un nombre seguro.</p>' +
      '<div class="fotos-preview" id="dano-fotos-preview"></div>' +
      '<div class="modal-error hidden" id="dano-fotos-error"></div></div>' +
      '</div>' +
      '<div class="dano-form-foot"><span class="dano-form-note">' + icon('info') +
      'El registro queda en el historial de la notebook y en el perfil del responsable.</span>' +
      '<button type="submit" class="btn btn-primary">' + icon('save') + 'Guardar daño</button></div>' +
      '</form></details>';
  }

  function htmlHistorialNotebook(notebookId) {
    var registros = [];
    DB.prestamos.forEach(function (p) {
      p.items.forEach(function (it) {
        if (it.notebookId === notebookId) registros.push({ p: p, it: it });
      });
    });
    registros.sort(function (a, b) { return new Date(b.p.fechaPrestamo) - new Date(a.p.fechaPrestamo); });

    var danios = daniosDeNotebook(notebookId);
    var pendientes = danios.filter(function (d) {
      return esDanoPendiente(d);
    }).length;

    var body = '<div class="dano-section">' +
      '<div class="dano-section-head"><div><h4>Historial de daños' +
      (danios.length ? ' <span class="badge badge-neutral">' + danios.length + '</span>' : '') + '</h4>' +
      '<p>Los daños no se borran: cada episodio queda registrado con su fecha, responsable y estado.</p></div>' +
      (pendientes ? '<span class="badge badge-danger">' + icon('alert') + pendientes + ' ' + esc(plural(pendientes, 'pendiente', 'pendientes')) + '</span>'
        : '<span class="badge badge-ok">' + icon('check') + 'Sin pendientes</span>') + '</div>' +
      htmlFormDano(notebookId) +
      (danios.length ? '<div class="dano-list">' + danios.map(function (d) { return htmlDanoCard(d); }).join('') + '</div>'
        : '<div class="dano-empty">' + icon('check-circle') + '<div><strong>Sin daños registrados</strong>' +
          '<span>Esta notebook no tiene episodios de daño cargados.</span></div></div>') +
      '</div>';

    body += '<div class="dano-section"><div class="dano-section-head"><div><h4>Historial de préstamos</h4>' +
      '<p>Todos los préstamos registrados para este equipo.</p></div></div>' +
      (registros.length ? '<div class="table-wrap" style="border:1px solid var(--borde);border-radius:8px"><table class="table"><thead><tr>' +
        '<th>Préstamo</th><th>Docente</th><th>Curso</th><th>Devolución</th><th>Estado</th></tr></thead><tbody>' +
        registros.map(function (r) {
          return '<tr><td><div class="cell-main">' + esc(fmtFecha(r.p.fechaPrestamo)) + '</div><div class="cell-sub">' + esc(fmtHora(r.p.fechaPrestamo)) + '</div></td>' +
            '<td>' + esc(r.p.docenteNombre) + '</td><td><div class="cell-main">' + esc(r.p.curso) + '</div></td>' +
            '<td>' + (r.it.devuelta ? esc(fmtFechaHora(r.it.fechaDevolucion)) : '<span class="text-muted">—</span>') + '</td>' +
            '<td>' + badgeItem(r.it) + '</td></tr>';
        }).join('') + '</tbody></table></div>'
        : emptyState('history', 'Sin historial', 'Esta notebook todavía no participó de ningún préstamo.')) +
      '</div>';

    return body;
  }

  function pintarHistorialNotebook(ov, notebookId) {
    if (!ov) return;
    var cuerpo = $('.modal-body', ov);
    if (!cuerpo) return;
    cuerpo.innerHTML = htmlHistorialNotebook(notebookId);
    renderFotosDano(ov);
  }

  function abrirHistorialNotebook(id) {
    var nb = getNotebook(id);
    if (!nb) { toast('La notebook no existe.', 'error'); return; }
    var ov = openModal({
      title: 'Historial de ' + id,
      subtitle: 'Daños y préstamos registrados para este equipo.',
      size: 'lg',
      icono: 'history',
      body: htmlHistorialNotebook(id),
      footer: '<button type="button" class="btn btn-primary" data-close-modal>Cerrar</button>'
    });
    ov._danoContexto = { tipo: 'notebook', id: id };
    ov._fotosDano = [];
    renderFotosDano(ov);
  }

  function refrescarModalHistorial(ov) {
    if (!ov || !ov._danoContexto) return;
    var ctx = ov._danoContexto;
    if (ctx.tipo === 'notebook') pintarHistorialNotebook(ov, ctx.id);
    else if (ctx.tipo === 'docente') pintarHistorialDocente(ov, ctx.id);
  }

  function renderFotosDano(ov) {
    var cont = ov ? $('#dano-fotos-preview', ov) : null;
    if (!cont) return;
    var fotos = (ov && ov._fotosDano) || [];
    if (!fotos.length) {
      cont.innerHTML = '<span class="text-muted" style="font-size:12px">Todavía no agregaste fotos.</span>';
      return;
    }
    cont.innerHTML = fotos.map(function (foto, i) {
      return '<div class="foto-mini"><img src="' + esc(urlFotoDano(foto)) + '" alt="Foto del daño ' + (i + 1) + '">' +
        '<button type="button" data-action="quitar-foto-dano" data-index="' + i + '" aria-label="Quitar foto">×</button>' +
        '<span>' + esc(formatearBytes(Number(foto.bytes) || 0)) + '</span></div>';
    }).join('');
  }

  async function prepararFotoDano(file) {
    var tipo = String(file.type || '').toLowerCase();
    var nombre = String(file.name || '').toLowerCase();
    var valido = /^image\/(jpeg|png|webp)$/.test(tipo) || /\.(jpe?g|png|webp)$/.test(nombre);
    if (!valido) {
      throw new Error('“' + (file.name || 'archivo') + '” no es una imagen JPG, PNG o WEBP.');
    }
    if (file.size <= MAX_FOTO_DANO) return file;
    if (file.size > 12 * 1024 * 1024) {
      throw new Error('“' + (file.name || 'archivo') + '” supera los 12 MB. Elegí una foto más liviana.');
    }
    var comprimida = await comprimirImagen(file, 2000, 0.85);
    var respuesta = await fetch(comprimida.dataUrl);
    var blob = await respuesta.blob();
    if (blob.size > MAX_FOTO_DANO) {
      throw new Error('No se pudo reducir “' + (file.name || 'archivo') + '” por debajo de 5 MB.');
    }
    return blob;
  }

  async function agregarFotosDano(ov, files) {
    var error = ov ? $('#dano-fotos-error', ov) : null;
    var mostrarError = function (mensaje) {
      if (!error) { toast(mensaje, 'error'); return; }
      error.textContent = mensaje;
      error.classList.remove('hidden');
    };
    if (error) { error.classList.add('hidden'); error.textContent = ''; }
    var lista = Array.prototype.slice.call(files || []);
    if (!lista.length) return;
    var restantes = MAX_FOTOS_DANO - ((ov && ov._fotosDano) || []).length;
    if (restantes <= 0) {
      mostrarError('Podés agregar hasta ' + MAX_FOTOS_DANO + ' fotos por daño.');
      return;
    }
    var agregadas = 0;
    for (var i = 0; i < lista.length && agregadas < restantes; i++) {
      try {
        var blob = await prepararFotoDano(lista[i]);
        var respuesta = await fetch('api/danos/foto', {
          method: 'POST',
          headers: { 'Content-Type': blob.type || lista[i].type || 'application/octet-stream' },
          body: blob
        });
        var datos = await respuesta.json().catch(function () { return null; });
        if (!respuesta.ok || !datos || !datos.ok || !datos.foto) {
          throw new Error((datos && datos.error) || ('No se pudo subir la foto (HTTP ' + respuesta.status + ').'));
        }
        ov._fotosDano.push(datos.foto);
        agregadas++;
      } catch (e) {
        mostrarError(e && e.message ? e.message : 'No se pudo subir la foto.');
      }
    }
    renderFotosDano(ov);
    var input = $('#dano-fotos', ov);
    if (input) input.value = '';
  }

  function abrirFotoDano(boton) {
    var url = boton.dataset.url;
    if (!url) return;
    openModal({
      title: 'Foto del daño',
      subtitle: boton.dataset.alt || 'Vista ampliada',
      size: 'xl',
      icono: 'camera',
      body: '<div class="dano-lightbox"><img src="' + esc(url) + '" alt="' + esc(boton.dataset.alt || 'Foto del daño') + '"></div>',
      footer: '<button type="button" class="btn btn-primary" data-close-modal>Cerrar</button>'
    });
  }

  /* Llamadas al servidor para los cambios de daños. Cada cambio se guarda por
     su propio endpoint; el guardado completo de la base no toca los daños. */
  function llamarApi(metodo, ruta, cuerpo) {
    return fetch(ruta, {
      method: metodo,
      headers: cuerpo ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      cache: 'no-store'
    }).catch(function () {
      throw new Error('No se pudo conectar con el servidor. Revisá que esté en funcionamiento y volvé a intentar.');
    }).then(function (respuesta) {
      if (respuesta.status === 401) sesionVencida();
      return respuesta.json().catch(function () { return null; }).then(function (datos) {
        if (!respuesta.ok || !datos || !datos.ok) {
          throw new Error((datos && datos.error) || ('El servidor respondió con error ' + respuesta.status + '.'));
        }
        return datos;
      });
    });
  }

  function errorApi(e) {
    toast(e && e.message ? e.message : 'No se pudo guardar el cambio.', 'error');
  }

  function usuarioNombreAdmin() {
    return (DB.config.admin && DB.config.admin.usuario) || 'admin';
  }

  function nombreAdmin() {
    return (DB.config.admin && DB.config.admin.nombre) || 'Administrador';
  }

  function reemplazarDanoLocal(dano) {
    DB.danios = Array.isArray(DB.danios) ? DB.danios : [];
    var posicion = DB.danios.findIndex(function (d) { return d.id === dano.id; });
    if (posicion >= 0) DB.danios[posicion] = dano;
    else DB.danios.push(dano);
  }

  function registrarAuditoriaServidor(registro) {
    if (!registro) return;
    DB.auditoria = Array.isArray(DB.auditoria) ? DB.auditoria : [];
    DB.auditoria.push(registro);
    if (DB.auditoria.length > 1500) DB.auditoria = DB.auditoria.slice(-1500);
  }

  function buscarDano(id) {
    return (DB.danios || []).find(function (d) { return d.id === id; }) || null;
  }

  function accionEstadoDano(boton) {
    var id = boton.dataset.id;
    var nuevo = normalizar(boton.dataset.estado || '').replace(/ /g, '_');
    var dano = buscarDano(id);
    if (!dano) { toast('No se encontró el daño.', 'error'); return; }
    if (!ESTADOS_DANO[nuevo]) { toast('El estado del daño no es válido.', 'error'); return; }
    var ov = boton.closest('.modal-overlay');

    var aplicar = function () {
      llamarApi('PATCH', 'api/danos/' + encodeURIComponent(id) + '/estado', {
        estado: nuevo, usuario: usuarioNombreAdmin(), nombre: nombreAdmin()
      }).then(function (datos) {
        reemplazarDanoLocal(datos.dano);
        registrarAuditoriaServidor(datos.auditoria);
        refrescarModalHistorial(ov);
        actualizarBadgesDaniosDocentes();
        toast(nuevo === 'reparado'
          ? 'Daño marcado como reparado. El registro sigue visible en el historial.'
          : (nuevo === 'en_reparacion' ? 'El daño quedó en reparación.' : 'El daño volvió al estado pendiente.'),
          'success');
      }).catch(errorApi);
    };

    if (nuevo === 'reparado') {
      confirmDialog({
        title: 'Marcar daño como reparado',
        subtitle: 'El registro no se elimina.',
        icono: 'check-circle',
        tono: 'info',
        confirmText: 'Sí, marcar reparado',
        message: '¿Confirmás que el daño de la notebook <strong>' + esc(dano.notebookId || dano.netbookId || '') + '</strong> ya fue reparado?',
        details: '<ul><li><strong>Descripción:</strong> ' + esc(dano.descripcion || '') + '</li>' +
          '<li><strong>Fecha de reparación:</strong> ' + esc(fmtFechaHora(new Date())) + '</li>' +
          '<li>El daño seguirá visible en el historial con el estado “Reparado”.</li></ul>'
      }).then(function (ok) { if (ok) aplicar(); });
      return;
    }
    aplicar();
  }

  function accionCambiarResponsableDano(boton) {
    var dano = buscarDano(boton.dataset.id);
    if (!dano) { toast('No se encontró el daño.', 'error'); return; }
    var ovPadre = boton.closest('.modal-overlay');
    var ov = openModal({
      title: 'Cambiar responsable del daño',
      subtitle: 'Notebook ' + (dano.notebookId || dano.netbookId || '') + ' · el registro se conserva.',
      size: 'sm',
      icono: 'users',
      body: '<div class="field"><label for="dano-responsable-editar">Responsable</label>' +
        htmlSelectResponsableDano('dano-responsable-editar', 'responsable', dano.docenteId || '') +
        '<p class="field-hint">Corregí la asignación si el daño fue cargado a la persona equivocada.</p></div>',
      footer: '<button type="button" class="btn btn-ghost" data-close-modal>Cancelar</button>' +
        '<button type="button" class="btn btn-primary" data-action="guardar-responsable-dano" data-id="' + esc(dano.id) + '">' +
        icon('save') + 'Guardar responsable</button>'
    });
    ov._padre = ovPadre;
  }

  function guardarResponsableDano(boton) {
    var ov = boton.closest('.modal-overlay');
    var dano = buscarDano(boton.dataset.id);
    if (!dano) { toast('No se encontró el daño.', 'error'); return; }
    var valor = String((ov && $('#dano-responsable-editar', ov) || {}).value || '').trim();
    var padre = ov && ov._padre;
    llamarApi('PATCH', 'api/danos/' + encodeURIComponent(dano.id) + '/responsable', {
      docenteId: valor || null, usuario: usuarioNombreAdmin(), nombre: nombreAdmin()
    }).then(function (datos) {
      reemplazarDanoLocal(datos.dano);
      registrarAuditoriaServidor(datos.auditoria);
      cerrarOverlay(ov);
      if (padre && document.body.contains(padre)) refrescarModalHistorial(padre);
      actualizarBadgesDaniosDocentes();
      toast('Responsable actualizado: ' + responsableDano(datos.dano).nombre + '.', 'success');
    }).catch(errorApi);
  }

  function accionEditarDano(boton) {
    var dano = buscarDano(boton.dataset.id);
    if (!dano) { toast('No se encontró el daño.', 'error'); return; }
    var ovPadre = boton.closest('.modal-overlay');
    var ov = openModal({
      title: 'Corregir daño',
      subtitle: 'Notebook ' + (dano.notebookId || dano.netbookId || '') + ' · el registro se conserva y el motivo queda en la auditoría.',
      size: 'md',
      icono: 'edit',
      body: '<div class="field"><label for="dano-edit-desc">Descripción</label>' +
        '<textarea id="dano-edit-desc" class="textarea" rows="3" maxlength="1000">' + esc(dano.descripcion || '') + '</textarea></div>' +
        '<div class="field"><label for="dano-edit-cat">Categoría</label>' +
        '<select id="dano-edit-cat" class="input select"><option value="">Sin categoría</option>' +
        Object.keys(CATEGORIAS_DANO).map(function (clave) {
          return '<option value="' + esc(clave) + '"' + (clave === dano.categoria ? ' selected' : '') + '>' + esc(CATEGORIAS_DANO[clave]) + '</option>';
        }).join('') + '</select></div>' +
        '<div class="field"><label for="dano-edit-motivo">Motivo de la corrección <span class="req">*</span></label>' +
        '<textarea id="dano-edit-motivo" class="textarea" rows="2" maxlength="255" placeholder="Ej.: se escribió mal la descripción, o la categoría era otra."></textarea>' +
        '<p class="field-hint">Mínimo 5 caracteres. Queda en la auditoría junto con el valor anterior.</p></div>' +
        '<div class="modal-error hidden" id="dano-edit-error"></div>',
      footer: '<button type="button" class="btn btn-ghost" data-close-modal>Cancelar</button>' +
        '<button type="button" class="btn btn-primary" data-action="guardar-edicion-dano" data-id="' + esc(dano.id) + '">' +
        icon('save') + 'Guardar corrección</button>'
    });
    ov._padre = ovPadre;
  }

  function guardarEdicionDano(boton) {
    var ov = boton.closest('.modal-overlay');
    var dano = buscarDano(boton.dataset.id);
    if (!dano || !ov) { toast('No se encontró el daño.', 'error'); return; }
    var descripcion = String(($('#dano-edit-desc', ov) || {}).value || '').trim();
    var categoria = String(($('#dano-edit-cat', ov) || {}).value || '');
    var motivo = String(($('#dano-edit-motivo', ov) || {}).value || '').trim();
    var caja = $('#dano-edit-error', ov);
    var fallar = function (mensaje) {
      if (caja) { caja.textContent = mensaje; caja.classList.remove('hidden'); }
      else toast(mensaje, 'error');
    };
    if (motivo.length < 5) return fallar('Indicá el motivo de la corrección (mínimo 5 caracteres).');
    if (descripcion.length < 10) return fallar('La descripción debe tener al menos 10 caracteres.');
    var padre = ov._padre;
    llamarApi('PATCH', 'api/danos/' + encodeURIComponent(dano.id) + '/editar', {
      descripcion: descripcion, categoria: categoria, motivo: motivo,
      usuario: usuarioNombreAdmin(), nombre: nombreAdmin()
    }).then(function (datos) {
      reemplazarDanoLocal(datos.dano);
      registrarAuditoriaServidor(datos.auditoria);
      cerrarOverlay(ov);
      if (padre && document.body.contains(padre)) refrescarModalHistorial(padre);
      actualizarBadgesDaniosDocentes();
      toast('El daño se corrigió. El registro y el motivo quedaron guardados.', 'success');
    }).catch(function (e) { fallar(e.message); });
  }

  function accionAnularDano(boton) {
    var dano = buscarDano(boton.dataset.id);
    if (!dano) { toast('No se encontró el daño.', 'error'); return; }
    var ovPadre = boton.closest('.modal-overlay');
    var ov = openModal({
      title: 'Anular daño por error de carga',
      subtitle: 'El registro queda visible, tachado, y deja de contar como pendiente.',
      size: 'sm',
      icono: 'x',
      tono: 'danger',
      body: '<div class="confirm-message">Usá esta opción solo si el daño se cargó por error. Si el equipo sí se dañó, cambiá el estado en lugar de anularlo.</div>' +
        '<div class="field" style="margin-top:12px"><label for="dano-anular-motivo">Motivo <span class="req">*</span></label>' +
        '<textarea id="dano-anular-motivo" class="textarea" rows="2" maxlength="255" placeholder="Ej.: se cargó en la notebook equivocada."></textarea></div>' +
        '<div class="modal-error hidden" id="dano-anular-error"></div>',
      footer: '<button type="button" class="btn btn-ghost" data-close-modal>Cancelar</button>' +
        '<button type="button" class="btn btn-danger" data-action="confirmar-anulacion-dano" data-id="' + esc(dano.id) + '">' +
        icon('x') + 'Anular daño</button>'
    });
    ov._padre = ovPadre;
  }

  function confirmarAnulacionDano(boton) {
    var ov = boton.closest('.modal-overlay');
    var dano = buscarDano(boton.dataset.id);
    if (!dano || !ov) { toast('No se encontró el daño.', 'error'); return; }
    var motivo = String(($('#dano-anular-motivo', ov) || {}).value || '').trim();
    var caja = $('#dano-anular-error', ov);
    var fallar = function (mensaje) {
      if (caja) { caja.textContent = mensaje; caja.classList.remove('hidden'); }
      else toast(mensaje, 'error');
    };
    if (motivo.length < 5) return fallar('Indicá el motivo de la anulación (mínimo 5 caracteres).');
    var padre = ov._padre;
    llamarApi('PATCH', 'api/danos/' + encodeURIComponent(dano.id) + '/anular', {
      motivo: motivo, usuario: usuarioNombreAdmin(), nombre: nombreAdmin()
    }).then(function (datos) {
      reemplazarDanoLocal(datos.dano);
      registrarAuditoriaServidor(datos.auditoria);
      cerrarOverlay(ov);
      if (padre && document.body.contains(padre)) refrescarModalHistorial(padre);
      actualizarBadgesDaniosDocentes();
      toast('El daño quedó anulado. Sigue visible en el historial, tachado.', 'success');
    }).catch(function (e) { fallar(e.message); });
  }

  function guardarDano(form) {
    var notebookId = String(form.notebookId.value || '').trim();
    var descripcion = String(form.descripcion.value || '').trim();
    var categoria = String(form.categoria.value || '').trim();
    var responsableId = String(form.responsable.value || '').trim();
    var ov = form.closest('.modal-overlay');

    function fallar(mensaje) {
      var caja = ov ? $('#dano-fotos-error', ov) : null;
      if (caja) {
        caja.textContent = mensaje;
        caja.classList.remove('hidden');
      } else {
        toast(mensaje, 'error');
      }
    }

    if (!getNotebook(notebookId)) { fallar('La notebook no existe.'); return; }
    if (responsableId && !getDocente(responsableId)) { fallar('El docente elegido como responsable no existe.'); return; }
    if (descripcion.length < 10) { fallar('La descripción debe tener al menos 10 caracteres.'); return; }
    if (descripcion.length > 1000) { fallar('La descripción no puede superar los 1000 caracteres.'); return; }
    if (categoria && !CATEGORIAS_DANO[categoria]) categoria = '';

    var nb = getNotebook(notebookId);
    var activo = nb ? infoActualNotebook(nb) : null;
    var docente = responsableId ? getDocente(responsableId) : null;
    var fotos = ov && Array.isArray(ov._fotosDano) ? ov._fotosDano.slice() : [];

    llamarApi('POST', 'api/danos', {
      notebookId: notebookId,
      prestamoId: activo && activo.prestamo ? activo.prestamo.id : null,
      docenteId: docente ? docente.id : null,
      docenteNombre: docente ? nombreDocente(docente) : null,
      categoria: categoria || null,
      descripcion: descripcion,
      fotos: fotos.map(function (f) { return f.archivo; }),
      usuario: usuarioNombreAdmin(),
      nombre: nombreAdmin()
    }).then(function (datos) {
      reemplazarDanoLocal(datos.dano);
      registrarAuditoriaServidor(datos.auditoria);
      if (ov) ov._fotosDano = [];
      refrescarModalHistorial(ov);
      actualizarBadgesDaniosDocentes();
      toast('El daño quedó registrado en el historial de ' + notebookId + '.', 'success');
    }).catch(function (e) { fallar(e.message); });
  }

  function registrarDanoDesdeDevolucion(p, nid, nota, categoria, fotos) {
    return llamarApi('POST', 'api/danos', {
      notebookId: nid,
      prestamoId: p.id,
      docenteId: p.docenteId || null,
      docenteNombre: p.docenteNombre || null,
      categoria: categoria || null,
      descripcion: nota,
      fotos: fotos.map(function (f) { return f.archivo; }),
      usuario: usuarioNombreAdmin(),
      nombre: nombreAdmin()
    }).then(function (datos) {
      reemplazarDanoLocal(datos.dano);
      registrarAuditoriaServidor(datos.auditoria);
      return datos.dano;
    });
  }

  function descargarArchivo(url) {
    var enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = '';
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
  }

  function importarBackupZip(file) {
    confirmDialog({
      title: 'Importar respaldo completo',
      subtitle: 'Se reemplazarán los datos actuales y las fotos de daños del respaldo.',
      icono: 'upload',
      danger: true,
      confirmText: 'Importar y reemplazar',
      message: '¿Confirmás la importación del respaldo ZIP? Los datos actuales se perderán.',
      details: '<ul><li><strong>Archivo:</strong> ' + esc(file.name) + '</li></ul>',
      secondWarning: {
        title: 'Segunda advertencia',
        message: 'La importación reemplazará docentes, notebooks, préstamos, daños, fotos y configuración. ¿Querés continuar?',
        confirmText: 'Sí, reemplazar los datos'
      }
    }).then(function (ok) {
      if (!ok) return;
      if (guardadoTimer) clearTimeout(guardadoTimer);
      guardadoPendiente = false;
      file.arrayBuffer().then(function (buffer) {
        return fetch('api/respaldo/zip', {
          method: 'POST',
          headers: { 'Content-Type': 'application/zip' },
          body: buffer,
          cache: 'no-store'
        });
      }).then(function (respuesta) {
        return respuesta.json().catch(function () { return null; }).then(function (datos) {
          if (!respuesta.ok || !datos || !datos.ok) {
            throw new Error((datos && datos.error) || 'No se pudo importar el respaldo.');
          }
          return datos;
        });
      }).then(function (datos) {
        var faltantes = datos.resultado && datos.resultado.fotosFaltantes ? datos.resultado.fotosFaltantes.length : 0;
        toast('El respaldo se importó correctamente.' +
          (faltantes ? ' Faltan ' + faltantes + ' foto(s) de daños en el ZIP.' : ''),
          faltantes ? 'warning' : 'success');
        setTimeout(function () { location.reload(); }, 1200);
      }).catch(function (e) {
        toast(e && e.message ? e.message : 'No se pudo importar el respaldo.', 'error');
      });
    });
  }

  /* ----------------------------- Vista de daños ----------------------------- */

  function renderDanos() {
    if (SESION.rol !== 'admin') return renderInicio();
    UI.danos = UI.danos || { estado: '', docente: '', q: '', desde: '', hasta: '' };
    var f = UI.danos;
    var conteo = { pendiente: 0, en_reparacion: 0, reparado: 0, anulado: 0 };
    (DB.danios || []).forEach(function (d) {
      var estado = normalizar(d.estado || 'pendiente').replace(/ /g, '_');
      if (conteo[estado] !== undefined) conteo[estado]++;
    });

    var docentes = DB.docentes.slice().sort(function (a, b) {
      return (a.apellido || '').localeCompare(b.apellido || '', 'es');
    });
    var opcionesDocente = '<option value="">Todos los responsables</option>' +
      '<option value="admin"' + (f.docente === 'admin' ? ' selected' : '') + '>Administrador / taller</option>' +
      docentes.map(function (d) {
        return '<option value="' + esc(d.id) + '"' + (f.docente === d.id ? ' selected' : '') + '>' + esc(nombreDocente(d)) + '</option>';
      }).join('');
    var opcionesEstado = [['', 'Todos los estados'], ['pendiente', 'Pendiente'], ['en_reparacion', 'En reparación'], ['reparado', 'Reparado'], ['anulado', 'Anulado']]
      .map(function (par) {
        return '<option value="' + par[0] + '"' + (f.estado === par[0] ? ' selected' : '') + '>' + par[1] + '</option>';
      }).join('');

    var html = pageHead('Daños', 'Historial de daños de todas las notebooks. Cada registro se conserva y los cambios quedan en la auditoría.',
      '<button type="button" class="btn btn-outline" data-action="exportar-danos">' + icon('download') + 'Descargar inventario (CSV)</button>');
    html += '<div class="stats-strip">' +
      '<span class="stat-pill red">' + icon('alert') + 'Pendientes: <strong>' + conteo.pendiente + '</strong></span>' +
      '<span class="stat-pill">' + icon('settings') + 'En reparación: <strong>' + conteo.en_reparacion + '</strong></span>' +
      '<span class="stat-pill ok">' + icon('check') + 'Reparados: <strong>' + conteo.reparado + '</strong></span>' +
      '<span class="stat-pill">' + icon('x') + 'Anulados: <strong>' + conteo.anulado + '</strong></span>' +
      '</div>';
    html += '<div class="card" style="padding:16px;margin-bottom:16px"><div class="form-grid">' +
      '<div class="field"><label for="danos-f-estado">Estado</label><select id="danos-f-estado" class="input select" data-filtro-danos="estado">' + opcionesEstado + '</select></div>' +
      '<div class="field"><label for="danos-f-docente">Responsable</label><select id="danos-f-docente" class="input select" data-filtro-danos="docente">' + opcionesDocente + '</select></div>' +
      '<div class="field"><label for="danos-f-q">Buscar</label><input id="danos-f-q" class="input" type="search" data-filtro-danos="q" value="' + esc(f.q) + '" placeholder="Notebook, descripción, docente…"></div>' +
      '<div class="field"><label for="danos-f-desde">Desde</label><input id="danos-f-desde" class="input" type="date" data-filtro-danos="desde" value="' + esc(f.desde) + '"></div>' +
      '<div class="field"><label for="danos-f-hasta">Hasta</label><input id="danos-f-hasta" class="input" type="date" data-filtro-danos="hasta" value="' + esc(f.hasta) + '"></div>' +
      '</div></div>';
    html += '<div id="danos-lista">' + htmlListaDanos() + '</div>';
    return html;
  }

  function exportarDanos() {
    var filas = (DB.danios || []).slice().sort(function (a, b) { return fechaDano(b) - fechaDano(a); });
    var columnas = ['Número de serie', 'ID daño', 'Notebook', 'Nombre', 'Responsable', 'Categoría', 'Descripción', 'Estado', 'Reportado', 'Reparado', 'Anulado', 'Motivo anulación', 'Préstamo'];
    var escapar = function (valor) {
      var texto = String(valor === null || valor === undefined ? '' : valor).replace(/"/g, '""');
      return /[";\n\r]/.test(texto) ? '"' + texto + '"' : texto;
    };
    var lineas = [columnas.join(';')].concat(filas.map(function (d) {
      var nb = getNotebook(d.notebookId);
      return [
        nb && nb.serie ? nb.serie : (d.notebookId || d.id), d.id, d.notebookId || '', nb ? (nb.nombre || '') : '', responsableDano(d).nombre,
        d.categoria ? etiquetaCategoriaDano(d.categoria) : '', d.descripcion || '',
        infoEstadoDano(d.estado).etiqueta, d.reportadoEn || '', d.reparadoEn || '',
        d.anuladoEn || '', d.motivoAnulacion || '', d.prestamoId || ''
      ].map(escapar).join(';');
    }));
    descargar('inventario-danos-' + claveFechaAR(new Date()) + '.csv', '\ufeff' + lineas.join('\r\n'), 'text/csv;charset=utf-8');
    toast('Se descargó el inventario de daños (' + filas.length + ' registros).', 'success');
  }

  function htmlListaDanos() {
    var f = UI.danos || { estado: '', docente: '', q: '', desde: '', hasta: '' };
    var lista = (DB.danios || []).filter(function (d) {
      var estado = normalizar(d.estado || 'pendiente').replace(/ /g, '_');
      if (f.estado && estado !== f.estado) return false;
      if (f.docente === 'admin' && d.docenteId) return false;
      if (f.docente && f.docente !== 'admin' && String(d.docenteId || '') !== f.docente) return false;
      var clave = claveFechaAR(d.reportadoEn);
      if (f.desde && clave < f.desde) return false;
      if (f.hasta && clave > f.hasta) return false;
      if (f.q) {
        var texto = normalizar([d.notebookId, d.netbookId, d.descripcion, d.docenteNombre, d.categoria].join(' '));
        if (texto.indexOf(normalizar(f.q)) === -1) return false;
      }
      return true;
    }).sort(function (a, b) { return fechaDano(b) - fechaDano(a); });
    if (!lista.length) {
      return emptyState('check-circle', 'Sin daños para mostrar', 'Probá con otros filtros o registrá un daño desde el historial de la notebook.');
    }
    return '<div class="dano-list">' + lista.map(function (d) {
      return htmlDanoCard(d, { mostrarNotebook: true });
    }).join('') + '</div>';
  }

  function aplicarFiltroDanos(el) {
    UI.danos = UI.danos || { estado: '', docente: '', q: '', desde: '', hasta: '' };
    UI.danos[el.dataset.filtroDanos] = el.value;
    var lista = $('#danos-lista');
    if (lista) lista.innerHTML = htmlListaDanos();
  }

  /* -------------------------------------------------------------------- */

  /* =======================================================================
     VISTA: DOCENTES
     ======================================================================= */

  function prestamosActivosDocente(id) {
    return DB.prestamos.filter(function (p) {
      return p.docenteId === id && p.items.some(function (i) { return !i.devuelta; });
    });
  }

  function renderDocentes() {
    if (SESION.rol !== 'admin') return renderInicio();
    var docentes = DB.docentes.slice().sort(function (a, b) {
      return (a.apellido || '').localeCompare(b.apellido || '', 'es');
    });
    var activos = docentes.filter(function (d) { return d.activo; }).length;
    var inactivos = docentes.length - activos;
    var conPrestamos = docentes.filter(function (d) { return prestamosActivosDocente(d.id).length > 0; }).length;

    var html = pageHead('Docentes', 'Administrá los perfiles habilitados para retirar equipos del taller.',
      '<button type="button" class="btn btn-primary" data-action="docente-nuevo">' + icon('plus') + 'Nuevo docente</button>');

    html += '<div class="stats-strip">' +
      '<span class="stat-pill ok">' + icon('users') + 'Activos: <strong id="docentes-activos">' + activos + '</strong></span>' +
      '<span class="stat-pill">' + icon('ban') + 'Inactivos: <strong>' + inactivos + '</strong></span>' +
      '<span class="stat-pill red">' + icon('book') + 'Con préstamos activos: <strong>' + conPrestamos + '</strong></span>' +
      '</div>';

    var filas = docentes.map(function (d) {
      var activosP = prestamosActivosDocente(d.id);
      var historial = prestamosDeDocente(d.id).length;
      return '<tr data-search="' + esc(normalizar(nombreDocente(d) + ' ' + d.email + ' ' + (d.cursos || []).join(' '))) + '">' +
        '<td><div class="docente-cell">' + avatarHtml(nombreDocente(d), 'sm') +
        '<div><div class="cell-main">' + esc(nombreDocente(d)) + '</div><div class="cell-sub">' + esc(d.email) +
        (d.firma ? ' · <span class="badge badge-ok" style="font-size:9.5px;padding:1px 6px">' + icon('pen') + 'Firmado</span>' : '') +
        '</div></div></div></td>' +
        '<td>' + ((d.cursos || []).length ? '<div class="cursos-list">' + d.cursos.map(function (c) { return '<span class="curso-tag">' + esc(c) + '</span>'; }).join('') + '</div>' : '<span class="text-muted">Sin cursos</span>') + '</td>' +
        '<td>' + (d.activo ? '<span class="badge badge-ok"><span class="status-dot on"></span>Activo</span>' : '<span class="badge badge-neutral"><span class="status-dot off"></span>Inactivo</span>') + '</td>' +
        '<td>' + (activosP.length ? '<span class="badge badge-warn">' + activosP.length + ' ' + esc(plural(activosP.length, 'préstamo', 'préstamos')) + '</span>' : '<span class="text-muted">—</span>') +
        (historial ? '<div class="cell-sub">' + historial + ' en historial</div>' : '') +
        '<div data-docente-dano="' + esc(d.id) + '">' + badgeDaniosPendientesDocente(d.id) + '</div></td>' +
        '<td><div class="cell-actions">' +
        '<button type="button" class="btn btn-outline btn-sm" data-action="docente-historial" data-id="' + esc(d.id) + '">' + icon('history') + 'Historial</button>' +
        '<button type="button" class="btn btn-outline btn-sm" data-action="docente-editar" data-id="' + esc(d.id) + '">' + icon('edit') + 'Editar</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="docente-toggle" data-id="' + esc(d.id) + '">' + icon(d.activo ? 'ban' : 'check') + (d.activo ? 'Desactivar' : 'Activar') + '</button>' +
        '<button type="button" class="btn btn-danger-soft btn-sm" data-action="docente-eliminar" data-id="' + esc(d.id) + '">' + icon('trash') + 'Eliminar</button>' +
        '</div></td></tr>';
    }).join('');

    var tabla = docentes.length ? '<div class="table-wrap"><table class="table" id="tabla-docentes"><thead><tr>' +
      '<th>Docente</th><th>Cursos asociados</th><th>Estado</th><th>Préstamos activos</th><th style="text-align:right">Acciones</th>' +
      '</tr></thead><tbody>' + filas +
      '<tr id="docentes-filtro-vacio" class="hidden"><td colspan="5" style="text-align:center;padding:28px;color:var(--muted)">No hay docentes que coincidan con la búsqueda.</td></tr>' +
      '</tbody></table></div>' : emptyState('users', 'Todavía no hay docentes', 'Creá el primer perfil para poder registrar préstamos.');

    html += '<div class="card"><div class="toolbar">' +
      '<div class="search-box">' + icon('search') + '<input id="buscar-docente" class="input" placeholder="Buscar por nombre, correo o curso…" autocomplete="off"></div>' +
      '<span class="results-count" id="docentes-count">' + docentes.length + ' perfiles</span>' +
      '</div>' + tabla + '</div>';

    return html;
  }

  function abrirFormDocente(id) {
    var docente = id ? getDocente(id) : null;
    var editando = !!docente;
    var body = '<form id="docente-form" data-form="docente-form" novalidate>' +
      '<input type="hidden" name="id" value="' + esc(id || '') + '">' +
      '<div class="form-grid">' +
      '<div class="field"><label for="doc-nombre">Nombre <span class="req">*</span></label><input id="doc-nombre" class="input" name="nombre" value="' + esc(docente ? docente.nombre : '') + '" placeholder="Ej.: Laura" autocomplete="off"></div>' +
      '<div class="field"><label for="doc-apellido">Apellido <span class="req">*</span></label><input id="doc-apellido" class="input" name="apellido" value="' + esc(docente ? docente.apellido : '') + '" placeholder="Ej.: Giménez" autocomplete="off"></div>' +
      '<div class="field span-2"><label for="doc-email">Correo electrónico <span class="req">*</span></label><input id="doc-email" class="input" name="email" type="email" value="' + esc(docente ? docente.email : '') + '" placeholder="docente@escuela35.edu.ar" autocomplete="off">' +
      '<p class="field-hint">Se utiliza para enviar los avisos de devolución.</p></div>' +
      (editando ? '<div class="field span-2"><label for="doc-cursos">Cursos asociados</label><input id="doc-cursos" class="input" name="cursos" value="' + esc((docente.cursos || []).join(', ')) + '" placeholder="Ej.: 3° A, 3° B" autocomplete="off">' +
        '<p class="field-hint">Separá varios cursos con comas. Al registrar un préstamo se elegirá el curso al que se dirige.</p></div>' : '') +
      '<div class="field span-2"><label>Firma del docente</label>' +
      '<div class="firma-box"><div class="firma-head"><div><strong>Firma guardada en el perfil</strong>' +
      '<span>Firmá con el mouse o con el dedo. La firma se reutiliza en los comprobantes de préstamo.</span></div>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-action="firma-limpiar">' + icon('refresh') + 'Limpiar firma</button></div>' +
      '<div class="firma-canvas-wrap"><canvas id="doc-firma-canvas" class="firma-canvas" aria-label="Firma del docente"></canvas>' +
      '<span class="firma-hint">Firmá aquí</span></div></div>' +
      '<p class="field-hint">La firma queda almacenada en el perfil del docente dentro de este navegador.</p></div>' +
      '<div class="field span-2"><label class="switch-line"><input type="checkbox" name="activo"' + (!docente || docente.activo ? ' checked' : '') + '> Perfil activo (puede retirar equipos)</label></div>' +
      '</div>' +
      '<div class="form-error-box hidden" id="docente-form-error"></div>' +
      '</form>';

    var ov = openModal({
      title: editando ? 'Editar docente' : 'Nuevo docente',
      subtitle: editando ? 'Modificá los datos del perfil seleccionado.' : 'El perfil quedará disponible para registrar préstamos.',
      size: 'md',
      icono: editando ? 'edit' : 'user',
      body: body,
      footer: '<button type="button" class="btn btn-ghost" data-close-modal>Cancelar</button>' +
        '<button type="submit" form="docente-form" class="btn btn-primary">' + icon('save') + 'Guardar docente</button>'
    });
    ov._firmaCanvas = $('#doc-firma-canvas', ov);
    ov._firmaInicial = docente && docente.firma ? docente.firma : null;
    setTimeout(function () { inicializarFirma(ov); }, 60);
  }

  function guardarDocente(form) {
    var id = form.id.value;
    var nombre = form.nombre.value.trim();
    var apellido = form.apellido.value.trim();
    var email = form.email.value.trim();
    var cursosTexto = form.cursos ? form.cursos.value.trim() : '';
    var activo = form.activo.checked;
    var cajaError = $('#docente-form-error', form);

    function fallar(mensaje) {
      if (cajaError) {
        cajaError.innerHTML = icon('alert') + '<span>' + esc(mensaje) + '</span>';
        cajaError.classList.remove('hidden');
      } else {
        toast(mensaje, 'error');
      }
    }

    if (nombre.length < 2) { fallar('Ingresá un nombre válido.'); return; }
    if (apellido.length < 2) { fallar('Ingresá un apellido válido.'); return; }
    if (!emailValido(email)) { fallar('Ingresá un correo electrónico válido.'); return; }

    var duplicado = DB.docentes.find(function (d) {
      return d.id !== id && normalizar(d.email) === normalizar(email);
    });
    if (duplicado) { fallar('Ya existe un docente con ese correo electrónico.'); return; }

    var cursos = cursosTexto.split(/[,;]+/).map(function (c) { return c.trim(); }).filter(Boolean);
    cursos = cursos.filter(function (c, i) { return cursos.indexOf(c) === i; });

    var existente = id ? getDocente(id) : null;
    var ov = form.closest('.modal-overlay');
    var firma = firmaDataUrl(ov);
    if (!firma && existente && existente.firma && !(ov && ov._firmaLimpiada)) firma = existente.firma;

    if (existente && !activo && existente.activo && prestamosActivosDocente(id).length) {
      var cantidad = prestamosActivosDocente(id).length;
      confirmDialog({
        title: 'Desactivar perfil con préstamos',
        icono: 'alert',
        tono: 'warn',
        confirmText: 'Guardar igualmente',
        message: 'Este docente tiene <strong>' + cantidad + ' ' + esc(plural(cantidad, 'préstamo activo', 'préstamos activos')) + '</strong>. Si desactivás el perfil, los equipos seguirán asociados y deberán devolverse igualmente.',
        details: '<ul><li>El perfil dejará de aparecer al registrar nuevos préstamos.</li><li>Los préstamos pendientes se mantienen en el historial.</li></ul>'
      }).then(function (ok) {
        if (!ok) return;
        aplicarCambiosDocente(id, nombre, apellido, email, cursos, activo, firma);
      });
      return;
    }

    aplicarCambiosDocente(id, nombre, apellido, email, cursos, activo, firma);
  }

  function aplicarCambiosDocente(id, nombre, apellido, email, cursos, activo, firma) {
    if (id) {
      var d = getDocente(id);
      if (!d) { toast('El docente ya no existe.', 'error'); return; }
      d.nombre = nombre;
      d.apellido = apellido;
      d.email = email;
      d.cursos = cursos;
      d.activo = activo;
      d.firma = firma || null;
      DB.prestamos.forEach(function (p) {
        if (p.docenteId !== id) return;
        p.docenteNombre = nombreDocente(d);
        p.docenteEmail = d.email;
        if (!p.avisos) p.avisos = [];
      });
      toast('Se actualizaron los datos de ' + nombre + ' ' + apellido + '.', 'success');
    } else {
      var nuevo = {
        id: uid('doc'),
        nombre: nombre,
        apellido: apellido,
        email: email,
        cursos: cursos,
        activo: activo,
        firma: firma || null,
        creado: new Date().toISOString()
      };
      DB.docentes.push(nuevo);
      toast('Se creó el perfil de ' + nombre + ' ' + apellido + '.', 'success');
    }
    guardarDB();
    cerrarTodosLosModales();
    renderRoute();
    actualizarChrome();
  }

  function accionToggleDocente(id) {
    var d = getDocente(id);
    if (!d) { toast('El docente no existe.', 'error'); return; }
    var activosP = prestamosActivosDocente(id).length;
    if (d.activo) {
      confirmDialog({
        title: 'Desactivar docente',
        subtitle: 'El perfil dejará de estar disponible para nuevos préstamos.',
        icono: 'ban',
        tono: 'warn',
        confirmText: 'Desactivar perfil',
        message: '¿Querés desactivar el perfil de <strong>' + esc(nombreDocente(d)) + '</strong>?',
        details: '<ul><li>No aparecerá en el listado de docentes al registrar préstamos.</li>' +
          '<li></li>' +
          (activosP ? '<li><strong>Tiene ' + activosP + ' ' + esc(plural(activosP, 'préstamo activo', 'préstamos activos')) + ':</strong> deberán devolverse igualmente.</li>' : '') + '</ul>',
        secondWarning: activosP ? {
          title: 'Préstamos activos',
          message: 'El docente todavía tiene equipos sin devolver. La desactivación no cancela esos préstamos. ¿Continuar?',
          confirmText: 'Sí, desactivar'
        } : null
      }).then(function (ok) {
        if (!ok) return;
        d.activo = false;
        guardarDB();
        toast('Perfil de ' + nombreDocente(d) + ' desactivado.', 'success');
        renderRoute();
        actualizarChrome();
      });
    } else {
      confirmDialog({
        title: 'Activar docente',
        subtitle: 'El perfil volverá a estar disponible.',
        icono: 'check',
        tono: 'info',
        confirmText: 'Activar perfil',
        message: '¿Querés activar el perfil de <strong>' + esc(nombreDocente(d)) + '</strong>?'
      }).then(function (ok) {
        if (!ok) return;
        d.activo = true;
        guardarDB();
        toast('Perfil de ' + nombreDocente(d) + ' activado.', 'success');
        renderRoute();
        actualizarChrome();
      });
    }
  }

  function accionEliminarDocente(id) {
    var d = getDocente(id);
    if (!d) { toast('El docente no existe.', 'error'); return; }
    var activos = prestamosActivosDocente(id);
    if (activos.length) {
      var detalleEquipos = activos.map(function (p) {
        var ids = p.items.filter(function (i) { return !i.devuelta; }).map(function (i) { return i.notebookId; });
        return '<li>' + esc(p.curso) + ': ' + esc(ids.join(', ')) + '</li>';
      }).join('');
      alertDialog({
        title: 'No se puede eliminar el docente',
        subtitle: 'Primero deben resolverse los préstamos activos.',
        icono: 'ban',
        tono: 'danger',
        message: '<strong>' + esc(nombreDocente(d)) + '</strong> tiene equipos sin devolver. Registrá las devoluciones antes de eliminar el perfil.',
        details: '<ul>' + detalleEquipos + '</ul><p style="margin-top:6px">Podés desactivar el perfil para que no se usen nuevos préstamos.</p>'
      });
      return;
    }
    var historial = prestamosDeDocente(id).length;
    confirmDialog({
      title: 'Eliminar docente',
      subtitle: 'Esta acción no se puede deshacer.',
      icono: 'trash',
      danger: true,
      confirmText: 'Eliminar docente',
      message: '¿Estás seguro de que querés eliminar este docente? Esta acción no se puede deshacer.',
      details: '<ul><li><strong>Docente:</strong> ' + esc(nombreDocente(d)) + '</li><li><strong>Correo:</strong> ' + esc(d.email) + '</li>' +
        (historial ? '<li>Tiene ' + historial + ' ' + esc(plural(historial, 'registro histórico', 'registros históricos')) + '. Los registros se conservarán con el nombre del docente.</li>' : '') + '</ul>',
      secondWarning: historial ? {
        title: 'Segunda advertencia',
        message: 'Se eliminará el perfil pero <strong>no se borrará el historial</strong> de préstamos. ¿Querés continuar?',
        confirmText: 'Sí, eliminar perfil'
      } : null
    }).then(function (ok) {
      if (!ok) return;
      DB.docentes = DB.docentes.filter(function (x) { return x.id !== id; });
      guardarDB();
      toast('El perfil de ' + nombreDocente(d) + ' fue eliminado.', 'success');
      renderRoute();
      actualizarChrome();
    });
  }

  function htmlHistorialDocente(id) {
    var d = getDocente(id);
    if (!d) return '';
    var propios = prestamosDeDocente(id).slice().sort(function (a, b) {
      return new Date(b.fechaPrestamo) - new Date(a.fechaPrestamo);
    });
    var filas = [];
    propios.forEach(function (p) {
      p.items.forEach(function (it) { filas.push({ p: p, it: it }); });
    });

    var danios = daniosDeDocente(id);
    var pendientes = danios.filter(function (dano) {
      return esDanoPendiente(dano);
    }).length;
    var pol = DB.config.politica || {};

    var body = '<div class="dano-section">' +
      '<div class="dano-section-head"><div><h4>Daños registrados' +
      (danios.length ? ' <span class="badge badge-neutral">' + danios.length + '</span>' : '') + '</h4>' +
      '<p>Daños a cargo de este docente. Se registran en la notebook y quedan en este perfil. El administrador puede corregir el estado o el responsable sin borrar el registro.</p></div>' +
      (pendientes ? '<span class="badge badge-danger">' + icon('alert') + pendientes + ' ' + esc(plural(pendientes, 'pendiente', 'pendientes')) + '</span>'
        : '<span class="badge badge-ok">' + icon('check') + 'Sin pendientes</span>') + '</div>' +
      (pendientes ? '<div class="form-note ' + (pol.bloquearDaniosPendientes ? 'warn' : 'info') + '">' +
        icon(pol.bloquearDaniosPendientes ? 'ban' : 'alert') + '<div><strong>' +
        (pol.bloquearDaniosPendientes ? 'Este docente no puede retirar nuevos equipos.' : 'Alerta activa por daños pendientes.') + '</strong> ' +
        'Tiene ' + pendientes + ' ' + esc(plural(pendientes, 'daño sin reparar', 'daños sin reparar')) + '. ' +
        (pol.bloquearDaniosPendientes
          ? 'Marcá los daños como reparados o desactivá el bloqueo por daños en Configuración.'
          : 'El bloqueo automático está desactivado; el registro queda guardado en el perfil.') +
        '</div></div>' : '') +
      (danios.length ? '<div class="dano-list">' + danios.map(function (dano) {
        return htmlDanoCard(dano, { mostrarNotebook: true });
      }).join('') + '</div>' : '<div class="dano-empty">' + icon('check-circle') +
        '<div><strong>Sin daños registrados</strong><span>Este perfil no tiene daños asociados a sus préstamos.</span></div></div>') +
      '</div>';

    body += '<div class="dano-section"><div class="dano-section-head"><div><h4>Historial de préstamos</h4>' +
      '<p>Todos los préstamos y devoluciones asociados al perfil.</p></div></div>' +
      (filas.length ? '<div class="table-wrap" style="border:1px solid var(--borde);border-radius:8px"><table class="table"><thead><tr>' +
        '<th>Préstamo</th><th>Devolución</th><th>Curso</th><th>Notebook</th><th>Estado</th></tr></thead><tbody>' +
        filas.map(function (f) {
          return '<tr><td><div class="cell-main">' + esc(fmtFecha(f.p.fechaPrestamo)) + '</div><div class="cell-sub">' + esc(fmtHora(f.p.fechaPrestamo)) + '</div></td>' +
            '<td>' + (f.it.devuelta ? '<div class="cell-main">' + esc(fmtFecha(f.it.fechaDevolucion)) + '</div><div class="cell-sub">' + esc(fmtHora(f.it.fechaDevolucion)) + '</div>' : '<span class="text-muted">—</span>') + '</td>' +
            '<td><div class="cell-main">' + esc(f.p.curso) + '</div></td><td class="cell-mono">' + esc(f.it.notebookId) + '</td><td>' + badgeItem(f.it) + '</td></tr>';
        }).join('') + '</tbody></table></div>'
        : emptyState('history', 'Sin historial', 'Este docente todavía no registra préstamos.')) +
      '</div>';
    return body;
  }

  function pintarHistorialDocente(ov, id) {
    if (!ov) return;
    var cuerpo = $('.modal-body', ov);
    if (!cuerpo) return;
    cuerpo.innerHTML = htmlHistorialDocente(id);
  }

  function abrirHistorialDocente(id) {
    var d = getDocente(id);
    if (!d) { toast('El docente no existe.', 'error'); return; }
    var ov = openModal({
      title: 'Historial de ' + nombreDocente(d),
      subtitle: 'Préstamos, devoluciones y daños asociados al perfil.',
      size: 'lg',
      icono: 'history',
      body: htmlHistorialDocente(id),
      footer: '<button type="button" class="btn btn-primary" data-close-modal>Cerrar</button>'
    });
    ov._danoContexto = { tipo: 'docente', id: id };
    ov._fotosDano = [];
  }

  /* =======================================================================
     VISTA: HISTORIAL
     ======================================================================= */

  /* Encabezado de tabla que alterna el orden al hacer clic.
     El orden se guarda en UI[scope].orden con el formato "campo-direccion". */
  function thOrden(scope, campo, etiqueta, actual, estilo) {
    var partes = String(actual || '').split('-');
    var activo = partes[0] === campo;
    var indicador = activo ? (partes[1] === 'desc' ? ' ▼' : ' ▲') : '';
    return '<th class="th-sort" data-action="ordenar" data-scope="' + scope + '" data-campo="' + campo + '"' +
      ' title="Ordenar por ' + esc(etiqueta.toLowerCase()) + '"' +
      ' style="cursor:pointer;user-select:none;' + (estilo || '') + '">' +
      esc(etiqueta) + indicador + '</th>';
  }

  /* Ordena una copia de las filas. Los valores nulos van siempre al final y
     la comparación de textos usa idioma español y orden numérico natural. */
  function ordenarFilas(filas, orden, comparadores) {
    var partes = String(orden || '').split('-');
    var campo = partes[0];
    var direccion = partes[1] === 'desc' ? 'desc' : 'asc';
    var comparador = comparadores[campo];
    if (!comparador) return filas.slice();
    return filas.slice().sort(function (a, b) {
      var va = comparador(a);
      var vb = comparador(b);
      if (va === null || va === undefined) return vb === null || vb === undefined ? 0 : 1;
      if (vb === null || vb === undefined) return -1;
      var resultado = (typeof va === 'number' && typeof vb === 'number')
        ? va - vb
        : String(va).localeCompare(String(vb), 'es', { numeric: true });
      return direccion === 'desc' ? -resultado : resultado;
    });
  }

  function filasHistorial(f) {
    var salida = [];
    DB.prestamos.forEach(function (p) {
      p.items.forEach(function (it) {
        if (f.docente && p.docenteId !== f.docente) return;
        if (f.carro && String(it.carro || p.carro) !== String(f.carro)) return;
        if (f.estado === 'pendiente' && it.devuelta) return;
        if (f.estado === 'devuelto' && !it.devuelta) return;
        var clave = claveFechaAR(p.fechaPrestamo);
        if (f.desde && clave < f.desde) return;
        if (f.hasta && clave > f.hasta) return;
        if (f.q) {
          var texto = normalizar([p.docenteNombre, p.docenteEmail, p.curso, it.notebookId, carrosDePrestamo(p).map(function (c) { return 'carro ' + c; }).join(' ')].join(' '));
          if (!texto.includes(normalizar(f.q))) return;
        }
        salida.push({ p: p, it: it });
      });
    });
    /* Historial: por defecto del préstamo más reciente al más antiguo.
       La consulta a MySQL también devuelve los préstamos en ese orden; este
       ordenamiento permite alternar columnas y aplicar el mismo criterio a la
       tabla, la paginación y las exportaciones. */
    return ordenarFilas(salida, f.orden || 'prestamo-desc', {
      prestamo: function (x) { return new Date(x.p.fechaPrestamo).getTime(); },
      devolucion: function (x) { return x.it.devuelta && x.it.fechaDevolucion ? new Date(x.it.fechaDevolucion).getTime() : null; },
      docente: function (x) { return x.p.docenteNombre; },
      curso: function (x) { return x.p.curso; },
      notebook: function (x) { return x.it.notebookId; },
      carro: function (x) { return Number(x.it.carro || x.p.carro) || 0; },
      estado: function (x) { return x.it.devuelta ? 1 : 0; }
    });
  }

  function resumenAvisos(p, it) {
    var avisos = (p.avisos || []).filter(function (a) {
      return !a.notebooks || !a.notebooks.length || a.notebooks.indexOf(it.notebookId) !== -1;
    });
    var enviados = avisos.filter(function (a) { return a.estado === 'enviado'; }).length;
    var preparados = avisos.filter(function (a) { return a.estado === 'preparado'; }).length;
    var fallidos = avisos.filter(function (a) { return a.estado === 'fallido'; }).length;
    if (!enviados && !preparados && !fallidos) return { html: '<span class="text-muted">—</span>', texto: '' };
    var partes = [];
    if (enviados) partes.push(enviados + ' enviado' + (enviados > 1 ? 's' : ''));
    if (preparados) partes.push(preparados + ' preparado' + (preparados > 1 ? 's' : ''));
    if (fallidos) partes.push(fallidos + ' fallido' + (fallidos > 1 ? 's' : ''));
    var html = '';
    if (enviados) html += '<span class="badge badge-ok">' + icon('mail') + enviados + ' enviado' + (enviados > 1 ? 's' : '') + '</span> ';
    if (preparados) html += '<span class="badge badge-warn">' + preparados + ' preparado' + (preparados > 1 ? 's' : '') + '</span> ';
    if (fallidos) html += '<span class="badge badge-danger">' + fallidos + ' fallido' + (fallidos > 1 ? 's' : '') + '</span>';
    return { html: html.trim(), texto: partes.join(', ') };
  }

  function renderHistorial() {
    if (SESION.rol !== 'admin') return renderInicio();
    var f = UI.historial;
    var filas = filasHistorial(f);
    var total = filas.length;
    var paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    var pagina = Math.min(Math.max(1, f.page), paginas);
    var visibles = filas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
    var hayFiltros = !!(f.docente || f.desde || f.hasta || f.carro || f.estado || f.q);

    var opcionesDocente = '<option value="">Todos los docentes</option>' + DB.docentes.slice().sort(function (a, b) {
      return (a.apellido || '').localeCompare(b.apellido || '', 'es');
    }).map(function (d) {
      return '<option value="' + esc(d.id) + '"' + (f.docente === d.id ? ' selected' : '') + '>' + esc(nombreDocente(d)) + '</option>';
    }).join('');

    var opcionesCarro = '<option value="">Todos los carros</option>';
    listaCarros().forEach(function (carro) {
      opcionesCarro += '<option value="' + carro.id + '"' + (String(carro.id) === String(f.carro) ? ' selected' : '') + '>' + esc(carro.nombre) + '</option>';
    });

    var html = pageHead('Historial de préstamos', 'Todas las operaciones registradas. El historial no se elimina automáticamente.',
      '<button type="button" class="btn btn-outline" data-action="reporte-historial-pdf">' + icon('printer') + 'Exportar PDF</button>' +
      '<button type="button" class="btn btn-outline" data-action="exportar-csv">' + icon('download') + 'Exportar CSV</button>');

    html += '<div class="card"><div class="card-body" style="padding-bottom:16px">' +
      '<form data-form="filtro-historial" novalidate>' +
      '<div class="form-grid-3" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">' +
      '<div class="field" style="grid-column:span 2;min-width:200px"><label for="hist-q">Buscar</label><div class="search-box">' + icon('search') +
      '<input id="hist-q" class="input" name="q" value="' + esc(f.q) + '" placeholder="Docente, notebook o curso…" autocomplete="off"></div></div>' +
      '<div class="field"><label for="hist-docente">Docente</label><select id="hist-docente" class="select" name="docente">' + opcionesDocente + '</select></div>' +
      '<div class="field"><label for="hist-carro">Carro</label><select id="hist-carro" class="select" name="carro">' + opcionesCarro + '</select></div>' +
      '<div class="field"><label for="hist-estado">Estado</label><select id="hist-estado" class="select" name="estado">' +
      '<option value=""' + (!f.estado ? ' selected' : '') + '>Todos</option>' +
      '<option value="pendiente"' + (f.estado === 'pendiente' ? ' selected' : '') + '>Pendiente de devolución</option>' +
      '<option value="devuelto"' + (f.estado === 'devuelto' ? ' selected' : '') + '>Devuelto</option>' +
      '</select></div>' +
      '<div class="field"><label for="hist-desde">Desde</label><input id="hist-desde" class="input" type="date" name="desde" value="' + esc(f.desde) + '"></div>' +
      '<div class="field"><label for="hist-hasta">Hasta</label><input id="hist-hasta" class="input" type="date" name="hasta" value="' + esc(f.hasta) + '"></div>' +
      '</div>' +
      '<div class="form-actions" style="margin-top:14px">' +
      '<button type="button" class="btn btn-ghost" data-action="limpiar-historial">Limpiar filtros</button>' +
      '<button type="submit" class="btn btn-dark">' + icon('filter') + 'Aplicar filtros</button>' +
      '</div></form></div>';

    var tabla = visibles.length ? '<div class="table-wrap"><table class="table"><thead><tr>' +
      thOrden('historial', 'prestamo', 'Préstamo', f.orden) +
      thOrden('historial', 'devolucion', 'Devolución', f.orden) +
      thOrden('historial', 'docente', 'Docente', f.orden) +
      thOrden('historial', 'curso', 'Curso', f.orden) +
      thOrden('historial', 'notebook', 'Notebook', f.orden) +
      thOrden('historial', 'carro', 'Carro', f.orden) +
      thOrden('historial', 'estado', 'Estado', f.orden) +
      '<th>Avisos</th><th style="text-align:right">Acciones</th>' +
      '</tr></thead><tbody>' +
      visibles.map(function (fila) {
        var p = fila.p;
        var it = fila.it;
        var avisos = resumenAvisos(p, it);
        return '<tr>' +
          '<td><div class="cell-main">' + esc(fmtFecha(p.fechaPrestamo)) + '</div><div class="cell-sub">' + esc(fmtHora(p.fechaPrestamo)) + '</div></td>' +
          '<td>' + (it.devuelta ? '<div class="cell-main">' + esc(fmtFecha(it.fechaDevolucion)) + '</div><div class="cell-sub">' + esc(fmtHora(it.fechaDevolucion)) + '</div>' : '<span class="text-muted">—</span>') + '</td>' +
          '<td><div class="cell-main">' + esc(p.docenteNombre) + '</div><div class="cell-sub">' + esc(p.docenteEmail || '') + marcaDemo(p) + '</div></td>' +
          '<td><div class="cell-main">' + esc(p.curso) + '</div></td>' +
          '<td class="cell-mono">' + esc(it.notebookId) + '</td>' +
          '<td>' + esc(nombreCarro(it.carro || p.carro)) + '</td>' +
          '<td>' + badgeItem(it) + '</td>' +
          '<td>' + avisos.html + '</td>' +
          '<td><div class="cell-actions">' +
          (!it.devuelta ? '<button type="button" class="btn btn-success btn-sm" data-action="devolver" data-prestamo="' + esc(p.id) + '" data-notebook="' + esc(it.notebookId) + '">' + icon('undo') + 'Devolver</button>' :
            '<button type="button" class="btn btn-danger-soft btn-sm" data-action="eliminar-prestamo" data-prestamo="' + esc(p.id) + '" title="Elimina el préstamo completo">' + icon('trash') + 'Eliminar préstamo</button>') +
          '</div></td></tr>';
      }).join('') + '</tbody></table></div>' + paginaHTML(total, pagina, 'historial') :
      emptyState('history', 'Sin resultados', hayFiltros ? 'Ningún registro coincide con los filtros seleccionados.' : 'Todavía no se registraron préstamos.');

    html += tabla + '</div>';

    return html;
  }

  function exportarHistorialCSV() {
    var filas = filasHistorial(UI.historial);
    if (!filas.length) {
      toast('No hay registros para exportar con los filtros actuales.', 'warning');
      return;
    }
    var encabezados = ['Fecha prestamo', 'Hora prestamo', 'Fecha devolucion', 'Hora devolucion', 'Docente', 'Correo', 'Curso', 'Notebook', 'Carro', 'Estado', 'Avisos'];
    function celda(v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }
    var lineas = [encabezados.map(celda).join(';')];
    filas.forEach(function (fila) {
      var p = fila.p;
      var it = fila.it;
      lineas.push([
        fmtFecha(p.fechaPrestamo), fmtHora(p.fechaPrestamo),
        it.devuelta ? fmtFecha(it.fechaDevolucion) : '', it.devuelta ? fmtHora(it.fechaDevolucion) : '',
        p.docenteNombre, p.docenteEmail || '', p.curso, it.notebookId, nombreCarro(it.carro || p.carro),
        it.devuelta ? 'Devuelto' : 'Pendiente',
        resumenAvisos(p, it).texto
      ].map(celda).join(';'));
    });
    var csv = '\uFEFF' + lineas.join('\r\n');
    descargar('historial-prestamos-' + claveFechaAR(new Date()) + '.csv', csv, 'text/csv;charset=utf-8');
    toast('Se descargaron ' + filas.length + ' ' + plural(filas.length, 'registro', 'registros') + ' en formato CSV.', 'success');
  }

  function accionEliminarPrestamo(prestamoId) {
    var p = DB.prestamos.find(function (x) { return x.id === prestamoId; });
    if (!p) { toast('El préstamo no existe.', 'error'); return; }
    if (p.items.some(function (i) { return !i.devuelta; })) {
      toast('No se puede eliminar un préstamo con equipos pendientes. Registrá primero las devoluciones.', 'warning');
      return;
    }
    confirmDialog({
      title: 'Eliminar registro del historial',
      subtitle: 'Esta acción no se puede deshacer.',
      icono: 'trash',
      danger: true,
      confirmText: 'Eliminar registro',
      message: '¿Estás seguro de que querés eliminar este préstamo del historial?',
      details: '<ul><li><strong>Docente:</strong> ' + esc(p.docenteNombre) + '</li>' +
        '<li><strong>Curso:</strong> ' + esc(p.curso) + '</li>' +
        '<li><strong>Equipos:</strong> ' + esc(p.items.map(function (i) { return i.notebookId; }).join(', ')) + '</li>' +
        '<li><strong>Fecha:</strong> ' + esc(fmtFechaHora(p.fechaPrestamo)) + '</li></ul>',
      secondWarning: {
        title: 'Segunda advertencia',
        message: 'Se eliminará el préstamo completo del historial, incluidos sus ' + p.items.length + ' ' + esc(plural(p.items.length, 'equipo', 'equipos')) + '. Esta acción no se puede deshacer.',
        confirmText: 'Sí, eliminar definitivamente'
      }
    }).then(function (ok) {
      if (!ok) return;
      var res = eliminarPrestamoCerrado(prestamoId);
      if (!res.ok) { toast(res.error, 'error'); return; }
      toast('El registro fue eliminado del historial.', 'success');
      renderRoute();
      actualizarChrome();
    });
  }

  /* =======================================================================
     VISTA: AVISOS
     ======================================================================= */

  function todosLosAvisos() {
    var lista = [];
    DB.prestamos.forEach(function (p) {
      (p.avisos || []).forEach(function (a) {
        lista.push({ prestamo: p, aviso: a });
      });
    });
    return lista.sort(function (a, b) { return new Date(b.aviso.fecha) - new Date(a.aviso.fecha); });
  }

  function filtrarAvisos(f) {
    return todosLosAvisos().filter(function (x) {
      var a = x.aviso;
      var p = x.prestamo;
      if (f.estado && a.estado !== f.estado) return false;
      if (f.docente && p.docenteId !== f.docente) return false;
      if (f.desde && claveFechaAR(a.fecha) < f.desde) return false;
      if (f.hasta && claveFechaAR(a.fecha) > f.hasta) return false;
      if (f.q) {
        var texto = normalizar([p.docenteNombre, p.docenteEmail, p.curso, a.asunto, a.email,
          (a.notebooks || []).join(' '), a.cuerpo || '', a.error || ''].join(' '));
        if (!texto.includes(normalizar(f.q))) return false;
      }
      return true;
    });
  }

  function badgeAviso(estado) {
    if (estado === 'enviado') return '<span class="badge badge-ok">' + icon('check') + 'Enviado</span>';
    if (estado === 'preparado') return '<span class="badge badge-warn">' + icon('clock') + 'Preparado</span>';
    return '<span class="badge badge-danger">' + icon('alert') + 'Fallido</span>';
  }

  function metodoAviso(metodo) {
    if (metodo === 'emailjs') return 'EmailJS (anterior)';
    if (metodo === 'mailto') return 'Programa de correo';
    return 'Sistema';
  }

  function renderAvisos() {
    if (SESION.rol !== 'admin') return renderInicio();
    var f = UI.avisos;
    var todos = todosLosAvisos();
    var filas = filtrarAvisos(f);
    var total = filas.length;
    var paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    var pagina = Math.min(Math.max(1, f.page), paginas);
    var visibles = filas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
    var enviados = todos.filter(function (x) { return x.aviso.estado === 'enviado'; }).length;
    var preparados = todos.filter(function (x) { return x.aviso.estado === 'preparado'; }).length;
    var fallidos = todos.filter(function (x) { return x.aviso.estado === 'fallido'; }).length;

    var opcionesDocente = '<option value="">Todos los docentes</option>' + DB.docentes.slice().sort(function (a, b) {
      return (a.apellido || '').localeCompare(b.apellido || '', 'es');
    }).map(function (d) {
      return '<option value="' + esc(d.id) + '"' + (f.docente === d.id ? ' selected' : '') + '>' + esc(nombreDocente(d)) + '</option>';
    }).join('');

    var html = pageHead('Avisos', 'Registro de los correos preparados para los docentes y su estado.',
      '<button type="button" class="btn btn-outline" data-action="exportar-avisos-pdf">' + icon('printer') + 'PDF</button>' +
      '<button type="button" class="btn btn-outline" data-action="exportar-avisos-csv">' + icon('download') + 'CSV</button>');

    html += '<div class="stats-strip">' +
      '<span class="stat-pill">' + icon('mail') + 'Total registrados: <strong>' + todos.length + '</strong></span>' +
      '<span class="stat-pill" style="--pill-color:var(--ok)">' + icon('check-circle') + 'Enviados: <strong>' + enviados + '</strong></span>' +
      '<span class="stat-pill warn">' + icon('clock') + 'Preparados: <strong>' + preparados + '</strong></span>' +
      '<span class="stat-pill red">' + icon('alert') + 'Fallidos: <strong>' + fallidos + '</strong></span>' +
      '</div>';

    html += '<div class="card"><div class="card-body" style="padding-bottom:16px">' +
      '<form data-form="filtro-avisos" novalidate>' +
      '<div class="form-grid-3" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">' +
      '<div class="field" style="grid-column:span 2;min-width:200px"><label for="av-q">Buscar</label><div class="search-box">' + icon('search') +
      '<input id="av-q" class="input" name="q" value="' + esc(f.q) + '" placeholder="Docente, asunto, correo o notebook…" autocomplete="off"></div></div>' +
      '<div class="field"><label for="av-docente">Docente</label><select id="av-docente" class="select" name="docente">' + opcionesDocente + '</select></div>' +
      '<div class="field"><label for="av-estado">Estado</label><select id="av-estado" class="select" name="estado">' +
      '<option value=""' + (!f.estado ? ' selected' : '') + '>Todos</option>' +
      '<option value="enviado"' + (f.estado === 'enviado' ? ' selected' : '') + '>Enviado</option>' +
      '<option value="preparado"' + (f.estado === 'preparado' ? ' selected' : '') + '>Preparado</option>' +
      '<option value="fallido"' + (f.estado === 'fallido' ? ' selected' : '') + '>Fallido</option>' +
      '</select></div>' +
      '<div class="field"><label for="av-desde">Desde</label><input id="av-desde" class="input" type="date" name="desde" value="' + esc(f.desde) + '"></div>' +
      '<div class="field"><label for="av-hasta">Hasta</label><input id="av-hasta" class="input" type="date" name="hasta" value="' + esc(f.hasta) + '"></div>' +
      '</div>' +
      '<div class="form-actions" style="margin-top:14px">' +
      '<button type="button" class="btn btn-ghost" data-action="limpiar-avisos">Limpiar filtros</button>' +
      '<button type="submit" class="btn btn-dark">' + icon('filter') + 'Aplicar filtros</button>' +
      '</div></form></div>';

    var tabla = visibles.length ? '<div class="table-wrap"><table class="table"><thead><tr>' +
      '<th>Fecha</th><th>Docente</th><th>Asunto</th><th>Notebooks</th><th>Método</th><th>Estado</th><th style="text-align:right">Acciones</th>' +
      '</tr></thead><tbody>' +
      visibles.map(function (x) {
        var a = x.aviso;
        var p = x.prestamo;
        return '<tr>' +
          '<td><div class="cell-main">' + esc(fmtFecha(a.fecha)) + '</div><div class="cell-sub">' + esc(fmtHora(a.fecha)) + '</div></td>' +
          '<td><div class="cell-main">' + esc(p.docenteNombre) + '</div><div class="cell-sub">' + esc(a.email || p.docenteEmail || '') + '</div></td>' +
          '<td><div class="cell-main" style="max-width:280px;white-space:normal">' + esc(a.asunto) + '</div>' +
          (a.error ? '<div class="cell-sub" style="color:var(--danger)">' + esc(a.error) + '</div>' : '') + '</td>' +
          '<td><div class="cell-mono" style="font-size:12px;max-width:220px;white-space:normal">' + esc((a.notebooks || []).join(', ') || '—') + '</div></td>' +
          '<td>' + esc(metodoAviso(a.metodo)) + '</td>' +
          '<td>' + badgeAviso(a.estado) + '</td>' +
          '<td><div class="cell-actions">' +
          '<button type="button" class="btn btn-outline btn-sm" data-action="detalle-prestamo" data-prestamo="' + esc(p.id) + '">' + icon('eye') + 'Ver préstamo</button>' +
          '</div></td></tr>';
      }).join('') + '</tbody></table></div>' + paginaHTML(total, pagina, 'avisos') :
      emptyState('mail', 'Sin avisos registrados', 'Todavía no se prepararon avisos o ninguno coincide con los filtros seleccionados.');

    html += tabla + '</div>';
    return html;
  }

  function exportarAvisosCSV() {
    var filas = filtrarAvisos(UI.avisos);
    if (!filas.length) { toast('No hay avisos para exportar con los filtros actuales.', 'warning'); return; }
    descargarCSV('avisos', ['Fecha', 'Hora', 'Docente', 'Correo', 'Curso', 'Asunto', 'Notebooks', 'Metodo', 'Estado', 'Error'],
      filas.map(function (x) {
        var a = x.aviso;
        var p = x.prestamo;
        return [fmtFecha(a.fecha), fmtHora(a.fecha), p.docenteNombre, a.email || p.docenteEmail || '', p.curso,
          a.asunto, (a.notebooks || []).join(', '), metodoAviso(a.metodo), a.estado, a.error || ''];
      }));
    toast('Se descargaron ' + filas.length + ' ' + plural(filas.length, 'aviso', 'avisos') + ' en formato CSV.', 'success');
  }

  /* =======================================================================
     VISTA: REPORTES
     ======================================================================= */

  function tablaImpresion(encabezados, filas, clase) {
    return '<table class="print-table ' + (clase || '') + '"><thead><tr>' +
      encabezados.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') +
      '</tr></thead><tbody>' +
      filas.map(function (fila) {
        return '<tr>' + fila.map(function (celda) {
          return '<td>' + (celda == null ? '' : String(celda)) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table>';
  }

  function renderReportes() {
    if (SESION.rol !== 'admin') return renderInicio();
    var html = pageHead('Reportes', 'Exportá la información del sistema a PDF (para imprimir) o CSV (para planillas de cálculo).', '');

    var tarjetas = [
      { icono: 'grid', titulo: 'Reporte general', texto: 'Resumen del inventario, préstamos pendientes, avisos y actividad reciente en una sola hoja.', acciones:
        '<button type="button" class="btn btn-primary btn-sm" data-action="reporte-general-pdf">' + icon('printer') + 'Generar PDF</button>' },
      { icono: 'laptop', titulo: 'Inventario completo', texto: 'Los ' + DB.notebooks.length + ' equipos con su carro, estado y docente actual.', acciones:
        '<button type="button" class="btn btn-outline btn-sm" data-action="reporte-inventario-pdf">' + icon('printer') + 'PDF</button>' +
        '<button type="button" class="btn btn-outline btn-sm" data-action="reporte-inventario-csv">' + icon('download') + 'CSV</button>' },
      { icono: 'clock', titulo: 'Préstamos pendientes', texto: 'Equipos sin devolver, ordenados por antigüedad, con docente y curso.', acciones:
        '<button type="button" class="btn btn-outline btn-sm" data-action="reporte-pendientes-pdf">' + icon('printer') + 'PDF</button>' +
        '<button type="button" class="btn btn-outline btn-sm" data-action="reporte-pendientes-csv">' + icon('download') + 'CSV</button>' },
      { icono: 'history', titulo: 'Historial de préstamos', texto: 'Historial completo o filtrado, con fechas de retiro y devolución.', acciones:
        '<button type="button" class="btn btn-outline btn-sm" data-action="reporte-historial-pdf">' + icon('printer') + 'PDF</button>' +
        '<button type="button" class="btn btn-outline btn-sm" data-action="exportar-csv">' + icon('download') + 'CSV</button>' },
      { icono: 'mail', titulo: 'Avisos', texto: 'Correos preparados para los docentes, con su destinatario, asunto y estado.', acciones:
        '<button type="button" class="btn btn-outline btn-sm" data-action="exportar-avisos-pdf">' + icon('printer') + 'PDF</button>' +
        '<button type="button" class="btn btn-outline btn-sm" data-action="exportar-avisos-csv">' + icon('download') + 'CSV</button>' },
      { icono: 'users', titulo: 'Docentes', texto: 'Perfiles habilitados, cursos asignados y equipos que tienen en uso.', acciones:
        '<button type="button" class="btn btn-outline btn-sm" data-action="reporte-docentes-pdf">' + icon('printer') + 'PDF</button>' +
        '<button type="button" class="btn btn-outline btn-sm" data-action="reporte-docentes-csv">' + icon('download') + 'CSV</button>' }
    ];

    html += '<div class="report-grid">' + tarjetas.map(function (t) {
      return '<div class="card report-card"><div class="config-icon">' + icon(t.icono) + '</div>' +
        '<div class="report-card-body"><h3>' + esc(t.titulo) + '</h3><p>' + esc(t.texto) + '</p>' +
        '<div class="flex gap-2 flex-wrap">' + t.acciones + '</div></div></div>';
    }).join('') + '</div>';

    html += '<div class="form-note info" style="margin-top:18px">' + icon('info') +
      '<div>Los PDF se generan con la impresión del navegador: elegí <strong>Guardar como PDF</strong> en el destino de impresión. No se instala ninguna librería externa.</div></div>';

    return html;
  }

  function datosResumenReporte() {
    var inv = inventario();
    var pend = itemsPendientes();
    var vencidos = pend.filter(function (x) { return diasDesde(x.prestamo.fechaPrestamo) > 0; }).length;
    return {
      inv: inv,
      pend: pend,
      vencidos: vencidos,
      activos: prestamosConPendientes(),
      avisos: todosLosAvisos()
    };
  }

  function reporteGeneralPDF() {
    var d = datosResumenReporte();
    var avisosPreparados = d.avisos.filter(function (x) { return x.aviso.estado === 'preparado' || x.aviso.estado === 'enviado'; }).length;
    var filasCarros = listaCarros().map(function (c) {
      var nbs = notebooksDeCarro(c.id);
      var disp = nbs.filter(function (n) { return n.estado === 'disponible'; }).length;
      return [esc(c.nombre), String(nbs.length), String(disp), String(nbs.length - disp)];
    });
    var docentesConEquipos = DB.docentes.filter(function (doc) { return pendientesDeDocente(doc.id).length; })
      .sort(function (a, b) { return (a.apellido || '').localeCompare(b.apellido || '', 'es'); })
      .map(function (doc) {
        var items = pendientesDeDocente(doc.id);
        return [esc(nombreDocente(doc)), esc((doc.cursos || []).join(', ')), String(items.length),
          esc(Array.from(new Set(items.map(function (x) { return x.item.notebookId; }))).join(', '))];
      });
    var ultimos = DB.prestamos.slice().sort(function (a, b) { return new Date(b.fechaPrestamo) - new Date(a.fechaPrestamo); }).slice(0, 15)
      .map(function (p) {
        return [esc(fmtFechaHora(p.fechaPrestamo)), esc(p.docenteNombre), esc(p.curso),
          esc(p.items.map(function (i) { return i.notebookId; }).join(', ')), esc(p.items.some(function (i) { return !i.devuelta; }) ? 'Pendiente' : 'Devuelto')];
      });

    var cuerpo = '<h2>Resumen general</h2>' +
      '<div class="print-stats">' +
      '<div><strong>' + d.inv.total + '</strong><span>Notebooks</span></div>' +
      '<div><strong>' + d.inv.disponibles + '</strong><span>Disponibles</span></div>' +
      '<div><strong>' + d.inv.prestadas + '</strong><span>Prestadas</span></div>' +
      '<div><strong>' + d.pend.length + '</strong><span>Equipos pendientes</span></div>' +
      '<div><strong>' + d.vencidos + '</strong><span>Con demora</span></div>' +
      '<div><strong>' + avisosPreparados + '</strong><span>Avisos preparados</span></div>' +
      '</div>' +
      '<p class="print-text">Política vigente: ' +
      (DB.config.politica.bloquearVencidos ? 'se bloquean nuevos préstamos a docentes con equipos vencidos' : 'no se bloquean préstamos por equipos vencidos') +
      '. Límite por docente: ' + (Number(DB.config.politica.limitePorDocente) > 0 ? DB.config.politica.limitePorDocente + ' notebooks' : 'sin límite') + '.</p>' +
      '<h3>Estado por carro</h3>' + tablaImpresion(['Carro', 'Equipos', 'Disponibles', 'Prestados'], filasCarros, 'compact') +
      '<h3>Docentes con equipos en uso</h3>' + (docentesConEquipos.length ? tablaImpresion(['Docente', 'Cursos', 'Equipos', 'Notebooks'], docentesConEquipos, 'compact') : '<p class="print-text">Sin equipos pendientes.</p>') +
      '<h3>Últimos préstamos registrados</h3>' + (ultimos.length ? tablaImpresion(['Fecha', 'Docente', 'Curso', 'Notebooks', 'Estado'], ultimos, 'compact') : '<p class="print-text">Sin préstamos registrados.</p>');

    imprimirHTML(documentoImpresion('Reporte general', listaCarros().length + ' carros · ' + DB.notebooks.length + ' notebooks', cuerpo));
  }

  function reporteInventarioPDF() {
    var filas = DB.notebooks.slice().sort(function (a, b) {
      return (Number(a.carro) - Number(b.carro)) || (Number(a.numero) - Number(b.numero));
    }).map(function (nb) {
      var info = infoActualNotebook(nb);
      return [esc(nb.serie || nb.id), esc(nb.id), esc(nombreCarro(nb.carro)), esc(nb.estado === 'prestada' ? 'Prestada' : 'Disponible'),
        info ? esc(info.docente) : '—', info ? esc(info.curso) : '—'];
    });
    var inv = inventario();
    var cuerpo = '<h2>Inventario de notebooks</h2>' +
      '<p class="print-text">' + inv.total + ' equipos · ' + inv.disponibles + ' disponibles · ' + inv.prestadas + ' prestadas · ' + listaCarros().length + ' carros.</p>' +
      tablaImpresion(['Número de serie', 'Notebook', 'Carro', 'Estado', 'Docente actual', 'Curso'], filas, 'compact');
    imprimirHTML(documentoImpresion('Inventario completo', inv.total + ' equipos', cuerpo));
  }

  function reporteInventarioCSV() {
    var filas = DB.notebooks.slice().sort(function (a, b) {
      return (Number(a.carro) - Number(b.carro)) || (Number(a.numero) - Number(b.numero));
    }).map(function (nb) {
      var info = infoActualNotebook(nb);
      return [nb.serie || nb.id, nb.id, nb.nombre || '', nb.modelo || '', nombreCarro(nb.carro),
        nb.estado === 'prestada' ? 'Prestada' : 'Disponible',
        info ? info.docente : '', info ? info.curso : '', info ? info.prestamo.id : ''];
    });
    descargarCSV('inventario-notebooks', ['Número de serie', 'Notebook', 'Nombre', 'Modelo', 'Carro', 'Estado', 'Docente actual', 'Curso', 'Prestamo'], filas);
    toast('Se descargó el inventario completo en CSV.', 'success');
  }

  function filasPendientesReporte() {
    return itemsPendientes().sort(function (a, b) { return new Date(a.prestamo.fechaPrestamo) - new Date(b.prestamo.fechaPrestamo); });
  }

  function reportePendientesPDF() {
    var filas = filasPendientesReporte().map(function (x) {
      var dias = diasDesde(x.prestamo.fechaPrestamo);
      return [esc(x.item.notebookId), esc(x.prestamo.docenteNombre), esc(x.prestamo.curso), esc(nombreCarro(x.item.carro || x.prestamo.carro)),
        esc(fmtFecha(x.prestamo.fechaPrestamo)), dias > 0 ? dias + ' ' + plural(dias, 'día', 'días') : 'Hoy'];
    });
    var cuerpo = '<h2>Préstamos pendientes de devolución</h2>' +
      '<p class="print-text">' + filas.length + ' ' + plural(filas.length, 'equipo pendiente', 'equipos pendientes') + ' al ' + esc(fmtFechaHora(new Date())) + '.</p>' +
      (filas.length ? tablaImpresion(['Notebook', 'Docente', 'Curso', 'Carro', 'Retiro', 'Antigüedad'], filas, 'compact') : '<p class="print-text">No hay equipos pendientes.</p>');
    imprimirHTML(documentoImpresion('Préstamos pendientes', filas.length + ' equipos', cuerpo));
  }

  function reportePendientesCSV() {
    var filas = filasPendientesReporte();
    if (!filas.length) { toast('No hay equipos pendientes para exportar.', 'warning'); return; }
    descargarCSV('prestamos-pendientes', ['Notebook', 'Docente', 'Correo', 'Curso', 'Carro', 'Fecha prestamo', 'Dias'],
      filas.map(function (x) {
        return [x.item.notebookId, x.prestamo.docenteNombre, x.prestamo.docenteEmail || '', x.prestamo.curso,
          nombreCarro(x.item.carro || x.prestamo.carro), fmtFechaHora(x.prestamo.fechaPrestamo), diasDesde(x.prestamo.fechaPrestamo)];
      }));
    toast('Se descargaron ' + filas.length + ' ' + plural(filas.length, 'equipo pendiente', 'equipos pendientes') + ' en CSV.', 'success');
  }

  function resumenFiltrosHistorial() {
    var f = UI.historial;
    var partes = [];
    if (f.docente) { var d = getDocente(f.docente); if (d) partes.push('Docente: ' + nombreDocente(d)); }
    if (f.carro) partes.push('Carro: ' + nombreCarro(f.carro));
    if (f.estado) partes.push('Estado: ' + (f.estado === 'pendiente' ? 'Pendiente' : 'Devuelto'));
    if (f.desde) partes.push('Desde: ' + fmtFecha(f.desde));
    if (f.hasta) partes.push('Hasta: ' + fmtFecha(f.hasta));
    if (f.q) partes.push('Búsqueda: "' + f.q + '"');
    return partes.length ? partes.join(' · ') : 'Sin filtros aplicados';
  }

  function reporteHistorialPDF() {
    var filas = filasHistorial(UI.historial);
    var cuerpo = '<h2>Historial de préstamos</h2>' +
      '<p class="print-text">' + esc(resumenFiltrosHistorial()) + ' · ' + filas.length + ' ' + esc(plural(filas.length, 'registro', 'registros')) + '.</p>' +
      (filas.length ? tablaImpresion(['Retiro', 'Devolución', 'Docente', 'Curso', 'Notebook', 'Carro', 'Estado', 'Avisos'],
        filas.map(function (fila) {
          var p = fila.p;
          var it = fila.it;
          return [esc(fmtFechaHora(p.fechaPrestamo)),
            it.devuelta ? esc(fmtFechaHora(it.fechaDevolucion)) : '—',
            esc(p.docenteNombre), esc(p.curso), esc(it.notebookId), esc(nombreCarro(it.carro || p.carro)),
            it.devuelta ? 'Devuelto' : 'Pendiente', esc(resumenAvisos(p, it).texto)];
        }), 'compact') : '<p class="print-text">Sin registros para los filtros seleccionados.</p>');
    imprimirHTML(documentoImpresion('Historial de préstamos', filas.length + ' registros', cuerpo));
  }

  function reporteAvisosPDF() {
    var filas = filtrarAvisos(UI.avisos);
    var cuerpo = '<h2>Avisos</h2>' +
      '<p class="print-text">' + filas.length + ' ' + esc(plural(filas.length, 'aviso registrado', 'avisos registrados')) + '.</p>' +
      (filas.length ? tablaImpresion(['Fecha', 'Docente', 'Correo', 'Curso', 'Asunto', 'Notebooks', 'Método', 'Estado'],
        filas.map(function (x) {
          var a = x.aviso;
          var p = x.prestamo;
          return [esc(fmtFechaHora(a.fecha)), esc(p.docenteNombre), esc(a.email || p.docenteEmail || ''),
            esc(p.curso), esc(a.asunto), esc((a.notebooks || []).join(', ')), esc(metodoAviso(a.metodo)), esc(a.estado)];
        }), 'compact') : '<p class="print-text">Sin avisos registrados para los filtros seleccionados.</p>');
    imprimirHTML(documentoImpresion('Avisos', filas.length + ' avisos', cuerpo));
  }

  function reporteDocentesPDF() {
    var filas = DB.docentes.slice().sort(function (a, b) { return (a.apellido || '').localeCompare(b.apellido || '', 'es'); })
      .map(function (d) {
        var enUso = pendientesDeDocente(d.id);
        var vencidos = pendientesVencidosDocente(d.id).length;
        return [esc(nombreDocente(d)), esc(d.email), esc((d.cursos || []).join(', ')),
          d.activo ? 'Activo' : 'Inactivo', String(enUso.length), String(vencidos)];
      });
    var cuerpo = '<h2>Docentes</h2>' +
      '<p class="print-text">' + DB.docentes.length + ' perfiles · ' + DB.docentes.filter(function (d) { return d.activo; }).length + ' activos.</p>' +
      tablaImpresion(['Docente', 'Correo', 'Cursos', 'Estado', 'Equipos en uso', 'Vencidos'], filas, 'compact');
    imprimirHTML(documentoImpresion('Docentes', DB.docentes.length + ' perfiles', cuerpo));
  }

  function reporteDocentesCSV() {
    descargarCSV('docentes', ['Docente', 'Nombre', 'Apellido', 'Correo', 'Cursos', 'Estado', 'Equipos en uso', 'Vencidos'],
      DB.docentes.map(function (d) {
        return [nombreDocente(d), d.nombre, d.apellido, d.email, (d.cursos || []).join(', '),
          d.activo ? 'Activo' : 'Inactivo', pendientesDeDocente(d.id).length, pendientesVencidosDocente(d.id).length];
      }));
    toast('Se descargó el listado de docentes en CSV.', 'success');
  }

  /* =======================================================================
     COMPROBANTE IMPRIMIBLE Y FIRMA EN PANTALLA
     ======================================================================= */

  function comprobanteCuerpoHTML(p, firmaData) {
    var filas = p.items.map(function (it) {
      return [esc(it.notebookId), esc(nombreCarro(it.carro || p.carro)),
        it.devuelta ? 'Devuelta' : 'Pendiente',
        it.devuelta ? esc(fmtFecha(it.fechaDevolucion)) : '—'];
    });
    return '<div class="rcpt">' +
      '<div class="rcpt-head">' +
      '<div class="rcpt-school"><div class="rcpt-mark">35</div><div><strong>' + esc(DB.config.institucion.nombre) + '</strong>' +
      '<span>' + esc(DB.config.institucion.area) + '</span></div></div>' +
      '<div class="rcpt-num"><strong>Comprobante de préstamo</strong><span>N.º ' + esc(p.id) + '</span>' +
      '<span>' + esc(fmtFechaHora(p.fechaPrestamo)) + '</span></div></div>' +
      '<div class="rcpt-grid">' +
      '<div class="rcpt-field"><span>Docente</span><strong>' + esc(p.docenteNombre) + '</strong></div>' +
      '<div class="rcpt-field"><span>Correo</span><strong>' + esc(p.docenteEmail || '—') + '</strong></div>' +
      '<div class="rcpt-field"><span>Curso</span><strong>' + esc(p.curso) + '</strong></div>' +
      '<div class="rcpt-field"><span>Carro</span><strong>' + esc(etiquetaCarros(p)) + '</strong></div>' +
      '<div class="rcpt-field"><span>Equipos</span><strong>' + p.items.length + '</strong></div>' +
      '<div class="rcpt-field"><span>Estado</span><strong>' + (p.estado === 'cerrado' ? 'Devuelto' : 'Activo') + '</strong></div>' +
      (p.observaciones ? '<div class="rcpt-field span-2"><span>Observaciones</span><strong>' + esc(p.observaciones) + '</strong></div>' : '') +
      '</div>' +
      tablaImpresion(['Notebook', 'Carro', 'Estado', 'Devolución'], filas, 'compact rcpt-table') +
      '<p class="rcpt-legal">El/la docente firmante declara haber recibido los equipos detallados en este comprobante y se compromete a devolverlos en las condiciones en que fueron entregados. Ante cualquier inconveniente, comunicarse con el Taller de Espacios Digitales.</p>' +
      '<div class="rcpt-signs">' +
      '<div class="rcpt-sign"><div class="rcpt-sign-line">' + (firmaData ? '<img src="' + firmaData + '" alt="Firma del docente">' : '') + '</div>' +
      '<strong>' + esc(p.docenteNombre) + '</strong><span>Docente · ' + esc(p.curso) + '</span></div>' +
      '<div class="rcpt-sign"><div class="rcpt-sign-line"></div>' +
      '<strong>Taller de Espacios Digitales</strong><span>Entrega · ' + esc(DB.config.institucion.nombre) + '</span></div>' +
      '</div>' +
      '<p class="rcpt-foot">Comprobante generado por NetbooksLa35 · ' + esc(fmtFechaHora(new Date())) + '</p>' +
      '</div>';
  }

  function configurarFirma(ov, canvas, dataInicial) {
    if (!ov || !canvas) return;
    var ancho = Math.max(240, Math.round(canvas.clientWidth || canvas.parentElement.clientWidth || 560));
    var alto = 170;
    var ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(ancho * ratio);
    canvas.height = Math.round(alto * ratio);
    canvas.style.height = alto + 'px';
    var ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#171717';
    ov._firmaCanvas = canvas;
    ov._firmaCtx = ctx;
    ov._firmaVacia = true;
    ov._firmaLimpiada = false;
    var hint = $('.firma-hint', ov);

    if (dataInicial) {
      var img = new Image();
      img.onload = function () {
        try {
          ctx.clearRect(0, 0, ancho, alto);
          ctx.drawImage(img, 0, 0, ancho, alto);
          ov._firmaVacia = false;
          if (hint) hint.style.display = 'none';
        } catch (e) { /* firma no disponible */ }
      };
      img.src = dataInicial;
    }

    var dibujando = false;
    var ultimo = null;
    function posicion(evento) {
      var rect = canvas.getBoundingClientRect();
      return { x: evento.clientX - rect.left, y: evento.clientY - rect.top };
    }
    canvas.addEventListener('pointerdown', function (evento) {
      evento.preventDefault();
      dibujando = true;
      ultimo = posicion(evento);
      ov._firmaVacia = false;
      ov._firmaLimpiada = false;
      if (hint) hint.style.display = 'none';
      if (canvas.setPointerCapture) canvas.setPointerCapture(evento.pointerId);
    });
    canvas.addEventListener('pointermove', function (evento) {
      if (!dibujando) return;
      evento.preventDefault();
      var pto = posicion(evento);
      ctx.beginPath();
      ctx.moveTo(ultimo.x, ultimo.y);
      ctx.lineTo(pto.x, pto.y);
      ctx.stroke();
      ultimo = pto;
    });
    function terminar() { dibujando = false; }
    canvas.addEventListener('pointerup', terminar);
    canvas.addEventListener('pointercancel', terminar);
    canvas.addEventListener('pointerleave', function (evento) {
      if (dibujando && evento.buttons === 0) terminar();
    });
  }

  function inicializarFirma(ov) {
    if (!ov) return;
    var canvas = ov._firmaCanvas || $('#firma-canvas', ov);
    configurarFirma(ov, canvas, ov._firmaInicial || null);
  }

  function limpiarFirma(ov) {
    if (!ov || !ov._firmaCtx || !ov._firmaCanvas) return;
    var canvas = ov._firmaCanvas;
    var ctx = ov._firmaCtx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    ov._firmaVacia = true;
    ov._firmaLimpiada = true;
    var hint = $('.firma-hint', ov);
    if (hint) hint.style.display = '';
  }

  function firmaDataUrl(ov) {
    if (!ov || !ov._firmaCanvas || ov._firmaVacia) return null;
    try { return ov._firmaCanvas.toDataURL('image/png'); } catch (e) { return null; }
  }

  function abrirComprobante(prestamoId) {
    var p = DB.prestamos.find(function (x) { return x.id === prestamoId; });
    if (!p) { toast('No se encontró el préstamo.', 'error'); return; }
    var docente = getDocente(p.docenteId);
    var firmaGuardada = (p.comprobante && p.comprobante.firma) || (docente && docente.firma) || null;
    var body = '<div class="receipt-preview">' + comprobanteCuerpoHTML(p, firmaGuardada) + '</div>' +
      '<div class="firma-box"><div class="firma-head"><div><strong>Firma del docente</strong>' +
      '<span>Firmá con el mouse o con el dedo sobre el recuadro. La firma se incluye en el comprobante impreso y queda guardada en el perfil del docente.</span></div>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-action="firma-limpiar">' + icon('refresh') + 'Limpiar firma</button></div>' +
      '<div class="firma-canvas-wrap"><canvas id="firma-canvas" class="firma-canvas" aria-label="Firma del docente"></canvas>' +
      '<span class="firma-hint">Firmá aquí</span></div></div>' +
      '<div class="form-note info">' + icon('info') + '<div>El botón <strong>Imprimir / PDF</strong> abre la impresión del navegador. Elegí <strong>Guardar como PDF</strong> para archivar el comprobante. La firma se guarda en el préstamo y en el perfil del docente.</div></div>';

    var ov = openModal({
      title: 'Comprobante de préstamo',
      subtitle: 'Recibo para el docente · ' + p.id,
      size: 'lg',
      icono: 'clipboard',
      body: body,
      footer: '<button type="button" class="btn btn-ghost" data-close-modal>Cerrar</button>' +
        '<button type="button" class="btn btn-primary" data-action="comprobante-imprimir" data-prestamo="' + esc(p.id) + '">' + icon('printer') + 'Imprimir / PDF</button>'
    });
    ov._firmaCanvas = $('#firma-canvas', ov);
    ov._firmaInicial = firmaGuardada;
    setTimeout(function () { inicializarFirma(ov); }, 60);
  }

  function imprimirComprobante(boton) {
    var ov = boton.closest('.modal-overlay');
    var p = DB.prestamos.find(function (x) { return x.id === boton.dataset.prestamo; });
    if (!p) { toast('No se encontró el préstamo.', 'error'); return; }
    var firma = firmaDataUrl(ov);
    if (firma) {
      p.comprobante = { fecha: new Date().toISOString(), firma: firma, usuario: usuarioActual() ? usuarioActual().nombre : 'Sistema' };
      var docente = getDocente(p.docenteId);
      if (docente) docente.firma = firma;
      registrarAuditoria('Comprobante firmado', 'Se guardó la firma del comprobante de ' + p.docenteNombre + '.', p.id);
      guardarDB();
    }
    imprimirHTML(documentoImpresion('Comprobante de préstamo', p.id, comprobanteCuerpoHTML(p, firma)));
    toast(firma ? 'Comprobante firmado listo para imprimir.' : 'Comprobante listo para imprimir (sin firma).', 'info');
  }

  /* =======================================================================
     EDICIÓN DE PRÉSTAMOS ACTIVOS
     ======================================================================= */

  function abrirEditarPrestamo(prestamoId) {
    var p = DB.prestamos.find(function (x) { return x.id === prestamoId; });
    if (!p) { toast('No se encontró el préstamo.', 'error'); return; }
    if (!p.items.some(function (i) { return !i.devuelta; })) {
      toast('Solo se pueden editar préstamos con equipos pendientes.', 'warning');
      return;
    }
    var pendientesP = p.items.filter(function (i) { return !i.devuelta; });
    var docentes = DB.docentes.filter(function (d) { return d.activo || d.id === p.docenteId; })
      .sort(function (a, b) { return (a.apellido || '').localeCompare(b.apellido || '', 'es'); });
    var opcionesDocente = docentes.map(function (d) {
      return '<option value="' + esc(d.id) + '"' + (d.id === p.docenteId ? ' selected' : '') + '>' + esc(nombreDocente(d)) + '</option>';
    }).join('');
    var opcionesCarro = listaCarros().map(function (c) {
      return '<option value="' + c.id + '"' + (Number(c.id) === Number(p.carro) ? ' selected' : '') + '>' + esc(c.nombre) + '</option>';
    }).join('');

    var body = '<div class="form-note warn">' + icon('alert') +
      '<div>Estás corrigiendo un préstamo activo. Los cambios quedan registrados en la auditoría del préstamo.</div></div>' +
      '<form id="editar-prestamo-form" data-form="editar-prestamo" data-prestamo="' + esc(p.id) + '" novalidate>' +
      '<div class="form-grid">' +
      '<div class="field"><label for="edit-docente">Docente <span class="req">*</span></label>' +
      '<select id="edit-docente" class="select" name="docente">' + opcionesDocente + '</select></div>' +
      '<div class="field"><label for="edit-carro">Carro <span class="req">*</span></label>' +
      '<select id="edit-carro" class="select" name="carro">' + opcionesCarro + '</select></div>' +
      '<div class="field span-2"><label for="edit-curso">Curso <span class="req">*</span></label>' +
      '<input id="edit-curso" class="input" name="curso" value="' + esc(p.curso) + '" autocomplete="off"></div>' +
      '<div class="field span-2"><label for="edit-obs">Observaciones</label>' +
      '<input id="edit-obs" class="input" name="observaciones" value="' + esc(p.observaciones || '') + '" autocomplete="off"></div>' +
      '</div>' +
      '<div class="field"><label>Equipos del préstamo</label>' +
      '<div class="chips">' + pendientesP.map(function (it) { return '<span class="chip" style="padding-right:10px">' + esc(it.notebookId) + '</span>'; }).join('') + '</div>' +
      '<p class="field-hint">Si corregís el carro, los equipos pendientes del préstamo se asignan al carro elegido. Los identificadores de las notebooks no cambian.</p></div>' +
      '<div class="form-error-box hidden" id="editar-prestamo-error"></div>' +
      '</form>';

    openModal({
      title: 'Editar préstamo activo',
      subtitle: 'Préstamo ' + p.id + ' · ' + p.docenteNombre,
      size: 'md',
      icono: 'edit',
      body: body,
      footer: '<button type="button" class="btn btn-ghost" data-close-modal>Cancelar</button>' +
        '<button type="submit" form="editar-prestamo-form" class="btn btn-primary">' + icon('save') + 'Guardar cambios</button>'
    });
  }

  function guardarEdicionPrestamo(form) {
    var p = DB.prestamos.find(function (x) { return x.id === form.dataset.prestamo; });
    if (!p) { toast('El préstamo ya no existe.', 'error'); return; }
    var caja = $('#editar-prestamo-error', form);
    function fallar(msg) {
      if (caja) { caja.innerHTML = icon('alert') + '<span>' + esc(msg) + '</span>'; caja.classList.remove('hidden'); }
      else toast(msg, 'error');
    }
    if (caja) caja.classList.add('hidden');

    var docente = getDocente(form.docente.value);
    var curso = String(form.curso.value || '').trim();
    var carro = Number(form.carro.value);
    var observaciones = String(form.observaciones.value || '').trim();

    if (!docente) { fallar('Seleccioná un docente válido.'); return; }
    if (!curso) { fallar('Indicá el curso al que se dirige el préstamo.'); return; }
    if (!getCarro(carro)) { fallar('Seleccioná un carro válido.'); return; }

    var pendientesP = p.items.filter(function (i) { return !i.devuelta; });

    if (docente.id !== p.docenteId) {
      var pol = DB.config.politica || {};
      var vencidos = pendientesVencidosDocente(docente.id).filter(function (x) { return x.prestamo.id !== p.id; });
      if (pol.bloquearVencidos && vencidos.length) {
        fallar('No se puede asignar el préstamo: ' + nombreDocente(docente) + ' tiene ' + vencidos.length +
          ' ' + plural(vencidos.length, 'equipo vencido', 'equipos vencidos') + ' sin devolver.');
        return;
      }
      var limite = Number(pol.limitePorDocente) || 0;
      if (limite > 0) {
        var enUso = pendientesDeDocente(docente.id).filter(function (x) { return x.prestamo.id !== p.id; }).length;
        if (enUso + pendientesP.length > limite) {
          fallar('No se puede asignar el préstamo: ' + nombreDocente(docente) + ' ya tiene ' + enUso +
            ' ' + plural(enUso, 'equipo', 'equipos') + ' y el límite es de ' + limite + '.');
          return;
        }
      }
    }

    var cambios = [];
    if (docente.id !== p.docenteId) {
      cambios.push('Docente: ' + p.docenteNombre + ' → ' + nombreDocente(docente));
      p.docenteId = docente.id;
      p.docenteNombre = nombreDocente(docente);
      p.docenteEmail = docente.email;
    }
    if (curso !== p.curso) {
      cambios.push('Curso: ' + p.curso + ' → ' + curso);
      p.curso = curso;
    }
    if (carro !== Number(p.carro)) {
      cambios.push('Carro: ' + nombreCarro(p.carro) + ' → ' + nombreCarro(carro));
      p.carro = carro;
      p.items.forEach(function (it) {
        if (it.devuelta) return;
        it.carro = carro;
        var nb = getNotebook(it.notebookId);
        if (nb) nb.carro = carro;
      });
    }
    if (observaciones !== (p.observaciones || '')) {
      cambios.push('Observaciones actualizadas.');
      p.observaciones = observaciones;
    }

    if (!cambios.length) {
      cerrarTodosLosModales();
      toast('No hubo cambios para guardar.', 'info');
      return;
    }

    registrarAuditoria('Préstamo editado', cambios.join(' · '), p.id);
    guardarDB();
    cerrarTodosLosModales();
    toast('El préstamo ' + p.id + ' fue actualizado.', 'success');
    renderRoute();
    actualizarChrome();
    abrirDetallePrestamo(p.id);
  }

  function guardarConfigPolitica(form) {
    DB.config.politica = {
      bloquearVencidos: !!form.bloquearVencidos.checked,
      bloquearDaniosPendientes: !!form.bloquearDaniosPendientes.checked,
      limitePorDocente: Math.max(0, Math.min(99, Number(form.limitePorDocente.value) || 0))
    };
    guardarDB();
    toast('Las reglas de préstamo fueron actualizadas.', 'success');
    renderRoute();
  }

  function guardarConfigSeguridad(form) {
    DB.config.seguridad = {
      minutosInactividad: Math.min(15, Math.max(10, Number(form.minutosInactividad.value) || 15)),
      maxIntentos: Math.min(10, Math.max(3, Number(form.maxIntentos.value) || 5)),
      minutosBloqueo: Math.min(60, Math.max(1, Number(form.minutosBloqueo.value) || 5))
    };
    guardarDB();
    limpiarIntentosLogin();
    reiniciarControlInactividad();
    toast('La configuración de seguridad fue actualizada.', 'success');
    renderRoute();
  }

  function guardarConfigPlantilla(form) {
    var asunto = String(form.plantillaAsunto.value || '').trim();
    var cuerpo = String(form.plantillaCuerpo.value || '').trim();
    if (!asunto || !cuerpo) { toast('El asunto y el cuerpo de la plantilla no pueden estar vacíos.', 'error'); return; }
    DB.config.email.plantillaAsunto = asunto;
    DB.config.email.plantillaCuerpo = cuerpo;
    guardarDB();
    toast('La plantilla de avisos fue actualizada.', 'success');
    renderRoute();
  }

  function restaurarPlantillaAviso() {
    confirmDialog({
      title: 'Restaurar plantilla sugerida',
      subtitle: 'Se reemplazará la plantilla actual.',
      icono: 'refresh',
      tono: 'warn',
      confirmText: 'Restaurar plantilla',
      message: '¿Querés volver a la plantilla de avisos original?',
      details: '<p>El asunto y el cuerpo personalizados se reemplazarán por el texto sugerido del sistema.</p>'
    }).then(function (ok) {
      if (!ok) return;
      DB.config.email.plantillaAsunto = PLANTILLA_ASUNTO;
      DB.config.email.plantillaCuerpo = PLANTILLA_CUERPO;
      guardarDB();
      toast('Se restauró la plantilla sugerida.', 'success');
      renderRoute();
    });
  }

  /* =======================================================================
     VISTA: CONFIGURACIÓN
     ======================================================================= */

  function renderConfiguracion() {
    if (SESION.rol !== 'admin') return renderInicio();
    var cfg = DB.config.email;
    var inv = inventario();
    var bytes = totalBytesDB();

    var html = pageHead('Configuración', 'Ajustes del sistema, avisos por correo y respaldo de datos.', '');

    html += '<div class="config-grid"><div class="config-stack">';

    /* Correo electrónico */
    html += '<div class="card config-card"><div class="card-head with-border"><div style="display:flex;gap:11px;align-items:center">' +
      '<div class="config-icon">' + icon('mail') + '</div><div><div class="card-title">Correo electrónico</div>' +
      '<div class="card-sub">El aviso se abre en tu programa de correo</div></div></div>' +
      '<span class="badge badge-ok">' + icon('check') + 'Activo</span>' +
      '</div><div class="card-body">' +
      '<div class="form-note info">' + icon('info') +
      '<div>Al preparar un aviso, el sistema arma el <strong>asunto y el mensaje</strong> y abre <strong>Outlook</strong> o la aplicación de correo predeterminada de la computadora con todo listo para enviar. No se necesitan claves ni servicios externos, y ningún correo se envía automáticamente.</div></div>' +
      '<div class="form-note warn">' + icon('alert') +
      '<div>Si al abrir el aviso no aparece tu programa de correo, revisá que Outlook (o Gmail, Thunderbird, etc.) esté configurado como aplicación predeterminada para <code>mailto:</code> en el sistema operativo. También podés usar <strong>Copiar mensaje</strong> y pegarlo manualmente.</div></div>' +
      '<div class="form-actions" style="justify-content:flex-start;margin-top:0">' +
      '<button type="button" class="btn btn-outline" data-action="config-docs">' + icon('book') + 'Cómo funciona' +
      '</button></div>' +
      '<div style="border-top:1px solid var(--borde);padding-top:15px">' +
      '<div class="form-section-title" style="margin-bottom:9px">Probar la apertura</div>' +
      '<form data-form="test-email" novalidate><div class="flex gap-2 flex-wrap">' +
      '<input class="input" name="email" type="email" placeholder="Correo para la prueba" value="' + esc(cfg.emailPrueba || '') + '" style="flex:1;min-width:200px" autocomplete="off">' +
      '<button type="submit" class="btn btn-dark">' + icon('mail') + 'Abrir correo de prueba</button>' +
      '</div><p class="field-hint" style="margin-top:6px">Se abrirá tu aplicación de correo con un mensaje de prueba ya escrito. No se envía nada hasta que lo confirmes allí.</p>' +
      '<div id="test-result" class="mt-2"></div></form></div>' +
      '</div></div>';

    /* Plantilla de aviso */
    html += '<div class="card config-card"><div class="card-head with-border">' +
      '<div style="display:flex;gap:11px;align-items:center"><div class="config-icon">' + icon('edit') + '</div>' +
      '<div><div class="card-title">Plantilla de aviso</div><div class="card-sub">Asunto y cuerpo del correo de devolución</div></div></div></div>' +
      '<div class="card-body"><form data-form="config-plantilla" class="form-stack" novalidate>' +
      '<div class="field"><label for="plantilla-asunto">Asunto</label>' +
      '<input id="plantilla-asunto" class="input" name="plantillaAsunto" value="' + esc(DB.config.email.plantillaAsunto) + '" autocomplete="off"></div>' +
      '<div class="field"><label for="plantilla-cuerpo">Cuerpo del mensaje</label>' +
      '<textarea id="plantilla-cuerpo" class="textarea" name="plantillaCuerpo" rows="9">' + esc(DB.config.email.plantillaCuerpo) + '</textarea>' +
      '<p class="field-hint">Usá variables entre llaves dobles. Se reemplazan al preparar cada aviso.</p></div>' +
      '<div class="variable-chips">' +
      ['docente', 'curso', 'notebooks', 'cantidad', 'carros', 'dias', 'fecha_prestamo', 'institucion', 'area'].map(function (v) {
        return '<code class="chip-var">{{' + v + '}}</code>';
      }).join('') + '</div>' +
      '<div class="form-actions">' +
      '<button type="button" class="btn btn-ghost" data-action="restaurar-plantilla">' + icon('refresh') + 'Restaurar sugerida</button>' +
      '<button type="submit" class="btn btn-primary">' + icon('save') + 'Guardar plantilla</button>' +
      '</div></form></div></div>';

    /* Seguridad */
    html += '<div class="card config-card"><div class="card-head with-border">' +
      '<div style="display:flex;gap:11px;align-items:center"><div class="config-icon">' + icon('lock') + '</div>' +
      '<div><div class="card-title">Seguridad del administrador</div><div class="card-sub">Acceso compartido del taller</div></div></div></div>' +
      '<div class="card-body"><form data-form="config-pass" class="form-stack" novalidate>' +
      '<div class="field"><label for="pass-actual">Contraseña actual</label><input id="pass-actual" class="input" type="password" name="actual" autocomplete="current-password"></div>' +
      '<div class="form-grid">' +
      '<div class="field"><label for="pass-nueva">Nueva contraseña</label><input id="pass-nueva" class="input" type="password" name="nueva" autocomplete="new-password" placeholder="Mínimo 6 caracteres"></div>' +
      '<div class="field"><label for="pass-repetir">Repetir nueva contraseña</label><input id="pass-repetir" class="input" type="password" name="repetir" autocomplete="new-password"></div>' +
      '</div>' +
      '<div class="form-error-box hidden" id="pass-error"></div>' +
      '<p class="field-hint">La contraseña se guarda con un hash local. Para un uso institucional en red se recomienda un backend con autenticación real.</p>' +
      '<div class="form-actions"><button type="submit" class="btn btn-primary">' + icon('lock') + 'Cambiar contraseña</button></div>' +
      '</form>' +
      '<div style="border-top:1px solid var(--borde);padding-top:15px">' +
      '<div class="form-section-title" style="margin-bottom:9px">Sesión e intentos de acceso</div>' +
      '<form data-form="config-seguridad" class="form-stack" novalidate>' +
      '<div class="form-grid">' +
      '<div class="field"><label for="cfg-inactividad">Cierre por inactividad</label>' +
      '<select id="cfg-inactividad" class="select" name="minutosInactividad">' +
      [10, 11, 12, 13, 14, 15].map(function (m) {
        return '<option value="' + m + '"' + (Number(DB.config.seguridad.minutosInactividad) === m ? ' selected' : '') + '>' + m + ' minutos</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><label for="cfg-maxintentos">Intentos fallidos permitidos</label>' +
      '<input id="cfg-maxintentos" class="input" type="number" name="maxIntentos" min="3" max="10" value="' + Number(DB.config.seguridad.maxIntentos) + '"></div>' +
      '<div class="field"><label for="cfg-bloqueo">Bloqueo temporal</label>' +
      '<div class="input-suffix"><input id="cfg-bloqueo" class="input" type="number" name="minutosBloqueo" min="1" max="60" value="' + Number(DB.config.seguridad.minutosBloqueo) + '"><span>min.</span></div></div>' +
      '</div>' +
      '<p class="field-hint">La sesión se cierra automáticamente tras el tiempo de inactividad. Luego de varios intentos fallidos, el acceso se bloquea temporalmente.</p>' +
      '<div class="form-actions"><button type="submit" class="btn btn-primary">' + icon('save') + 'Guardar seguridad</button></div>' +
      '</form></div>' +
      '</div></div>';

    html += '</div><div class="config-stack">';

    /* Institución */
    html += '<div class="card config-card"><div class="card-head with-border">' +
      '<div style="display:flex;gap:11px;align-items:center"><div class="config-icon">' + icon('shield') + '</div>' +
      '<div><div class="card-title">Institución</div><div class="card-sub">Datos del sistema</div></div></div></div>' +
      '<div class="card-body"><div class="config-list">' +
      '<div class="config-row"><span>Establecimiento</span><strong>' + esc(DB.config.institucion.nombre) + '</strong></div>' +
      '<div class="config-row"><span>Área</span><strong>' + esc(DB.config.institucion.area) + '</strong></div>' +
      '<div class="config-row"><span>Docentes registrados</span><strong>' + DB.docentes.length + ' (' + DB.docentes.filter(function (d) { return d.activo; }).length + ' activos)</strong></div>' +
      '<div class="config-row"><span>Notebooks</span><strong>' + inv.total + ' en ' + listaCarros().length + ' carros</strong></div>' +
      '<div class="config-row"><span>Préstamos en historial</span><strong>' + DB.prestamos.length + '</strong></div>' +
      '</div>' +
      '<div class="config-row"><span>Base de datos</span><strong>' + esc(DB_META.motor || 'Base de datos') + '</strong></div>' +
      '<div class="config-row"><span>Tamaño de la base</span><strong>' + formatearBytes(bytes) + '</strong></div>' +
      '</div></div>';

    /* Reglas de préstamo */
    html += '<div class="card config-card"><div class="card-head with-border">' +
      '<div style="display:flex;gap:11px;align-items:center"><div class="config-icon">' + icon('shield') + '</div>' +
      '<div><div class="card-title">Reglas de préstamo</div><div class="card-sub">Políticas de entrega de equipos</div></div></div></div>' +
      '<div class="card-body"><form data-form="config-politica" class="form-stack" novalidate>' +
      '<label class="switch-line"><input type="checkbox" name="bloquearVencidos"' + (DB.config.politica.bloquearVencidos ? ' checked' : '') + '> Bloquear nuevos préstamos a docentes con equipos vencidos</label>' +
      '<label class="switch-line"><input type="checkbox" name="bloquearDaniosPendientes"' + (DB.config.politica.bloquearDaniosPendientes ? ' checked' : '') + '> Bloquear nuevos préstamos a docentes con daños pendientes o en reparación</label>' +
      '<div class="field"><label for="cfg-limite">Límite máximo por docente</label>' +
      '<input id="cfg-limite" class="input" type="number" name="limitePorDocente" min="0" max="99" value="' + Number(DB.config.politica.limitePorDocente) + '">' +
      '<p class="field-hint">Cantidad máxima de notebooks que puede tener un docente al mismo tiempo. Usá <strong>0</strong> para no aplicar límite.</p></div>' +
      '<div class="form-note info">' + icon('info') +
      '<div>Si un docente tiene equipos con más de un día sin devolver, el sistema bloquea la entrega de nuevos equipos. El bloqueo por daños se puede desactivar para dejar solo la alerta en el perfil; los registros de daños nunca se borran.</div></div>' +
      '<div class="form-actions"><button type="submit" class="btn btn-primary">' + icon('save') + 'Guardar reglas</button></div>' +
      '</form></div></div>';

    /* Respaldo */
    html += '<div class="card config-card"><div class="card-head with-border">' +
      '<div style="display:flex;gap:11px;align-items:center"><div class="config-icon">' + icon('download') + '</div>' +
      '<div><div class="card-title">Respaldo y restauración</div><div class="card-sub">Copias de seguridad de los datos</div></div></div></div>' +
      '<div class="card-body">' +
      '<p class="info-block">Descargá un archivo JSON con docentes, notebooks y préstamos. Podés importarlo en otra instalación o restaurarlo más adelante.</p>' +
      '<div class="flex gap-2 flex-wrap">' +
      '<button type="button" class="btn btn-outline" data-action="exportar-backup">' + icon('download') + 'Descargar respaldo</button>' +
      '<button type="button" class="btn btn-outline" data-action="exportar-backup-zip">' + icon('download') + 'Respaldo completo (ZIP con fotos)</button>' +
      '<button type="button" class="btn btn-outline" data-action="importar-backup">' + icon('upload') + 'Importar respaldo</button>' +
      '</div>' +
      '<input type="file" id="import-file" accept=".json,.zip,application/json,application/zip" hidden>' +
      '<div class="form-note warn">' + icon('alert') + '<div>Importar un respaldo <strong>reemplaza todos los datos actuales</strong>. Se pedirá una confirmación adicional.</div></div>' +
      '</div></div>';

    /* Acerca */
    html += '<div class="card config-card"><div class="card-head with-border">' +
      '<div style="display:flex;gap:11px;align-items:center"><div class="config-icon">' + icon('info') + '</div>' +
      '<div><div class="card-title">Acerca del sistema</div><div class="card-sub">Información de la aplicación</div></div></div></div>' +
      '<div class="card-body"><div class="info-block">' +
      '<h4>Sistema de Control de Préstamos de Netbooks</h4>' +
      '<p>Taller de Espacios Digitales<br>Escuela Técnica N.º 35 Ing. Eduardo Latzina</p>' +
      '<p style="margin-top:8px">Versión ' + VERSION + ' · Datos almacenados en una base de datos local.<br>Fechas y horarios en zona horaria de Argentina (UTC−3).</p>' +
      '</div><div class="config-list">' +
      '<div class="config-row"><span>Carros</span><strong>' + listaCarros().length + '</strong></div>' +
      '<div class="config-row"><span>Notebooks</span><strong>' + DB.notebooks.length + '</strong></div>' +
      '<div class="config-row"><span>Persistencia</span><strong>' + esc(DB_META.motor || 'Base de datos') + '</strong></div>' +
      '</div></div></div>';

    html += '</div></div>';

    return html;
  }

  function abrirDocsEmail() {
    var body = '<p class="info-block">El sistema arma el correo y lo abre en tu aplicación de correo predeterminada (<strong>Outlook</strong>, Gmail, Thunderbird, etc.). No hay claves ni servicios externos: el envío final lo hacés vos desde esa aplicación.</p>' +
      '<div><div class="form-section-title" style="margin-bottom:6px">Cómo funciona</div>' +
      '<div class="template-box">1. Buscá el préstamo pendiente y pulsá <strong>Aviso</strong>.\n' +
      '2. Revisá o editá el asunto y el mensaje.\n' +
      '3. Pulsá <strong>Abrir en mi correo</strong>: se abre Outlook con el destinatario, el asunto y el cuerpo ya cargados.\n' +
      '4. Enviá el correo desde tu aplicación. El sistema registra el aviso como <strong>Preparado</strong>.</div></div>' +
      '<div><div class="form-section-title" style="margin-bottom:6px">Variables disponibles en la plantilla</div>' +
      '<div class="template-box">' +
      ['docente', 'curso', 'notebooks', 'cantidad', 'carros', 'dias', 'fecha_prestamo', 'institucion', 'area'].map(function (v) {
        return '<span class="tk">{{' + v + '}}</span>';
      }).join(' ') + '</div></div>' +
      '<div class="form-note info">' + icon('info') + '<div>Si el correo no se abre, configurá Outlook como aplicación predeterminada para <code>mailto:</code> o usá <strong>Copiar mensaje</strong> en la ventana del aviso.</div></div>';
    openModal({
      title: 'Cómo se preparan los avisos por correo',
      subtitle: 'El correo se abre en tu aplicación, listo para enviar.',
      size: 'md',
      icono: 'book',
      body: body,
      footer: '<button type="button" class="btn btn-primary" data-close-modal>Entendido</button>'
    });
  }

  function enviarCorreoPrueba(form) {
    var email = form.email.value.trim();
    var resultado = $('#test-result');
    if (!emailValido(email)) {
      if (resultado) resultado.innerHTML = '<div class="email-status error">' + icon('alert') + '<div>Ingresá un correo de prueba válido.</div></div>';
      return;
    }
    DB.config.email.emailPrueba = email;
    guardarDB();
    var asunto = 'Prueba de avisos – Escuela Técnica N.º 35';
    var cuerpo = 'Este es un correo de prueba preparado desde el Sistema de Control de Préstamos de Netbooks.\n\n' +
      'Si ves este mensaje en tu aplicación de correo, el aviso se abre correctamente y podés enviarlo desde allí.\n\n' +
      'Taller de Espacios Digitales\nEscuela Técnica N.º 35 Ing. Eduardo Latzina.';
    abrirEnClienteCorreo(email, asunto, cuerpo);
    if (resultado) resultado.innerHTML = '<div class="email-status ok">' + icon('check-circle') + '<div>Se abrió tu aplicación de correo con un mensaje de prueba para <strong>' + esc(email) + '</strong>. Envialo desde allí.</div></div>';
    toast('Se abrió tu aplicación de correo con el mensaje de prueba.', 'success', 'Correo preparado');
  }

  function guardarPassword(form) {
    var actual = form.actual.value;
    var nueva = form.nueva.value;
    var repetir = form.repetir.value;
    var caja = $('#pass-error');
    function fallar(msg) {
      if (caja) { caja.innerHTML = icon('alert') + '<span>' + esc(msg) + '</span>'; caja.classList.remove('hidden'); }
    }
    if (caja) caja.classList.add('hidden');
    if (nueva.length < 6) { fallar('La nueva contraseña debe tener al menos 6 caracteres.'); return; }
    if (nueva !== repetir) { fallar('Las contraseñas nuevas no coinciden.'); return; }
    llamarApi('PUT', 'api/sesion/clave', {
      passHashActual: hashPassword(actual),
      passHashNueva: hashPassword(nueva)
    }).then(function () {
      form.reset();
      toast('La contraseña del administrador fue actualizada.', 'success');
    }).catch(function (e) {
      fallar(e && e.message ? e.message : 'No se pudo cambiar la contraseña.');
    });
  }

  function exportarBackup() {
    var paquete = {
      app: 'tet35-prestamos',
      version: VERSION,
      exportado: new Date().toISOString(),
      db: DB
    };
    descargar('respaldo-tet35-' + claveFechaAR(new Date()) + '.json', JSON.stringify(paquete, null, 2), 'application/json');
    toast('Se descargó el respaldo completo de los datos.', 'success');
    renderRoute();
  }

  function importarBackup(file) {
    if (!file) return;
    if (/\.zip$/i.test(file.name || '')) { importarBackupZip(file); return; }
    if (file.size > 15 * 1024 * 1024) {
      toast('El archivo es demasiado grande para ser un respaldo válido.', 'error');
      return;
    }
    var lector = new FileReader();
    lector.onload = function () {
      var datos;
      try {
        datos = JSON.parse(String(lector.result || ''));
      } catch (e) {
        toast('El archivo no contiene un JSON válido.', 'error');
        return;
      }
      var db = datos && datos.db ? datos.db : datos;
      if (!db || !Array.isArray(db.docentes) || !Array.isArray(db.notebooks) || !Array.isArray(db.prestamos)) {
        toast('El respaldo no tiene el formato esperado (docentes, notebooks y préstamos).', 'error');
        return;
      }
      confirmDialog({
        title: 'Importar respaldo',
        subtitle: 'Se reemplazarán todos los datos actuales.',
        icono: 'upload',
        danger: true,
        confirmText: 'Importar y reemplazar',
        message: '¿Confirmás la importación del respaldo? Los datos actuales se perderán.',
        details: '<ul><li><strong>Docentes:</strong> ' + db.docentes.length + '</li>' +
          '<li><strong>Notebooks:</strong> ' + db.notebooks.length + '</li>' +
          '<li><strong>Préstamos:</strong> ' + db.prestamos.length + '</li></ul>',
        secondWarning: {
          title: 'Segunda advertencia',
          message: 'La importación reemplazará docentes, notebooks, préstamos y configuración. ¿Querés continuar?',
          confirmText: 'Sí, reemplazar los datos'
        }
      }).then(function (ok) {
        if (!ok) return;
        var adminActual = DB.config.admin;
        db.config = normalizarConfig(db.config);
        if (!db.config.admin || !db.config.admin.passHash || db.config.admin.passHash === hashPassword(CLAVE_ADMIN_INICIAL)) {
          db.config.admin = adminActual;
        }
        DB = db;
        DB.auditoria = Array.isArray(DB.auditoria) ? DB.auditoria : [];
        normalizarCarros();
        reconciliarEstados();
        RESTAURAR_PROXIMO = true;
        guardarDB();
        toast('El respaldo se importó correctamente.', 'success');
        UI.prestamo = { docenteId: '', curso: '', carro: '', observaciones: '', seleccion: new Set(), draft: null };
        UI.carros.abierto = null;
        renderRoute();
        actualizarChrome();
      });
      var input = $('#import-file');
      if (input) input.value = '';
    };
    lector.onerror = function () { toast('No se pudo leer el archivo seleccionado.', 'error'); };
    lector.readAsText(file);
  }

  /* =======================================================================
     8. RUTEO, ACCIONES, FORMULARIOS Y ARRANQUE
     ======================================================================= */

  var ROUTES = {
    inicio: renderInicio,
    prestamo: renderPrestamo,
    devoluciones: renderDevoluciones,
    pendientes: renderPendientes,
    carros: renderCarros,
    docentes: renderDocentes,
    danos: renderDanos,
    historial: renderHistorial,
    avisos: renderAvisos,
    reportes: renderReportes,
    configuracion: renderConfiguracion,
    'mis-prestamos': renderMisPrestamos
  };

  function renderRoute() {
    if (!SESION) return;
    var ruta = rutaDesdeHash();
    if (!permitida(ruta)) {
      ruta = 'inicio';
      history.replaceState(null, '', '#/inicio');
    }
    UI.ruta = ruta;
    renderNav();
    actualizarChrome();
    var render = ROUTES[ruta] || renderInicio;
    var html;
    try {
      html = render();
    } catch (err) {
      if (window.console && typeof console.error === 'function') {
        console.error('No se pudo renderizar la ruta "' + ruta + '":', err);
      }
      html = emptyState('alert', 'Ocurrió un problema', 'No se pudo mostrar esta sección. Recargá la página e intentá nuevamente.');
    }
    var content = $('#content');
    content.innerHTML = '<div class="page">' + html + '</div>';
    var tp = $('#topbar-page');
    if (tp) tp.textContent = TITULOS[ruta] || 'Inicio';
    var te = $('#topbar-eyebrow');
    if (te) te.textContent = EYEBROWS[ruta] || 'Panel';
    window.scrollTo(0, 0);
  }

  function navegar(id) {
    if (!permitida(id)) return;
    document.body.classList.remove('sidebar-open');
    cerrarTodosLosModales();
    if (rutaDesdeHash() === id) renderRoute();
    else location.hash = '#/' + id;
  }

  /* ------------------------------- Login ------------------------------- */

  function iniciarSesionAdmin(form) {
    var bloqueo = minutosBloqueoRestantes();
    if (bloqueo > 0) {
      mostrarErrorLogin('Acceso bloqueado temporalmente por intentos fallidos. Esperá ' + bloqueo + ' ' + plural(bloqueo, 'minuto', 'minutos') + '.');
      return;
    }
    var usuario = form.usuario.value.trim();
    var pass = form.password.value;
    if (!usuario || !pass) {
      mostrarErrorLogin('Completá el usuario y la contraseña.');
      return;
    }
    var boton = form.querySelector('button[type="submit"]');
    if (boton) boton.disabled = true;

    fetch(API_SESION, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ usuario: usuario, passHash: hashPassword(pass) }),
      cache: 'no-store'
    }).catch(function () { return null; }).then(function (respuesta) {
      if (!respuesta) {
        mostrarErrorLogin('No se pudo conectar con el servidor. Revisá que esté en funcionamiento y volvé a intentar.');
        return null;
      }
      return respuesta.json().catch(function () { return {}; }).then(function (datos) {
        return { estado: respuesta.status, datos: datos || {} };
      });
    }).then(function (r) {
      if (!r) return null;
      if (r.datos.seguridad) LOGIN_INFO.seguridad = r.datos.seguridad;
      if (r.estado === 200) {
        limpiarIntentosLogin();
        LOGIN_INFO.estadisticas = r.datos.estadisticas || LOGIN_INFO.estadisticas;
        return cargarDB().then(function (ok) {
          if (!ok || !DB) {
            mostrarErrorLogin('No se pudieron cargar los datos. Volvé a intentar.');
            return null;
          }
          guardarSesion({
            rol: 'admin',
            desde: new Date().toISOString(),
            usuario: r.datos.sesion.usuario,
            nombre: r.datos.sesion.nombre
          });
          entrarApp();
          toast('Bienvenido al sistema. Sesión iniciada como administrador.', 'success');
          return null;
        });
      }
      if (r.estado === 429) {
        guardarIntentosLogin({ fallidos: 0, bloqueadoHasta: Date.now() + (Number(r.datos.bloqueoSeg) || 60) * 1000 });
        mostrarErrorLogin(r.datos.error || 'Acceso bloqueado temporalmente. Volvé a intentar más tarde.');
        return null;
      }
      if (r.estado === 401) {
        var seg = LOGIN_INFO.seguridad;
        var estado = registrarIntentoFallido(seg);
        if (estado.bloqueadoHasta && estado.bloqueadoHasta > Date.now()) {
          mostrarErrorLogin('Demasiados intentos fallidos. El acceso quedó bloqueado por ' + seg.minutosBloqueo + ' ' + plural(seg.minutosBloqueo, 'minuto', 'minutos') + '.');
        } else if (r.datos.motivo === 'usuario') {
          mostrarErrorLogin('El usuario ingresado no es correcto.');
        } else {
          var restantes = Math.max(0, seg.maxIntentos - estado.fallidos);
          mostrarErrorLogin('La contraseña ingresada no es correcta. ' + (restantes ? 'Te quedan ' + restantes + ' ' + plural(restantes, 'intento', 'intentos') + '.' : ''));
        }
        return null;
      }
      mostrarErrorLogin(r.datos.error || 'No se pudo iniciar sesión. Volvé a intentar.');
      return null;
    }).catch(function () {
      mostrarErrorLogin('No se pudo iniciar sesión por un problema inesperado. Volvé a intentar.');
    }).then(function () {
      if (boton) boton.disabled = false;
    });
  }

  function cerrarSesion(motivo) {
    fetch(API_SESION, { method: 'DELETE', cache: 'no-store' }).catch(function () { /* el servidor ya no tiene la sesión */ });
    borrarSesion();
    cerrarTodosLosModales();
    document.body.classList.remove('sidebar-open');
    history.replaceState(null, '', '#/inicio');
    mostrarLogin();
    if (motivo === 'inactividad') {
      toast('La sesión se cerró automáticamente por inactividad.', 'info', 'Sesión finalizada');
    } else {
      toast('Sesión cerrada correctamente.', 'info');
    }
  }

  /* ---------------------------- Devoluciones --------------------------- */

  function accionDevolver(boton) {
    abrirDevolucion(boton.dataset.prestamo, boton.dataset.notebook);
  }

  function abrirDevolucion(prestamoId, notebookId) {
    var p = DB.prestamos.find(function (x) { return x.id === prestamoId; });
    if (!p) { toast('No se encontró el préstamo.', 'error'); return; }
    var it = p.items.find(function (x) { return x.notebookId === notebookId; });
    if (!it) { toast('La notebook no pertenece a ese préstamo.', 'error'); return; }
    if (it.devuelta) { toast('La notebook ' + notebookId + ' ya fue devuelta.', 'warning'); return; }
    var dias = diasDesde(p.fechaPrestamo);

    var body = '<div class="detail-grid" style="padding:0">' +
      '<div class="detail-item span-2"><span class="detail-label">Docente</span><span class="detail-value">' + esc(p.docenteNombre) + '</span><span class="field-hint">' + esc(p.docenteEmail || '') + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Notebook</span><span class="detail-value mono">' + esc(notebookId) + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Curso</span><span class="detail-value">' + esc(p.curso) + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Retiro</span><span class="detail-value">' + esc(fmtFechaHora(p.fechaPrestamo)) + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Antigüedad</span><span class="detail-value">' + (dias > 0 ? dias + ' ' + esc(plural(dias, 'día', 'días')) : 'Retirada hoy') + '</span></div>' +
      '</div>' +
      '<div class="field"><label for="dev-nota">Observaciones de la devolución <span class="text-muted" style="font-weight:400">(opcional)</span></label>' +
      '<textarea id="dev-nota" class="textarea" rows="3" placeholder="Ej.: la pantalla tiene una marca; falta una tecla; funciona correctamente."></textarea></div>' +
      '<div class="field"><label for="dev-fotos">Fotos del daño <span class="text-muted" style="font-weight:400">(opcional)</span></label>' +
      '<input id="dev-fotos" class="input" type="file" accept="image/*" multiple data-fotos-input>' +
      '<p class="field-hint">Se guardan como miniaturas comprimidas (máximo 4 por devolución) dentro de la base de datos.</p>' +
      '<div class="fotos-preview" id="fotos-preview"><span class="text-muted" style="font-size:12px">Todavía no agregaste fotos.</span></div>' +
      '<div class="modal-error hidden" id="dev-fotos-error"></div></div>' +
      '<label style="display:flex;gap:8px;align-items:flex-start;cursor:pointer;margin:8px 0">' +
      '<input type="checkbox" id="dev-como-dano" style="margin-top:3px">' +
      '<span><strong>Registrar como daño en el historial</strong><br><span class="field-hint">Usa la observación como descripción y queda a cargo del docente del préstamo.</span></span></label>' +
      '<div id="dev-dano-box" class="hidden">' +
      '<div class="field"><label for="dev-dano-categoria">Categoría <span class="text-muted" style="font-weight:400">(opcional)</span></label>' +
      '<select id="dev-dano-categoria" class="input select"><option value="">Sin categoría</option>' +
      Object.keys(CATEGORIAS_DANO).map(function (clave) {
        return '<option value="' + esc(clave) + '">' + esc(CATEGORIAS_DANO[clave]) + '</option>';
      }).join('') + '</select></div>' +
      '<p class="field-hint">El daño queda <strong>pendiente</strong> en la notebook y en el perfil de ' + esc(p.docenteNombre) +
      '. Si la política de daños está activa, esa docente no podrá retirar equipos hasta que se marque como reparado.</p></div>' +
      '<div class="form-note info">' + icon('info') + '<div>El equipo volverá a estado <strong>disponible</strong>. La devolución y las fotos quedan registradas en el historial y en la auditoría.</div></div>';

    var ov = openModal({
      title: 'Registrar devolución',
      subtitle: 'Confirmá el ingreso del equipo al taller.',
      size: 'md',
      icono: 'undo',
      body: body,
      footer: '<button type="button" class="btn btn-ghost" data-close-modal>Cancelar</button>' +
        '<button type="button" class="btn btn-success" data-action="confirmar-devolucion" data-prestamo="' + esc(prestamoId) + '" data-notebook="' + esc(notebookId) + '">' + icon('check') + 'Registrar devolución</button>'
    });
    ov._fotos = [];
  }

  function renderFotosDevolucion(ov) {
    var cont = ov ? $('#fotos-preview', ov) : null;
    if (!cont) return;
    var fotos = ov._fotos || [];
    if (!fotos.length) {
      cont.innerHTML = '<span class="text-muted" style="font-size:12px">Todavía no agregaste fotos.</span>';
      return;
    }
    cont.innerHTML = fotos.map(function (f, i) {
      return '<div class="foto-mini"><img src="' + esc(f.dataUrl) + '" alt="Foto del daño ' + (i + 1) + '">' +
        '<button type="button" data-action="quitar-foto" data-index="' + i + '" aria-label="Quitar foto">×</button>' +
        '<span>' + formatearBytes(tamanoDataUrl(f.dataUrl)) + '</span></div>';
    }).join('');
  }

  async function agregarFotosDevolucion(ov, files) {
    var error = ov ? $('#dev-fotos-error', ov) : null;
    if (error) { error.classList.add('hidden'); error.textContent = ''; }
    var lista = Array.prototype.slice.call(files || []);
    if (!lista.length) return;
    var restantes = 4 - (ov._fotos || []).length;
    if (restantes <= 0) {
      if (error) { error.textContent = 'Podés agregar hasta 4 fotos por devolución.'; error.classList.remove('hidden'); }
      return;
    }
    var agregadas = 0;
    for (var i = 0; i < lista.length && agregadas < restantes; i++) {
      try {
        var foto = await comprimirImagen(lista[i]);
        ov._fotos.push(foto);
        agregadas++;
      } catch (e) {
        if (error) { error.textContent = e && e.message ? e.message : 'No se pudo procesar la imagen.'; error.classList.remove('hidden'); }
      }
    }
    renderFotosDevolucion(ov);
    var input = $('#dev-fotos', ov);
    if (input) input.value = '';
  }

  function accionConfirmarDevolucion(boton) {
    var ov = boton.closest('.modal-overlay');
    var pid = boton.dataset.prestamo;
    var nid = boton.dataset.notebook;
    var nota = ov ? String(($('#dev-nota', ov) || {}).value || '').trim() : '';
    var fotos = ov && Array.isArray(ov._fotos) ? ov._fotos.slice() : [];
    var comoDano = !!(ov && $('#dev-como-dano', ov) && $('#dev-como-dano', ov).checked);
    var categoria = comoDano ? String(($('#dev-dano-categoria', ov) || {}).value || '') : '';
    var p = DB.prestamos.find(function (x) { return x.id === pid; });
    if (!p) { toast('No se encontró el préstamo.', 'error'); return; }
    if (comoDano && (nota.length < 10 || nota.length > 1000)) {
      toast('Para registrar un daño, la observación debe tener entre 10 y 1000 caracteres.', 'error');
      return;
    }
    confirmDialog({
      title: 'Confirmar devolución',
      subtitle: 'El equipo volverá a estar disponible.',
      icono: 'undo',
      tono: 'info',
      confirmText: 'Sí, registrar devolución',
      message: '¿Confirmás que la notebook <strong>' + esc(nid) + '</strong> fue devuelta por ' + esc(p.docenteNombre) + '?',
      details: '<ul><li><strong>Curso:</strong> ' + esc(p.curso) + '</li>' +
        '<li><strong>Observaciones:</strong> ' + esc(nota || 'Sin observaciones') + '</li>' +
        '<li><strong>Fotos:</strong> ' + (fotos.length ? fotos.length + ' miniatura' + (fotos.length > 1 ? 's' : '') : 'Sin fotos') + '</li>' +
        (comoDano ? '<li><strong>Daño:</strong> se registra en el historial de la notebook a cargo de ' + esc(p.docenteNombre) + ', pendiente de reparación.</li>' : '') +
        '</ul>'
    }).then(async function (ok) {
      if (!ok) return;
      var fotosDano = [];
      if (comoDano) {
        try {
          for (var i = 0; i < fotos.length; i++) {
            fotosDano.push(await subirFotoDanoDesdeDevolucion(fotos[i]));
          }
        } catch (e) {
          toast((e && e.message) || 'No se pudieron subir las fotos del daño. La devolución no se registró.', 'error');
          return;
        }
      }
      var res = devolverNotebook(pid, nid, { notaDanio: nota, fotos: fotos });
      if (!res.ok) { toast(res.error, 'error'); return; }
      var danoOk = true;
      if (comoDano) {
        try {
          await registrarDanoDesdeDevolucion(p, nid, nota, categoria, fotosDano);
        } catch (e) {
          danoOk = false;
          toast('La devolución se registró, pero el daño no se pudo guardar: ' + (e && e.message ? e.message : 'error desconocido') +
            ' Podés cargarlo desde el historial de la notebook.', 'error');
        }
      }
      cerrarTodosLosModales();
      if (danoOk) {
        toast(comoDano
          ? 'Devolución registrada y daño cargado en el historial de ' + nid + '.'
          : 'Devolución registrada: ' + nid + '. El equipo vuelve a estar disponible.', 'success');
      }
      renderRoute();
      actualizarChrome();
    });
  }

  async function subirFotoDanoDesdeDevolucion(foto) {
    var blob = await (await fetch(foto.dataUrl)).blob();
    var respuesta = await fetch('api/danos/foto', {
      method: 'POST',
      headers: { 'Content-Type': blob.type || 'image/jpeg' },
      body: blob
    });
    var datos = await respuesta.json().catch(function () { return null; });
    if (!respuesta.ok || !datos || !datos.ok || !datos.foto) {
      throw new Error((datos && datos.error) || ('No se pudo subir una foto del daño (HTTP ' + respuesta.status + ').'));
    }
    return datos.foto;
  }


  function abrirDevolucionGrupo(prestamoId, carro) {
    var p = DB.prestamos.find(function (x) { return x.id === prestamoId; });
    if (!p) { toast('No se encontró el préstamo.', 'error'); return; }
    var c = Number(carro);
    var items = p.items.filter(function (it) {
      return !it.devuelta && Number(it.carro || p.carro) === c;
    });
    if (!items.length) { toast('No hay equipos pendientes de ese carro en el préstamo.', 'warning'); return; }
    var totalCarro = notebooksDeCarro(c).length;
    var completo = totalCarro > 0 && items.length === totalCarro;
    var dias = diasDesde(p.fechaPrestamo);
    var body = '<div class="detail-grid" style="padding:0">' +
      '<div class="detail-item span-2"><span class="detail-label">Docente</span><span class="detail-value">' + esc(p.docenteNombre) + '</span><span class="field-hint">' + esc(p.docenteEmail || '') + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Carro</span><span class="detail-value">' + esc(nombreCarro(c)) + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Equipos</span><span class="detail-value">' + items.length + ' de ' + totalCarro + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Curso</span><span class="detail-value">' + esc(p.curso) + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Retiro</span><span class="detail-value">' + esc(fmtFechaHora(p.fechaPrestamo)) + '</span></div>' +
      '<div class="detail-item"><span class="detail-label">Antigüedad</span><span class="detail-value">' + (dias > 0 ? dias + ' ' + esc(plural(dias, 'día', 'días')) : 'Retirada hoy') + '</span></div>' +
      '</div>' +
      '<div class="field"><label>Equipos incluidos</label><div class="chips">' + items.map(function (it) { return '<span class="chip" style="padding-right:10px">' + esc(it.notebookId) + '</span>'; }).join('') + '</div></div>' +
      '<div class="field"><label for="dev-grupo-nota">Observación para todos <span class="text-muted" style="font-weight:400">(opcional)</span></label>' +
      '<textarea id="dev-grupo-nota" class="textarea" rows="3" placeholder="Ej.: se devuelven completos y funcionando; una pantalla tiene una marca."></textarea></div>' +
      '<div class="form-note info">' + icon('info') + '<div>Se registrará una sola devolución para los ' + items.length + ' equipos. Si necesitás adjuntar fotos de un equipo en particular, devolvelo individualmente desde “Ver equipos”.</div></div>';
    openModal({
      title: completo ? 'Devolver carro completo' : 'Devolver equipos del carro',
      subtitle: (completo ? 'Se devolverá todo el carro ' : 'Se devolverán los equipos pendientes del carro ') + esc(nombreCarro(c)) + '.',
      size: 'lg',
      icono: 'undo',
      body: body,
      footer: '<button type="button" class="btn btn-ghost" data-close-modal>Cancelar</button>' +
        '<button type="button" class="btn btn-success" data-action="confirmar-devolucion-grupo" data-prestamo="' + esc(prestamoId) + '" data-carro="' + c + '">' + icon('check') + 'Devolver ' + items.length + ' equipos</button>'
    });
  }

  function accionConfirmarDevolucionGrupo(boton) {
    var ov = boton.closest('.modal-overlay');
    var pid = boton.dataset.prestamo;
    var carro = Number(boton.dataset.carro);
    var nota = ov ? String(($('#dev-grupo-nota', ov) || {}).value || '').trim() : '';
    var res = devolverGrupo(pid, carro, { notaDanio: nota });
    if (!res.ok) { toast(res.error, 'error'); return; }
    cerrarTodosLosModales();
    toast('Se registró la devolución de ' + res.devueltos + ' ' + plural(res.devueltos, 'equipo', 'equipos') + ' del ' + nombreCarro(carro) + '.', 'success');
    renderRoute();
    actualizarChrome();
  }

  function abrirDevolucionCarro(carro) {
    var c = Number(carro);
    var pendientes = pendientesDeCarro(c);
    if (!pendientes.length) { toast('No hay equipos pendientes en ese carro.', 'warning'); return; }
    var porPrestamo = {};
    pendientes.forEach(function (x) {
      if (!porPrestamo[x.prestamo.id]) porPrestamo[x.prestamo.id] = { prestamo: x.prestamo, items: [] };
      porPrestamo[x.prestamo.id].items.push(x.item);
    });
    var grupos = Object.keys(porPrestamo).map(function (pid) { return porPrestamo[pid]; });
    var totalCarro = notebooksDeCarro(c).length;
    var body = '<div class="detail-grid" style="padding:0">' +
      '<div class="detail-item span-2"><span class="detail-label">Carro</span><span class="detail-value">' + esc(nombreCarro(c)) + '</span><span class="field-hint">' + pendientes.length + ' de ' + totalCarro + ' equipos pendientes</span></div>' +
      '</div>' +
      '<div class="field"><label>Préstamos incluidos</label><div class="aviso-list">' +
      grupos.map(function (g) {
        return '<div class="aviso-item">' + icon('user') + '<span><strong>' + esc(g.prestamo.docenteNombre) + '</strong> · ' + esc(g.prestamo.curso) + '</span>' +
          '<span class="aviso-date">' + g.items.length + ' ' + esc(plural(g.items.length, 'equipo', 'equipos')) + ' · ' + esc(g.prestamo.id) + '</span></div>';
      }).join('') +
      '</div></div>' +
      '<div class="field"><label>Equipos incluidos</label><div class="chips">' + pendientes.map(function (x) { return '<span class="chip" style="padding-right:10px">' + esc(x.item.notebookId) + '</span>'; }).join('') + '</div></div>' +
      '<div class="field"><label for="dev-carro-nota">Observación para todos <span class="text-muted" style="font-weight:400">(opcional)</span></label>' +
      '<textarea id="dev-carro-nota" class="textarea" rows="3" placeholder="Ej.: devolución completa del carro en buen estado."></textarea></div>' +
      '<div class="form-note info">' + icon('info') + '<div>Se devolverán todos los equipos pendientes de este carro, aunque pertenezcan a préstamos distintos. Las fotos se cargan desde la devolución individual.</div></div>';
    openModal({
      title: 'Devolver carro completo',
      subtitle: 'Se registrará la devolución de todos los equipos pendientes de ' + esc(nombreCarro(c)) + '.',
      size: 'lg',
      icono: 'undo',
      body: body,
      footer: '<button type="button" class="btn btn-ghost" data-close-modal>Cancelar</button>' +
        '<button type="button" class="btn btn-success" data-action="confirmar-devolucion-carro" data-carro="' + c + '">' + icon('check') + 'Devolver ' + pendientes.length + ' equipos</button>'
    });
  }

  function accionConfirmarDevolucionCarro(boton) {
    var ov = boton.closest('.modal-overlay');
    var carro = Number(boton.dataset.carro);
    var nota = ov ? String(($('#dev-carro-nota', ov) || {}).value || '').trim() : '';
    var res = devolverCarro(carro, { notaDanio: nota });
    if (!res.ok) { toast(res.error, 'error'); return; }
    cerrarTodosLosModales();
    toast('Se devolvieron ' + res.devueltos + ' ' + plural(res.devueltos, 'equipo', 'equipos') + ' del ' + nombreCarro(carro) + '.', 'success');
    renderRoute();
    actualizarChrome();
  }

  function accionDevolverTodos(boton) {
    var pid = boton.dataset.prestamo;
    var p = DB.prestamos.find(function (x) { return x.id === pid; });
    if (!p) { toast('No se encontró el préstamo.', 'error'); return; }
    var pendientesP = p.items.filter(function (i) { return !i.devuelta; });
    if (!pendientesP.length) { toast('El préstamo ya fue devuelto por completo.', 'warning'); return; }
    confirmDialog({
      title: 'Devolver todos los equipos',
      subtitle: 'Se registrará la devolución de los equipos pendientes.',
      icono: 'undo',
      tono: 'info',
      confirmText: 'Devolver ' + pendientesP.length + ' equipos',
      message: '¿Confirmás la devolución de <strong>' + pendientesP.length + ' ' + esc(plural(pendientesP.length, 'equipo', 'equipos')) + '</strong> del préstamo de ' + esc(p.docenteNombre) + '?',
      details: '<ul><li><strong>Curso:</strong> ' + esc(p.curso) + '</li>' +
        '<li>' + pendientesP.length + ' ' + esc(plural(pendientesP.length, 'equipo pendiente', 'equipos pendientes')) + '</li></ul>' +
        '<ul>' + pendientesP.map(function (i) { return '<li>' + esc(i.notebookId) + '</li>'; }).join('') + '</ul>'
    }).then(function (ok) {
      if (!ok) return;
      var res = devolverTodoPrestamo(pid);
      cerrarTodosLosModales();
      if (!res.ok) { toast(res.error, 'error'); return; }
      toast('Se devolvieron ' + res.devueltos + ' ' + plural(res.devueltos, 'equipo', 'equipos') + '. El préstamo quedó cerrado.', 'success');
      renderRoute();
      actualizarChrome();
    });
  }

  /* --------------------------- Préstamo -------------------------------- */

  function accionConfirmarPrestamo() {
    var draft = UI.prestamo.draft;
    if (!draft) { toast('No hay un préstamo pendiente de confirmación.', 'warning'); return; }
    var docente = getDocente(draft.docenteId);
    if (!docente) { toast('El docente ya no existe.', 'error'); UI.prestamo.draft = null; renderRoute(); return; }
    confirmDialog({
      title: 'Confirmar préstamo',
      subtitle: 'Los equipos quedarán marcados como prestados.',
      icono: 'check-circle',
      tono: 'info',
      confirmText: 'Sí, registrar préstamo',
      message: '¿Confirmás la entrega de <strong>' + draft.notebookIds.length + ' ' + esc(plural(draft.notebookIds.length, 'equipo', 'equipos')) + '</strong> a ' + esc(nombreDocente(docente)) + '?',
      details: '<ul><li><strong>Curso:</strong> ' + esc(draft.curso) + '</li>' +
        '<li><strong>Carro:</strong> ' + draft.carro + '</li>' +
        '<li><strong>Notebooks:</strong> ' + esc(draft.notebookIds.join(', ')) + '</li></ul>'
    }).then(function (ok) {
      if (!ok) return;
      var res = crearPrestamo(draft);
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      var prestamo = res.prestamo;
      resetPrestamo();
      toast('El préstamo ' + prestamo.id + ' se registró correctamente.', 'success', 'Préstamo registrado');
      if (rutaDesdeHash() !== 'pendientes') {
        history.replaceState(null, '', '#/pendientes');
      }
      UI.ruta = 'pendientes';
      renderRoute();
      actualizarChrome();
      abrirExitoPrestamo(prestamo);
    });
  }

  /* ----------------------------- Acciones ------------------------------ */

  var ACCIONES = {
    'abrir-sidebar': function () { document.body.classList.add('sidebar-open'); },
    'cerrar-sidebar': function () { document.body.classList.remove('sidebar-open'); },
    'logout': function () { cerrarSesion(); },
    'ir-pendientes': function () {
      if (!SESION) return;
      navegar(SESION.rol === 'admin' ? 'pendientes' : 'mis-prestamos');
    },
    'ver-password': function (boton) {
      var input = document.getElementById(boton.dataset.target);
      if (!input) return;
      var mostrar = input.type === 'password';
      input.type = mostrar ? 'text' : 'password';
      boton.innerHTML = icon(mostrar ? 'eye-off' : 'eye');
      boton.setAttribute('aria-label', mostrar ? 'Ocultar contraseña' : 'Mostrar contraseña');
    },
    'pagina': function (boton) {
      var scope = boton.dataset.scope;
      var page = Number(boton.dataset.page);
      if (!UI[scope] || !page) return;
      UI[scope].page = page;
      renderRoute();
    },
    'nuevo-prestamo': function () {
      resetPrestamo();
      cerrarTodosLosModales();
      navegar('prestamo');
    },
    'revisar-prestamo': function () { revisarPrestamo(); },
    'editar-prestamo': function () {
      UI.prestamo.draft = null;
      renderRoute();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    'confirmar-prestamo': function () { accionConfirmarPrestamo(); },
    'seleccionar-todas': function () {
      var carro = Number(UI.prestamo.carro);
      if (!carro) return;
      disponiblesDeCarro(carro).forEach(function (nb) { UI.prestamo.seleccion.add(nb.id); });
      actualizarResumenSeleccion();
    },
    'limpiar-seleccion': function () {
      UI.prestamo.seleccion.clear();
      actualizarResumenSeleccion();
    },
    'quitar-seleccion': function (boton) {
      UI.prestamo.seleccion.delete(boton.dataset.id);
      actualizarResumenSeleccion();
    },
    'abrir-carro': function (boton) {
      UI.carros.abierto = Number(boton.dataset.carro);
      UI.carros.filtro = 'todas';
      UI.carros.busqueda = '';
      window.scrollTo(0, 0);
      renderRoute();
    },
    'volver-carros': function () {
      UI.carros.abierto = null;
      renderRoute();
    },
    'filtro-carro': function (boton) {
      UI.carros.filtro = boton.dataset.filtro || 'todas';
      renderRoute();
    },
    'agregar-notebook': function (boton) { agregarNotebook(boton.dataset.carro, boton); },
    'eliminar-notebook': function (boton) { eliminarNotebook(boton.dataset.id); },
    'editar-notebook': function (boton) { abrirEditarNotebook(boton.dataset.id); },
    'guardar-notebook': function (boton) { guardarEdicionNotebook(boton); },
    'historial-notebook': function (boton) { abrirHistorialNotebook(boton.dataset.id); },
    'ver-foto-dano': function (boton) { abrirFotoDano(boton); },
    'quitar-foto-dano': function (boton) {
      var ov = boton.closest('.modal-overlay');
      if (!ov || !Array.isArray(ov._fotosDano)) return;
      var indice = Number(boton.dataset.index);
      var foto = ov._fotosDano[indice];
      ov._fotosDano.splice(indice, 1);
      renderFotosDano(ov);
      if (foto && foto.archivo) {
        llamarApi('DELETE', 'api/danos/foto/' + encodeURIComponent(foto.archivo)).catch(function () {});
      }
    },
    'estado-dano': function (boton) { accionEstadoDano(boton); },
    'cambiar-responsable-dano': function (boton) { accionCambiarResponsableDano(boton); },
    'editar-dano': function (boton) { accionEditarDano(boton); },
    'guardar-edicion-dano': function (boton) { guardarEdicionDano(boton); },
    'anular-dano': function (boton) { accionAnularDano(boton); },
    'confirmar-anulacion-dano': function (boton) { confirmarAnulacionDano(boton); },
    'exportar-backup-zip': function () { descargarArchivo('api/respaldo.zip'); },
    'exportar-danos': function () { exportarDanos(); },
    'guardar-responsable-dano': function (boton) { guardarResponsableDano(boton); },
    'limpiar-busqueda-notebook': function () {
      UI.carros.busqueda = '';
      renderRoute();
    },
    'docente-nuevo': function () { abrirFormDocente(null); },
    'docente-editar': function (boton) { abrirFormDocente(boton.dataset.id); },
    'docente-toggle': function (boton) { accionToggleDocente(boton.dataset.id); },
    'docente-eliminar': function (boton) { accionEliminarDocente(boton.dataset.id); },
    'docente-historial': function (boton) { abrirHistorialDocente(boton.dataset.id); },
    'detalle-prestamo': function (boton) { abrirDetallePrestamo(boton.dataset.prestamo); },
    'devolver': function (boton) { accionDevolver(boton); },
    'devolver-todos': function (boton) { accionDevolverTodos(boton); },
    'devolver-grupo': function (boton) { abrirDevolucionGrupo(boton.dataset.prestamo, Number(boton.dataset.carro)); },
    'confirmar-devolucion-grupo': function (boton) { accionConfirmarDevolucionGrupo(boton); },
    'devolver-carro': function (boton) { abrirDevolucionCarro(Number(boton.dataset.carro)); },
    'confirmar-devolucion-carro': function (boton) { accionConfirmarDevolucionCarro(boton); },
    'toggle-grupo-devolucion': function (boton) {
      var destino = document.getElementById(boton.dataset.target);
      if (!destino) return;
      var oculto = destino.classList.toggle('hidden');
      boton.setAttribute('aria-expanded', oculto ? 'false' : 'true');
    },
    'aviso': function (boton) { abrirAviso(boton.dataset.prestamo); },
    'aviso-copiar': function (boton) { accionAvisoCopiar(boton); },
    'aviso-mailto': function (boton) { accionAvisoMailto(boton); },
    'limpiar-devoluciones': function () {
      UI.devoluciones = { q: '', docente: '', carro: '', page: 1, orden: 'prestamo-asc' };
      renderRoute();
    },
    'limpiar-pendientes': function () {
      UI.pendientes = { q: '', estado: 'todos', orden: 'prestamo-asc' };
      renderRoute();
    },
    'limpiar-historial': function () {
      UI.historial = { docente: '', desde: '', hasta: '', carro: '', estado: '', q: '', page: 1, orden: 'prestamo-desc' };
      renderRoute();
    },
    'ordenar': function (boton) {
      var scope = boton.dataset.scope;
      var campo = boton.dataset.campo;
      if (!UI[scope] || !campo) return;
      var partes = String(UI[scope].orden || '').split('-');
      var direccion = partes[0] === campo && partes[1] === 'asc' ? 'desc' : 'asc';
      UI[scope].orden = campo + '-' + direccion;
      UI[scope].page = 1;
      renderRoute();
    },
    'eliminar-prestamo': function (boton) { accionEliminarPrestamo(boton.dataset.prestamo); },
    'exportar-csv': function () { exportarHistorialCSV(); },
    'config-docs': function () { abrirDocsEmail(); },
    'restaurar-plantilla': function () { restaurarPlantillaAviso(); },
    'exportar-backup': function () { exportarBackup(); },
    'importar-backup': function () {
      var input = $('#import-file');
      if (input) input.click();
    },
    'carro-nuevo': function () { abrirFormCarro(null); },
    'carro-editar': function (boton) { abrirFormCarro(boton.dataset.carro); },
    'carro-eliminar': function (boton) { accionEliminarCarro(boton.dataset.carro); },
    'mover-notebooks': function (boton) { abrirMoverNotebooks(boton.dataset.carro); },
    'mover-todos': function (boton) {
      var ov = boton.closest('.modal-overlay');
      if (!ov) return;
      $$('input[name="nbmove"]', ov).forEach(function (x) { x.checked = true; });
    },
    'quitar-foto': function (boton) {
      var ov = boton.closest('.modal-overlay');
      if (!ov || !Array.isArray(ov._fotos)) return;
      ov._fotos.splice(Number(boton.dataset.index), 1);
      renderFotosDevolucion(ov);
    },
    'confirmar-devolucion': function (boton) { accionConfirmarDevolucion(boton); },
    'comprobante': function (boton) { abrirComprobante(boton.dataset.prestamo); },
    'comprobante-imprimir': function (boton) { imprimirComprobante(boton); },
    'firma-limpiar': function (boton) { limpiarFirma(boton.closest('.modal-overlay')); },
    'editar-prestamo-activo': function (boton) { abrirEditarPrestamo(boton.dataset.prestamo); },
    'limpiar-avisos': function () {
      UI.avisos = { q: '', estado: '', docente: '', desde: '', hasta: '', page: 1 };
      renderRoute();
    },
    'reporte-general-pdf': function () { reporteGeneralPDF(); },
    'reporte-inventario-pdf': function () { reporteInventarioPDF(); },
    'reporte-inventario-csv': function () { reporteInventarioCSV(); },
    'reporte-pendientes-pdf': function () { reportePendientesPDF(); },
    'reporte-pendientes-csv': function () { reportePendientesCSV(); },
    'reporte-historial-pdf': function () { reporteHistorialPDF(); },
    'reporte-avisos-pdf': function () { reporteAvisosPDF(); },
    'reporte-avisos-csv': function () { exportarAvisosCSV(); },
    'exportar-avisos-pdf': function () { reporteAvisosPDF(); },
    'exportar-avisos-csv': function () { exportarAvisosCSV(); },
    'reporte-docentes-pdf': function () { reporteDocentesPDF(); },
    'reporte-docentes-csv': function () { reporteDocentesCSV(); }
  };

  /* ---------------------------- Formularios ---------------------------- */

  var FORMULARIOS = {
    'login-admin': iniciarSesionAdmin,
    'prestamo': function () { revisarPrestamo(); },
    'filtro-devoluciones': function (form) {
      UI.devoluciones.q = form.q.value.trim();
      UI.devoluciones.docente = form.docente.value;
      UI.devoluciones.carro = form.carro.value;
      UI.devoluciones.page = 1;
      renderRoute();
    },
    'filtro-pendientes': function (form) {
      UI.pendientes.q = form.q.value.trim();
      UI.pendientes.estado = form.estado.value;
      renderRoute();
    },
    'filtro-historial': function (form) {
      var desde = form.desde.value;
      var hasta = form.hasta.value;
      if (desde && hasta && desde > hasta) {
        toast('La fecha "Desde" no puede ser posterior a la fecha "Hasta".', 'warning');
        return;
      }
      UI.historial.q = form.q.value.trim();
      UI.historial.docente = form.docente.value;
      UI.historial.carro = form.carro.value;
      UI.historial.estado = form.estado.value;
      UI.historial.desde = desde;
      UI.historial.hasta = hasta;
      UI.historial.page = 1;
      renderRoute();
    },
    'docente-form': function (form) { guardarDocente(form); },
    'dano-nuevo': function (form) { guardarDano(form); },
    'carro-form': function (form) { guardarCarro(form); },
    'mover-notebooks': function (form) { moverNotebooks(form); },
    'editar-prestamo': function (form) { guardarEdicionPrestamo(form); },
    'filtro-avisos': function (form) {
      var desde = form.desde.value;
      var hasta = form.hasta.value;
      if (desde && hasta && desde > hasta) {
        toast('La fecha "Desde" no puede ser posterior a la fecha "Hasta".', 'warning');
        return;
      }
      UI.avisos.q = form.q.value.trim();
      UI.avisos.docente = form.docente.value;
      UI.avisos.estado = form.estado.value;
      UI.avisos.desde = desde;
      UI.avisos.hasta = hasta;
      UI.avisos.page = 1;
      renderRoute();
    },
    'config-politica': function (form) { guardarConfigPolitica(form); },
    'config-seguridad': function (form) { guardarConfigSeguridad(form); },
    'config-plantilla': function (form) { guardarConfigPlantilla(form); },
    'test-email': function (form) { enviarCorreoPrueba(form); },
    'config-pass': function (form) { guardarPassword(form); },
    'buscar-notebook': function (form) {
      UI.carros.busqueda = form.q.value.trim();
      UI.carros.abierto = null;
      renderRoute();
    }
  };

  /* ------------------------- Eventos globales -------------------------- */

  function manejarClickGlobal(evento) {
    var objetivo = evento.target;

    var cerrarToast = objetivo.closest('[data-toast-close]');
    if (cerrarToast) {
      var t = cerrarToast.closest('.toast');
      if (t) { t.classList.remove('show'); setTimeout(function () { t.remove(); }, 220); }
      return;
    }

    var nav = objetivo.closest('[data-nav]');
    if (nav) {
      evento.preventDefault();
      navegar(nav.dataset.nav);
      return;
    }

    var cerrar = objetivo.closest('[data-close-modal]');
    if (cerrar) {
      var overlay = cerrar.closest('.modal-overlay');
      if (overlay) cerrarOverlay(overlay);
      // Continúa para ejecutar una acción asociada, si existe.
    }

    var accionModal = objetivo.closest('[data-modal-action]');
    if (accionModal) {
      var ov = accionModal.closest('.modal-overlay');
      if (ov && typeof ov._modalAction === 'function') ov._modalAction(accionModal);
      return;
    }

    if (objetivo.classList && objetivo.classList.contains('modal-overlay')) {
      cerrarOverlay(objetivo);
      return;
    }

    var accion = objetivo.closest('[data-action]');
    if (accion) {
      var fn = ACCIONES[accion.dataset.action];
      if (fn) {
        evento.preventDefault();
        fn(accion, evento);
      }
    }
  }

  function manejarSubmit(evento) {
    var form = evento.target.closest('form[data-form]');
    if (!form) return;
    evento.preventDefault();
    var fn = FORMULARIOS[form.dataset.form];
    if (fn) fn(form, evento);
  }

  function manejarChange(evento) {
    var el = evento.target;
    if (el.id === 'prestamo-docente') {
      var docenteAnterior = getDocente(UI.prestamo.docenteId);
      UI.prestamo.docenteId = el.value;
      var docente = getDocente(el.value);
      var info = $('#docente-info');
      if (info) info.innerHTML = docente ? htmlDocenteInfo(docente) : '';
      var curso = $('#prestamo-curso');
      var cursosAnteriores = (docenteAnterior && docenteAnterior.cursos) || [];
      var valorCurso = curso ? curso.value.trim() : '';
      var sugerido = docente && docente.cursos && docente.cursos.length ? docente.cursos[0] : '';
      if (curso && (!valorCurso || cursosAnteriores.indexOf(valorCurso) !== -1)) curso.value = sugerido;
      return;
    }
    if (el.id === 'prestamo-carro') {
      UI.prestamo.carro = el.value;
      UI.prestamo.seleccion = new Set();
      var wrap = $('#picker-wrap');
      if (wrap) wrap.innerHTML = htmlPicker();
      var error = $('#prestamo-error');
      if (error) error.classList.add('hidden');
      return;
    }
    if (el.matches && el.matches('[data-nb-check]')) {
      if (el.checked) UI.prestamo.seleccion.add(el.value);
      else UI.prestamo.seleccion.delete(el.value);
      actualizarResumenSeleccion();
      return;
    }
    if (el.matches && el.matches('[data-dano-fotos]')) {
      var ovDano = el.closest('.modal-overlay');
      if (ovDano) agregarFotosDano(ovDano, el.files);
      return;
    }
    if (el.matches && el.matches('[data-fotos-input]')) {
      var ov = el.closest('.modal-overlay');
      if (ov) agregarFotosDevolucion(ov, el.files);
      return;
    }
    if (el.matches && el.matches('[data-filtro-danos]')) {
      aplicarFiltroDanos(el);
      return;
    }
    if (el.id === 'dev-como-dano') {
      var ovDev = el.closest('.modal-overlay');
      var cajaDano = ovDev ? $('#dev-dano-box', ovDev) : null;
      if (cajaDano) cajaDano.classList.toggle('hidden', !el.checked);
      return;
    }
    if (el.id === 'import-file') {
      if (el.files && el.files[0]) importarBackup(el.files[0]);
      return;
    }
  }

  function manejarInput(evento) {
    var el = evento.target;

    if (el.matches && el.matches('[data-filtro-danos]')) {
      aplicarFiltroDanos(el);
      return;
    }

    if (el.id === 'buscar-nb') {
      var q = normalizar(el.value);
      var visibles = 0;
      $$('#nb-grid .nb-item').forEach(function (item) {
        var coincide = normalizar(item.dataset.search || '').includes(q);
        item.classList.toggle('hidden', !coincide);
        if (coincide) visibles++;
      });
      var vacio = $('#picker-vacio');
      if (vacio) vacio.classList.toggle('hidden', visibles !== 0);
      return;
    }

    if (el.id === 'buscar-carro') {
      var consulta = normalizar(el.value);
      var vistos = 0;
      var filas = $$('#tabla-carro tbody tr[data-search]');
      filas.forEach(function (tr) {
        var coincide = normalizar(tr.dataset.search || '').includes(consulta);
        tr.classList.toggle('hidden', !coincide);
        if (coincide) vistos++;
      });
      var contador = $('#carro-results-count');
      if (contador) contador.textContent = vistos + ' de ' + filas.length;
      var vacioCarro = $('#carro-filtro-vacio');
      if (vacioCarro) vacioCarro.classList.toggle('hidden', vistos !== 0);
      return;
    }

    if (el.id === 'buscar-docente') {
      var query = normalizar(el.value);
      var contadorDoc = 0;
      var rows = $$('#tabla-docentes tbody tr[data-search]');
      rows.forEach(function (tr) {
        var coincide = normalizar(tr.dataset.search || '').includes(query);
        tr.classList.toggle('hidden', !coincide);
        if (coincide) contadorDoc++;
      });
      var vacioDoc = $('#docentes-filtro-vacio');
      if (vacioDoc) vacioDoc.classList.toggle('hidden', contadorDoc !== 0);
      var cuenta = $('#docentes-count');
      if (cuenta) cuenta.textContent = contadorDoc + ' de ' + rows.length + ' perfiles';
    }
  }

  function manejarTeclado(evento) {
    if (evento.key !== 'Escape') return;
    var modales = $$('.modal-overlay');
    if (modales.length) {
      cerrarOverlay(modales[modales.length - 1]);
    } else {
      document.body.classList.remove('sidebar-open');
    }
  }

  /* ------------------------------ Arranque ----------------------------- */

  async function iniciar() {
    var sesionServidor = await consultarSesionServidor();
    SESION = sesionServidor ? cargarSesion() : null;
    if (sesionServidor && !SESION) {
      guardarSesion({ rol: 'admin', desde: new Date().toISOString(), usuario: sesionServidor.sesion.usuario, nombre: sesionServidor.sesion.nombre });
    }
    if (!sesionServidor) borrarSesion();
    if (SESION) {
      await cargarDB();
      if (SESION_VENCIDA) borrarSesion();
    }

    $$('[data-action="ver-password"]').forEach(function (boton) {
      boton.innerHTML = icon('eye');
    });

    document.addEventListener('click', manejarClickGlobal);
    document.addEventListener('submit', manejarSubmit);
    document.addEventListener('change', manejarChange);
    document.addEventListener('input', manejarInput);
    document.addEventListener('keydown', manejarTeclado);
    document.addEventListener('click', marcarActividad, true);
    document.addEventListener('keydown', marcarActividad, true);
    document.addEventListener('input', marcarActividad, true);
    document.addEventListener('touchstart', marcarActividad, true);
    window.addEventListener('mousemove', marcarActividad);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) volcarDB();
      else marcarActividad();
    });
    window.addEventListener('pagehide', volcarDB);
    window.addEventListener('hashchange', function () {
      if (SESION) renderRoute();
    });

    if (SESION) {
      entrarApp();
    } else {
      mostrarLogin();
      if (location.hash && location.hash !== '#/inicio') history.replaceState(null, '', '#/inicio');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})();
