/* ============================================================================
 * Tabletas que registran la ruta de la camioneta (app de Android).
 *
 * En la tableta no se ve nada del recorrido: la app lo registra sola. La página
 * sólo avisa a la base quién inició sesión en ella, para que la ruta quede a su
 * nombre, y le pasa a la app el alta o la baja que hace un administrador desde
 * el mapa (mapa-vivo-page.js).
 *
 * Para hablar con la app se abre un enlace mhr://, y Chrome sólo lo permite como
 * respuesta directa a un toque: abrirApp() se llama desde el click, sin esperas.
 * ==========================================================================*/
(function () {
    'use strict';

    // Versión del aviso de privacidad. Vacía mientras no se publique: no se muestra.
    // Para publicarlo: poner aquí '1' y agregar aviso-privacidad.html a
    // scripts/build.js y a sw.js.
    var AVISO = '';
    var LLAVE = 'mhr_tableta';
    var PAQUETE = 'com.opnnlu.mhr';
    var CADA_MS = 5 * 60000;

    // La app abre la página con ?nativa=1, y con &tableta=<id> si ya está dada de alta
    var q = new URLSearchParams(location.search);
    if (q.get('nativa') === '1') sessionStorage.setItem('mhr_nativa', '1');
    var deUrl = q.get('tableta');
    if (deUrl && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(deUrl)) localStorage.setItem(LLAVE, deUrl);
    var nativa = sessionStorage.getItem('mhr_nativa') === '1';
    if (nativa) document.body.classList.add('mhr-nativa');
    if (AVISO) document.querySelectorAll('.enlace-aviso').forEach(function (a) { a.hidden = false; });

    function id() { return localStorage.getItem(LLAVE); }
    function db() { return window.supabaseClient; }
    function conSesion() { return !!(window.currentUser && db()); }

    var ultimoAviso = 0;
    function avisar(enUso) {
        if (!id() || !conSesion()) return Promise.resolve();
        ultimoAviso = Date.now();
        return db().rpc('mhr_tableta_en_uso', { p_tableta: id(), p_en_uso: enUso }).then(function (r) {
            if (r.error) console.warn('[Tableta]', r.error.message);
        }, function () { /* sin internet: se repite en 5 minutos */ });
    }

    window.addEventListener('mhr:sesion', function () { avisar(true); });
    setInterval(function () {
        if (!document.hidden && Date.now() - ultimoAviso >= CADA_MS) avisar(true);
    }, 60000);
    document.addEventListener('visibilitychange', function () {
        if (!document.hidden && Date.now() - ultimoAviso >= CADA_MS) avisar(true);
    });

    // Al cerrar sesión deja de constar su nombre: lo que siga ya no es suyo
    var salir = document.getElementById('logout-btn');
    var saliendo = false;
    if (salir) salir.addEventListener('click', function (e) {
        if (saliendo || !id() || !conSesion()) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        saliendo = true;
        var limite = new Promise(function (ok) { setTimeout(ok, 3000); });
        Promise.race([avisar(false), limite]).then(function () { salir.click(); saliendo = false; });
    }, true);

    function llaveNueva() {
        var b = crypto.getRandomValues(new Uint8Array(32));
        return Array.from(b, function (n) { return n.toString(16).padStart(2, '0'); }).join('');
    }

    var pendiente = null;   // alta registrada en la base que falta pasar a la app

    /** Registra esta tableta en la base. Después hay que llamar a abrirApp() desde un toque. */
    async function registrar(nombre) {
        var llave = llaveNueva();
        var r = await db().rpc('mhr_tableta_registrar', { p_nombre: nombre, p_llave: llave });
        if (r.error) throw r.error;
        localStorage.setItem(LLAVE, r.data);
        pendiente = { accion: 'configurar', id: r.data, llave: llave, nombre: nombre.trim() };
        avisar(true);
    }

    function abrirApp(accion, datos) {
        var p = new URLSearchParams(datos || {});
        location.href = 'intent://tableta/' + accion + (String(p) ? '?' + p : '') + '#Intent;scheme=mhr;package=' + PAQUETE + ';end';
    }

    window.MHRTableta = {
        nativa: nativa,
        id: id,
        registrar: registrar,
        /** Lleva el alta a la app, que pide los permisos y empieza a registrar. */
        configurar: function () {
            if (!pendiente) return false;
            var d = pendiente;
            abrirApp('configurar', { id: d.id, llave: d.llave, nombre: d.nombre });
            return true;
        },
        pendiente: function () { return pendiente; },
        revisar: function () { abrirApp('revisar'); },
        /** La base ya no la acepta; esto sólo hace que la app deje de registrar al instante. */
        olvidar: function (tableta) {
            if (tableta !== id()) return;
            localStorage.removeItem(LLAVE);
            pendiente = null;
            if (nativa) abrirApp('quitar', { id: tableta });
        }
    };
})();
