/* ============================================================================
 * Borrador automático de la captura.
 *
 * Los textos ya los conserva form-state-page.js en localStorage. Aquí se guarda
 * lo que ahí no cabe o se crea después de cargar: ítems de inspección, fotos,
 * imágenes de mapa y listas que se llenan desde la base. Si el celular recarga
 * la página (p. ej. al abrir la cámara), se recupera al volver a entrar.
 *
 * Vive sólo en el dispositivo (IndexedDB), separado por usuario, y se elimina
 * al guardar el reporte, al limpiar el formulario o a las 48 horas.
 * ==========================================================================*/
(function () {
    'use strict';

    var VIGENCIA_MS = 48 * 60 * 60 * 1000;
    var BASE = 'mhr-borrador';
    var ALMACEN = 'capturas';

    var usuario = null;      // sin sesión no se guarda ni se recupera nada
    var listo = false;       // evita pisar el borrador antes de recuperarlo
    var ultimaHuella = null;
    var reloj = null;

    // ── Almacén ──────────────────────────────────────────────────────────────
    function abrir() {
        return new Promise(function (resolve, reject) {
            var req = indexedDB.open(BASE, 1);
            req.onupgradeneeded = function () { req.result.createObjectStore(ALMACEN); };
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { reject(req.error); };
        });
    }

    function operar(modo, accion) {
        return abrir().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(ALMACEN, modo);
                var req = accion(tx.objectStore(ALMACEN));
                tx.oncomplete = function () { db.close(); resolve(req && req.result); };
                tx.onerror = tx.onabort = function () { db.close(); reject(tx.error); };
            });
        });
    }

    // ── Lectura de lo capturado ──────────────────────────────────────────────
    function copiaFotos(fotos) {
        return (fotos || []).map(function (f) { return { name: f.name, dataURL: f.dataURL }; });
    }

    function estadoActual() {
        var estado = { items: [], rescate: copiaFotos(window.faunaRescateFotos), fauna: {}, mapas: {}, listas: {} };
        if (window.mhr && window.mhr.itemsBorrador) estado.items = window.mhr.itemsBorrador.leer();
        Object.keys(window.faunaItemPhotos || {}).forEach(function (tipo) {
            if (window.faunaItemPhotos[tipo].length) estado.fauna[tipo] = copiaFotos(window.faunaItemPhotos[tipo]);
        });
        var form = document.getElementById('fauna-form');
        if (form) {
            Array.prototype.forEach.call(form.querySelectorAll('input[name]'), function (el) {
                if (el.value && el.dataset.mapImage) estado.mapas[el.name] = el.dataset.mapImage;
            });
            Array.prototype.forEach.call(form.querySelectorAll('select[name]'), function (el) {
                if (el.value && !el.disabled) estado.listas[el.name] = el.value;
            });
        }
        return estado;
    }

    function contarFotos(estado) {
        var n = estado.rescate.length;
        estado.items.forEach(function (i) { n += i.fotos.length; });
        Object.keys(estado.fauna).forEach(function (t) { n += estado.fauna[t].length; });
        return n;
    }

    // Las imágenes entran por su tamaño: comparar varios MB en cada toque sería lento.
    function huella(estado) {
        return JSON.stringify(estado, function (clave, valor) {
            return typeof valor === 'string' && valor.indexOf('data:') === 0 ? valor.length + valor.slice(-24) : valor;
        });
    }

    function guardar() {
        clearTimeout(reloj);
        if (!usuario || !listo) return Promise.resolve();
        var estado = estadoActual();
        var nueva = huella(estado);
        if (nueva === ultimaHuella) return Promise.resolve();
        ultimaHuella = nueva;
        var clave = usuario;
        var hayAlgo = estado.items.length || contarFotos(estado) ||
            Object.keys(estado.mapas).length || Object.keys(estado.listas).length;
        return operar('readwrite', function (s) {
            if (!hayAlgo) return s.delete(clave);
            estado.guardado = Date.now();
            return s.put(estado, clave);
        }).catch(function (e) {
            ultimaHuella = null; // se reintenta en el siguiente cambio
            console.warn('[Borrador] No se pudo guardar:', e);
        });
    }

    function programar() {
        clearTimeout(reloj);
        reloj = setTimeout(guardar, 500);
    }

    // ── Recuperación ─────────────────────────────────────────────────────────
    // Las listas de fauna se llenan desde la base y unas dependen de otras
    // (clase → especie): se reintenta hasta que aparezca cada opción.
    function recuperarListas(listas) {
        var form = document.getElementById('fauna-form');
        var faltan = Object.keys(listas);
        var intentos = 0;
        return new Promise(function (resolve) { (function intentar() {
            faltan = faltan.filter(function (nombre) {
                var el = form && form.querySelector('select[name="' + CSS.escape(nombre) + '"]');
                if (!el || el.value) return false;
                var existe = Array.prototype.some.call(el.options, function (o) { return o.value === listas[nombre]; });
                if (!existe || el.disabled) return true;
                el.value = listas[nombre];
                el.dispatchEvent(new Event('change', { bubbles: true }));
                return false;
            });
            if (faltan.length && ++intentos < 30) setTimeout(intentar, 500);
            else resolve();
        })(); });
    }

    function recuperar(estado) {
        var items = window.mhr.itemsBorrador.restaurar(estado.items || []);

        window.faunaRescateFotos = copiaFotos(estado.rescate);
        Object.keys(estado.fauna || {}).forEach(function (tipo) {
            if (window.faunaItemPhotos && window.faunaItemPhotos[tipo]) window.faunaItemPhotos[tipo] = copiaFotos(estado.fauna[tipo]);
        });
        if (window.mostrarFotosFauna) window.mostrarFotosFauna();

        Object.keys(estado.mapas || {}).forEach(function (nombre) {
            var el = document.querySelector('#fauna-form input[name="' + CSS.escape(nombre) + '"]');
            if (!el || !el.value) return;
            el.dataset.mapImage = estado.mapas[nombre];
            el.dispatchEvent(new Event('change', { bubbles: true }));
        });
        recuperarListas(estado.listas || {});

        var fotos = contarFotos(estado);
        var partes = [];
        if (items) partes.push(items + (items === 1 ? ' ítem' : ' ítems'));
        if (fotos) partes.push(fotos + (fotos === 1 ? ' foto' : ' fotos'));
        if (partes.length) window.mhr.toast('↩️ Recuperamos lo que estabas capturando: ' + partes.join(' y '), 'success');
    }

    // El catálogo de ítems avisa cuando ya se pueden armar las tarjetas.
    window.addEventListener('mhr:items-listos', function () {
        var sesion = window.currentUser;
        if (listo || !sesion || !sesion.id) return;
        usuario = String(sesion.id);
        operar('readonly', function (s) { return s.get(usuario); }).then(function (estado) {
            // La práctica del tutorial no es una captura que recuperar
            if (localStorage.getItem('mhr_tutorial_en_curso')) return;
            if (estado && Date.now() - estado.guardado < VIGENCIA_MS) recuperar(estado);
        }).catch(function (e) {
            console.warn('[Borrador] No se pudo recuperar:', e);
        }).then(function () {
            listo = true;
            programar();
            window.dispatchEvent(new Event('mhr:borrador-listo'));
        });
    });

    document.addEventListener('input', programar);
    document.addEventListener('change', programar);
    document.addEventListener('click', programar);
    // Al abrir la cámara la página pasa a segundo plano y puede cerrarse sin aviso.
    document.addEventListener('visibilitychange', function () { if (document.hidden) guardar(); });
    window.addEventListener('pagehide', guardar);

    window.MHRBorrador = {
        guardar: guardar,
        recuperarListas: recuperarListas,
        // Almacén compartido con la cola de fauna sin conexión.
        leer: function (clave) { return operar('readonly', function (s) { return s.get(clave); }); },
        poner: function (clave, valor) { return operar('readwrite', function (s) { return s.put(valor, clave); }); }
    };
})();
