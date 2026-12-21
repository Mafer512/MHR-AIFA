/* ============================================================================
 * Recorrido del oficial: registra por dónde pasa su camioneta.
 *
 * Empieza y termina sólo cuando el oficial lo indica. Cada punto se guarda
 * primero en el dispositivo y después se envía, así que sin señal no se pierde
 * nada. Si la página se recarga (p. ej. al abrir la cámara) sigue sola.
 *
 * Límite del navegador: con la pantalla apagada u otra app al frente no hay
 * ubicación. Por eso se mantiene encendida la pantalla y, si aun así hubo un
 * hueco, se avisa y queda registrado como hueco.
 * ==========================================================================*/
(function () {
    'use strict';

    var Geo = window.MHRRecorridoGeo;
    var LLAVE_USUARIO = 'mhr_recorrido_usuario';
    var LLAVE_CAMIONETA = 'mhr_recorrido_camioneta';
    var LLAVE_LISTA = 'mhr_camionetas';
    var ENVIO_MS = 5000;
    var LATIDO_MS = 20000;               // detenida: un punto cada 20 s
    var ABANDONO_MS = 3 * 3600 * 1000;   // igual que el mantenimiento de la base
    var LOTE = 500;

    var usuario = null;      // dueño de `cola`
    var cola = [];           // recorridos por enviar; el activo no tiene `fin`
    var enviando = null;
    var vigia = null;        // id de watchPosition
    var filtro = null;
    var ultimaLectura = 0;   // cualquier respuesta del GPS
    var ultimoBueno = 0;     // última lectura con precisión aceptable
    var precision = null;
    var pantalla = null;     // bloqueo de apagado de pantalla
    var errorGps = '';
    var sucio = false;

    function activo() {
        var r = cola[cola.length - 1];
        return r && !r.fin ? r : null;
    }
    function toast(texto, tipo) { if (window.mhr && window.mhr.toast) window.mhr.toast(texto, tipo); }
    function esc(t) { var d = document.createElement('div'); d.textContent = t == null ? '' : t; return d.innerHTML; }

    // ── Almacén del dispositivo ──────────────────────────────────────────────
    function guardar() {
        if (!usuario || !sucio) return Promise.resolve();
        sucio = false;
        if (activo()) localStorage.setItem(LLAVE_USUARIO, usuario);
        else localStorage.removeItem(LLAVE_USUARIO);
        return window.MHRBorrador.poner('recorrido:' + usuario, cola).catch(function (e) {
            sucio = true;
            console.warn('[Recorrido] No se pudo guardar en el dispositivo:', e);
        });
    }

    // ── Envío ────────────────────────────────────────────────────────────────
    function conSesion() {
        return !!(window.currentUser && String(window.currentUser.id) === usuario && window.supabaseClient);
    }

    async function enviarCola() {
        while (cola.length) {
            var r = cola[0];
            var lote = r.puntos.slice(0, LOTE);
            var cierra = r.fin && lote.length === r.puntos.length;
            // Sin puntos aún no se abre en la base: puede faltar el permiso de ubicación
            if (!lote.length && !cierra) return;
            var res = await window.supabaseClient.rpc('mhr_recorrido_enviar', {
                p_id: r.id, p_camioneta: r.camioneta, p_inicio: new Date(r.inicio).toISOString(),
                p_puntos: lote, p_fin: cierra ? new Date(r.fin).toISOString() : null
            });
            if (res.error) {
                // La base no lo aceptará nunca (p. ej. lleva más de 30 días guardado)
                if (res.error.code === '22023' && r.fin) { cola.shift(); sucio = true; continue; }
                throw res.error;
            }
            r.puntos.splice(0, lote.length);
            r.abierto = true;
            sucio = true;
            if (cierra) cola.shift();
        }
    }

    function enviar() {
        if (enviando) return enviando;
        if (!cola.length || !conSesion() || !navigator.onLine) return Promise.resolve();
        enviando = enviarCola().catch(function (e) {
            console.warn('[Recorrido] Se reintentará el envío:', e.message || e);
        }).then(function () {
            enviando = null;
            pintar();
            return guardar();
        });
        return enviando;
    }

    // ── GPS ──────────────────────────────────────────────────────────────────
    function alLeer(pos) {
        var r = activo();
        if (!r) return;
        var c = pos.coords, ahora = Date.now();
        // Algunos equipos entregan una hora de GPS equivocada
        var t = Math.abs(pos.timestamp - ahora) < 60000 ? Math.round(pos.timestamp) : ahora;
        ultimaLectura = ahora;
        precision = c.accuracy;
        errorGps = '';

        var p = filtro.agregar({
            t: t, lat: c.latitude, lng: c.longitude, precision: c.accuracy,
            velocidad: c.speed != null && isFinite(c.speed) ? c.speed : null,
            rumbo: c.heading != null && isFinite(c.heading) ? c.heading : null
        });
        if (c.accuracy <= Geo.PRECISION_MAXIMA) ultimoBueno = ahora;
        if (!p) return pintar();

        var u = r.ultimo;
        var quieta = p.velocidad < Geo.QUIETO_MS;
        var avance = u ? Geo.distancia(u, p) : 0;
        var vuelta = u && u.rumbo != null && p.rumbo != null ? Math.abs(Geo.giro(u.rumbo, p.rumbo)) : 0;
        var toca = !u || quieta !== u.quieta || p.t - u.t >= LATIDO_MS ||
            (!quieta && ((avance >= 8 && p.t - u.t >= 2000) || (avance >= 3 && vuelta >= 12)));
        if (toca && (!u || p.t > u.t)) {
            if (u && p.t - u.t <= Geo.HUECO_S * 1000) r.metros += avance;
            r.puntos.push([
                p.t, +p.lat.toFixed(6), +p.lng.toFixed(6), +p.velocidad.toFixed(1),
                p.rumbo == null ? null : Math.round(p.rumbo), Math.round(p.precision)
            ]);
            r.ultimo = { t: p.t, lat: p.lat, lng: p.lng, rumbo: p.rumbo, quieta: quieta };
            sucio = true;
        }
        pintar();
    }

    function alFallar(e) {
        if (e.code === 1) {
            // Permiso negado: si apenas se iniciaba, no hay recorrido que guardar
            var r = activo();
            if (r && !r.ultimo) { cola.pop(); sucio = true; detenerGps(); guardar(); ayudaPermiso(); }
            else errorGps = 'Sin permiso de ubicación';
        } else if (!navigator.onLine || e.code === 2) {
            errorGps = 'Sin señal GPS';
        }
        pintar();
    }

    var OPCIONES = { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 };

    function arrancarGps() {
        if (vigia !== null) return;
        filtro = Geo.crearFiltro();
        ultimaLectura = Date.now();
        vigia = navigator.geolocation.watchPosition(alLeer, alFallar, OPCIONES);
        mantenerPantalla();
    }

    function detenerGps() {
        if (vigia !== null) navigator.geolocation.clearWatch(vigia);
        vigia = null;
        precision = null;
        errorGps = '';
        if (pantalla) { pantalla.release().catch(function () { }); pantalla = null; }
    }

    function mantenerPantalla() {
        if (!('wakeLock' in navigator) || document.hidden || vigia === null || pantalla) return;
        navigator.wakeLock.request('screen').then(function (b) {
            if (vigia === null) return b.release();
            pantalla = b;
            b.addEventListener('release', function () { if (pantalla === b) pantalla = null; });
        }).catch(function () { /* batería baja: el sistema puede negarlo */ });
    }

    // Cada 5 s: enviar, y si el GPS dejó de avisar (detenida), preguntarle.
    setInterval(function () {
        if (vigia !== null && Date.now() - ultimaLectura > 15000 && !document.hidden) {
            navigator.geolocation.getCurrentPosition(alLeer, alFallar, OPCIONES);
        }
        mantenerPantalla();
        if (cola.length) { guardar(); enviar(); pintar(); }
    }, ENVIO_MS);

    document.addEventListener('visibilitychange', function () {
        if (document.hidden) { guardar(); return; }
        if (vigia === null) return;
        mantenerPantalla();
        // El navegador suele suspender la vigilancia al pasar a segundo plano
        var hueco = Math.round((Date.now() - ultimaLectura) / 1000);
        navigator.geolocation.clearWatch(vigia);
        vigia = navigator.geolocation.watchPosition(alLeer, alFallar, OPCIONES);
        if (hueco > Geo.HUECO_S) {
            toast('⚠️ Tu ubicación no se registró durante ' + Math.round(hueco / 60) +
                ' min porque la app no estaba al frente. Déjala abierta.', 'warning');
        }
    });
    window.addEventListener('pagehide', guardar);
    window.addEventListener('online', enviar);

    // ── Iniciar y finalizar ──────────────────────────────────────────────────
    function iniciar(camioneta) {
        if (activo()) return;
        if (!('geolocation' in navigator)) { toast('⚠️ Este dispositivo no tiene ubicación.', 'warning'); return; }
        localStorage.setItem(LLAVE_CAMIONETA, camioneta);
        document.querySelectorAll('.rec-lista').forEach(function (sel) { sel.value = camioneta; });
        cola.push({ id: crypto.randomUUID(), camioneta: camioneta, inicio: Date.now(), fin: null, puntos: [], metros: 0, ultimo: null, abierto: false });
        sucio = true;
        guardar();
        arrancarGps();
        pintar();
    }

    function finalizar() {
        var r = activo();
        if (!r) return Promise.resolve();
        detenerGps();
        r.fin = Math.max(Date.now(), r.ultimo ? r.ultimo.t : 0);
        // Sin un solo punto no hay nada que conservar
        if (!r.ultimo) cola.pop();
        sucio = true;
        pintar();
        return guardar().then(enviar);
    }

    function ayudaPermiso() {
        alert('Para registrar el recorrido hay que permitir la ubicación.\n\n' +
            'En Android: toca el candado (o el ícono junto a la dirección), Permisos, Ubicación, Permitir.\n' +
            'Si instalaste la app: mantén presionado su ícono, Información de la app, Permisos, Ubicación, ' +
            '"Permitir mientras se usa" y activa "Usar ubicación precisa".');
    }

    // ── Pantalla ─────────────────────────────────────────────────────────────
    var barra = document.getElementById('recorrido-barra');
    var dialogo = document.getElementById('recorrido-dialogo');

    function reloj(ms) {
        var s = Math.max(0, Math.floor(ms / 1000));
        var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
        return (h ? h + ' h ' : '') + m + ' min';
    }

    function estadoGps() {
        if (errorGps) return { texto: errorGps, clase: 'mal' };
        if (precision == null) return { texto: 'Buscando GPS…', clase: 'regular' };
        if (precision > 500) return { texto: 'Activa "Ubicación precisa"', clase: 'mal' };
        if (Date.now() - ultimoBueno > 15000) return { texto: 'GPS débil, ±' + Math.round(precision) + ' m', clase: 'mal' };
        return { texto: 'GPS ±' + Math.round(precision) + ' m', clase: precision <= 12 ? 'bien' : 'regular' };
    }

    function puedeRecorrer() {
        var V = window.MHRViewPermissions;
        return !!(V && V.get() && V.puedeEditar('revision'));
    }

    function pintar() {
        if (!barra) return;
        var r = activo();
        var enRevision = !!document.querySelector('#revision-section.active');
        barra.hidden = !(usuario && conSesion() && (r || (enRevision && puedeRecorrer())));
        barra.classList.toggle('activa', !!r);
        barra.querySelector('.rec-inactiva').hidden = !!r;
        barra.querySelector('.rec-activa').hidden = !r;
        if (!r) return;
        var g = estadoGps();
        barra.querySelector('.rec-camioneta').textContent = r.camioneta;
        barra.querySelector('.rec-tiempo').textContent = reloj(Date.now() - r.inicio);
        barra.querySelector('.rec-km').textContent = (r.metros / 1000).toFixed(1) + ' km';
        var gps = barra.querySelector('.rec-gps');
        gps.textContent = g.texto;
        gps.className = 'rec-gps ' + g.clase;
        var n = r.puntos.length;
        barra.querySelector('.rec-envio').textContent = !navigator.onLine ? 'Sin internet, guardado en el equipo'
            : n > 20 ? 'Enviando lo guardado' : '';
    }

    function llenarListas(nombres) {
        var previa = localStorage.getItem(LLAVE_CAMIONETA);
        document.querySelectorAll('.rec-lista').forEach(function (sel) {
            var elegida = sel.value || previa;
            sel.innerHTML = '<option value="">Elige tu camioneta</option>' + nombres.map(function (n) {
                return '<option' + (n === elegida ? ' selected' : '') + '>' + esc(n) + '</option>';
            }).join('');
        });
    }

    async function cargarCamionetas() {
        var lista = [];
        try { lista = JSON.parse(localStorage.getItem(LLAVE_LISTA)) || []; } catch (e) { }
        llenarListas(lista);
        var res = await window.supabaseClient.from('camionetas').select('nombre').eq('activa', true).order('id');
        if (res.error) return;
        lista = res.data.map(function (c) { return c.nombre; });
        localStorage.setItem(LLAVE_LISTA, JSON.stringify(lista));
        llenarListas(lista);
    }

    function iniciarDesde(cont) {
        var sel = cont.querySelector('.rec-lista');
        if (!sel.value) { toast('Elige tu camioneta para iniciar.', 'warning'); sel.focus(); return false; }
        iniciar(sel.value);
        return true;
    }

    if (barra) {
        barra.querySelector('.rec-iniciar').addEventListener('click', function () { iniciarDesde(barra); });
        barra.querySelector('.rec-finalizar').addEventListener('click', function () {
            if (!confirm('¿Finalizar el recorrido? Se dejará de registrar tu ubicación.')) return;
            finalizar().then(function () {
                toast(cola.length ? 'Recorrido guardado. Se enviará al volver la señal.' : '✅ Recorrido finalizado y enviado', 'success');
            });
        });
    }
    if (dialogo) {
        dialogo.querySelector('.rec-iniciar').addEventListener('click', function () { if (iniciarDesde(dialogo)) dialogo.close(); });
        dialogo.querySelector('.rec-despues').addEventListener('click', function () { dialogo.close(); });
    }
    document.addEventListener('click', function (e) {
        if (e.target.closest && e.target.closest('.sidebar-tab')) setTimeout(pintar, 0);
    });

    // Cerrar sesión termina el recorrido: nadie queda rastreado después de salir.
    var salir = document.getElementById('logout-btn');
    if (salir) salir.addEventListener('click', function (e) {
        if (!activo()) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        if (!confirm('Tienes un recorrido en curso. ¿Finalizarlo y cerrar sesión?')) return;
        var limite = new Promise(function (ok) { setTimeout(ok, 5000); });
        Promise.race([finalizar(), limite]).then(function () { salir.click(); });
    }, true);

    // ── Instalar como app ────────────────────────────────────────────────────
    // Chrome avisa cuando el equipo puede instalarla y aún no la tiene.
    var instalar = null;
    var botonInstalar = document.getElementById('rec-instalar');
    window.addEventListener('beforeinstallprompt', function (e) {
        e.preventDefault();
        instalar = e;
        if (botonInstalar) botonInstalar.hidden = false;
    });
    window.addEventListener('appinstalled', function () { if (botonInstalar) botonInstalar.hidden = true; });
    if (botonInstalar) botonInstalar.addEventListener('click', function () {
        if (!instalar) return;
        instalar.prompt();          // sólo se puede usar una vez
        instalar = null;
        botonInstalar.hidden = true;
    });

    // ── Arranque ─────────────────────────────────────────────────────────────
    function cargarCola(id) {
        return window.MHRBorrador.leer('recorrido:' + id).catch(function () { return null; }).then(function (g) {
            usuario = id;
            cola = Array.isArray(g) ? g : [];
            var r = activo();
            if (!r) return;
            var ultima = r.ultimo ? r.ultimo.t : r.inicio;
            if (Date.now() - ultima > ABANDONO_MS) { r.fin = ultima; sucio = true; return; }
            arrancarGps();
        });
    }

    // Antes de volver a escribir la contraseña el recorrido ya sigue registrando.
    var previo = localStorage.getItem(LLAVE_USUARIO);
    var carga = previo ? cargarCola(previo) : Promise.resolve();

    window.addEventListener('mhr:sesion', async function () {
        var id = String(window.currentUser.id);
        await carga;
        if (usuario && usuario !== id) {
            // Entró otra persona: el recorrido anterior termina en su último punto
            var r = activo();
            if (r) { detenerGps(); r.fin = r.ultimo ? r.ultimo.t : r.inicio; sucio = true; await guardar(); }
            usuario = null;
        }
        if (!usuario) await cargarCola(id);
        cargarCamionetas();
        await guardar();
        enviar();

        // Los permisos llegan un momento después de la sesión
        for (var i = 0; i < 40 && !window.MHRViewPermissions.get(); i++) {
            await new Promise(function (ok) { setTimeout(ok, 250); });
        }
        pintar();
        if (activo()) { toast('📍 Tu recorrido sigue en curso', 'success'); return; }
        // Se ofrece a quien captura en campo, no a los administradores
        if (puedeRecorrer() && !window.MHRViewPermissions.get().total && dialogo && dialogo.showModal && !dialogo.open) dialogo.showModal();
    });

    window.MHRRecorrido = { activo: activo, finalizar: finalizar };
})();
