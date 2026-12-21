/* ============================================================================
 * Recorrido con la app de Android.
 *
 * Dentro de la app, la ubicación la registra el propio teléfono y sigue con la
 * pantalla apagada. La página sólo le pide empezar o terminar, y muestra lo que
 * va llegando a la base.
 *
 * Para pedírselo se abre un enlace mhr://, y Chrome sólo lo permite como
 * respuesta directa a un toque: iniciar(), reactivar() y finalizar() se llaman
 * desde el click, sin esperas de por medio.
 * ==========================================================================*/
(function () {
    'use strict';

    var LLAVE = 'mhr_recorrido_nativo';
    var PAQUETE = 'com.opnnlu.mhr';
    var MAXIMO_MS = 14 * 3600 * 1000;   // igual que Recorrido.MAXIMO_MS en la app
    var SIN_SENAL_MS = 45000;

    // La app abre la página con ?nativa=1
    if (/[?&]nativa=1\b/.test(location.search)) sessionStorage.setItem('mhr_nativa', '1');

    var r = null;               // {id, llave, camioneta, inicio, usuario, registrado}
    var fila = null;            // lo último que recibió la base
    var consultando = false;
    var aviso = function () { };
    try { r = JSON.parse(localStorage.getItem(LLAVE)); } catch (e) { }

    function guardar() {
        if (r) localStorage.setItem(LLAVE, JSON.stringify(r));
        else localStorage.removeItem(LLAVE);
    }

    function pedir(accion) {
        var q = new URLSearchParams({ id: r.id, llave: r.llave, camioneta: r.camioneta, inicio: r.inicio });
        location.href = 'intent://recorrido/' + accion + '?' + q + '#Intent;scheme=mhr;package=' + PAQUETE + ';end';
    }

    function mio() {
        return !!(r && window.currentUser && String(window.currentUser.id) === r.usuario && window.supabaseClient);
    }

    function llaveNueva() {
        var b = crypto.getRandomValues(new Uint8Array(32));
        return Array.from(b, function (n) { return n.toString(16).padStart(2, '0'); }).join('');
    }

    function iniciar(camioneta, usuario) {
        r = { id: crypto.randomUUID(), llave: llaveNueva(), camioneta: camioneta, inicio: Date.now(), usuario: usuario, registrado: false };
        fila = null;
        guardar();
        pedir('iniciar');
        actualizar();
    }

    /** Termina el recorrido en el teléfono y, si hay internet, también en la base. */
    function finalizar() {
        if (!r) return Promise.resolve();
        pedir('finalizar');
        var cierre = fila && mio() ? window.supabaseClient.rpc('mhr_recorrido_enviar', {
            p_id: r.id, p_camioneta: r.camioneta, p_inicio: new Date(r.inicio).toISOString(),
            p_puntos: [], p_fin: new Date().toISOString()
        }) : null;
        r = fila = null;
        guardar();
        // Si no se pudo aquí, lo cierra el teléfono con su último envío
        return Promise.resolve(cierre).catch(function () { });
    }

    async function actualizar() {
        if (r && Date.now() - r.inicio > MAXIMO_MS) { r = fila = null; guardar(); return aviso(); }
        if (!mio() || !navigator.onLine || consultando) return;
        consultando = true;
        var id = r.id;
        try {
            if (!r.registrado) {
                var alta = await window.supabaseClient.rpc('mhr_recorrido_preparar', {
                    p_id: id, p_camioneta: r.camioneta, p_inicio: new Date(r.inicio).toISOString(), p_llave: r.llave
                });
                if (alta.error) throw alta.error;
                if (r && r.id === id) { r.registrado = true; guardar(); }
            }
            var res = await window.supabaseClient.from('recorridos')
                .select('ultima_senal,fin,precision_m').eq('id', id).maybeSingle();
            if (res.error) throw res.error;
            if (!r || r.id !== id) return;
            fila = res.data;
            // Fin igual a la última señal: se cerró solo y se reabre al volver la señal
            if (fila && fila.fin && Date.parse(fila.fin) > Date.parse(fila.ultima_senal)) {
                r = fila = null;
                guardar();
                aviso('terminado');
            }
        } catch (e) {
            console.warn('[Recorrido] Se reintentará:', e.message || e);
        } finally {
            consultando = false;
            aviso();
        }
    }
    setInterval(function () { if (r && !document.hidden) actualizar(); }, 5000);
    document.addEventListener('visibilitychange', function () { if (r && !document.hidden) actualizar(); });

    /** {texto, clase, falla}: `falla` indica que conviene ofrecer reactivarlo */
    function estado() {
        if (!navigator.onLine) return { texto: 'Sin internet, guardado en el teléfono', clase: 'regular' };
        var ultima = fila ? Date.parse(fila.ultima_senal) : r.inicio;
        var edad = Date.now() - ultima;
        if (edad > SIN_SENAL_MS) {
            return {
                texto: fila ? 'Última señal hace ' + Math.max(1, Math.round(edad / 60000)) + ' min' : 'El teléfono no está enviando ubicación',
                clase: 'mal', falla: true
            };
        }
        if (!fila) return { texto: 'Esperando la primera ubicación…', clase: 'regular' };
        var m = Math.round(fila.precision_m);
        return { texto: 'GPS ±' + m + ' m, también con la pantalla apagada', clase: m <= 12 ? 'bien' : 'regular' };
    }

    window.MHRRecorridoNativo = {
        disponible: sessionStorage.getItem('mhr_nativa') === '1',
        activo: function () { return r; },
        iniciar: iniciar,
        reactivar: function () { if (r) pedir('iniciar'); },
        finalizar: finalizar,
        actualizar: actualizar,
        estado: estado,
        alCambiar: function (f) { aviso = f; }
    };
})();
