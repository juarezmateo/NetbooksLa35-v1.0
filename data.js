/* =========================================================================
   data.js — Datos base del sistema
   Sistema de Control de Préstamos de Netbooks
   Escuela Técnica N.º 35 Ing. Eduardo Latzina
   -------------------------------------------------------------------------
   Genera los 31 carros y las 934 notebooks del taller. No incluye docentes
   ni préstamos de ejemplo: los docentes se cargan desde la aplicación.
   ========================================================================= */
(function () {
  'use strict';

  /* Carros del taller y cantidad de equipos de cada uno. */
  var CARROS = [13, 14, 19, 20, 21, 22, 24, 25, 26, 27, 28, 29, 30, 31];
  var CANTIDAD_ESPECIAL = { 30: 32, 31: 32 };

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  /* ------------------------------- Carros ------------------------------- */
  var carros = [];
  CARROS.forEach(function (k) {
    carros.push({ id: k, nombre: 'Carro ' + k });
  });

  /* ------------------------------ Notebooks ----------------------------- */
  var notebooks = [];
  CARROS.forEach(function (c) {
    var total = CANTIDAD_ESPECIAL[c] || 30;
    for (var n = 1; n <= total; n++) {
      notebooks.push({
        id: 'C' + c + '-NB' + pad2(n),
        carro: c,
        numero: n,
        estado: 'disponible',
        prestamoActivo: null
      });
    }
  });

  window.SEED_DATA = {
    carros: carros,
    docentes: [],
    notebooks: notebooks,
    prestamos: [],
    auditoria: []
  };

  window.SEED_INFO = {
    carros: CARROS.length,
    notebooks: notebooks.length
  };
})();
