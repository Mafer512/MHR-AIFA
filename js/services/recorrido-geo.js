/* ============================================================================
 * Cálculos de ubicación para los recorridos de camionetas.
 *
 *  - Filtro GPS: combina posición, velocidad y precisión de cada lectura
 *    (filtro de Kalman). Descarta saltos imposibles y evita que el punto
 *    "camine" solo cuando la camioneta está detenida.
 *  - Pistas: qué tramos de 100 m se recorrieron y si un punto está en pista.
 *
 * No toca la pantalla ni la base: se puede probar por separado.
 * ==========================================================================*/
(function (raiz) {
    'use strict';

    // Metros por grado a la latitud del aeropuerto. Son los mismos valores de
    // mhr_recorrido_resumir() en la base.
    var KX = 104818;
    var KY = 110701;
    var TRAMO_M = 100;
    var ANCHO_M = 40;       // separación máxima al eje para contar como pista
    var HUECO_S = 60;       // más de esto entre dos puntos es un hueco sin señal

    var PRECISION_MAXIMA = 40;  // lecturas peores que esto no se registran
    var QUIETO_MS = 0.8;        // m/s; debajo de esto se considera detenida
    var LATIDO_MS = 20000;      // detenida: un punto cada 20 s

    // Metros por grado de longitud a cualquier latitud (elipsoide WGS-84)
    function metrosLng(lat) {
        var f = lat * Math.PI / 180;
        return 111412.84 * Math.cos(f) - 93.5 * Math.cos(3 * f);
    }

    function distancia(a, b) {
        var kx = metrosLng((a.lat + b.lat) / 2);
        return Math.hypot((a.lng - b.lng) * kx, (a.lat - b.lat) * KY);
    }

    function rumboEntre(a, b) {
        var kx = metrosLng(a.lat);
        return (Math.atan2((b.lng - a.lng) * kx, (b.lat - a.lat) * KY) * 180 / Math.PI + 360) % 360;
    }

    function giro(a, b) { return ((b - a + 540) % 360) - 180; }

    // ── Filtro GPS ───────────────────────────────────────────────────────────
    function crearFiltro() {
        var origen = null, kx = 1;
        var x, y, vx, vy;           // metros y m/s respecto al origen
        var p00, p01, p11;          // incertidumbre, igual en ambos ejes
        var t = 0, rumbo = null, rechazos = 0, ancla = null, calmas = 0;
        var previas = [];           // últimos 8 s

        function iniciar(l) {
            origen = { lat: l.lat, lng: l.lng };
            kx = metrosLng(l.lat);
            x = y = vx = vy = 0;
            var s = l.precision / 1.5;
            p00 = s * s; p01 = 0; p11 = 100;
            t = l.t; rechazos = 0; ancla = null; calmas = 0; previas = [];
        }

        function salida(l, quieta) {
            var px = ancla ? ancla.x : x, py = ancla ? ancla.y : y;
            var v = quieta ? 0 : (l.velocidad != null ? l.velocidad : Math.hypot(vx, vy));
            if (!quieta && Math.hypot(vx, vy) > 1.5) rumbo = (Math.atan2(vx, vy) * 180 / Math.PI + 360) % 360;
            return {
                t: l.t, lat: origen.lat + py / KY, lng: origen.lng + px / kx,
                velocidad: v, rumbo: rumbo, precision: l.precision
            };
        }

        /** l: {t (ms), lat, lng, precision (m), velocidad (m/s|null), rumbo (°|null)} */
        function agregar(l) {
            if (!(l.precision > 0) || l.precision > PRECISION_MAXIMA) return null;
            var dt = (l.t - t) / 1000;
            // Primera lectura, o tanto tiempo sin señal que ya no hay qué suavizar
            if (!origen || dt > 20) { iniciar(l); return salida(l, l.velocidad != null && l.velocidad < QUIETO_MS); }
            if (dt <= 0) return null;

            // Predicción: sigue con la misma velocidad, con hasta ±2 m/s² de cambio
            var q = 4;
            var ax = x + vx * dt, ay = y + vy * dt;
            var a00 = p00 + 2 * dt * p01 + dt * dt * p11 + q * Math.pow(dt, 4) / 4;
            var a01 = p01 + dt * p11 + q * Math.pow(dt, 3) / 2;
            var a11 = p11 + q * dt * dt;

            // Corrección con la posición medida
            var mx = (l.lng - origen.lng) * kx, my = (l.lat - origen.lat) * KY;
            var r = Math.pow(l.precision / 1.5, 2);
            var s = a00 + r;
            var ex = mx - ax, ey = my - ay;
            if ((ex * ex + ey * ey) / s > 25) {
                // Salto imposible. Si insiste, el equivocado era el filtro.
                if (++rechazos < 4) return null;
                iniciar(l);
                return salida(l, false);
            }
            rechazos = 0;
            var k0 = a00 / s, k1 = a01 / s;
            x = ax + k0 * ex; y = ay + k0 * ey;
            vx += k1 * ex; vy += k1 * ey;
            p00 = (1 - k0) * a00; p01 = (1 - k0) * a01; p11 = a11 - k1 * a01;

            // Corrección con la velocidad Doppler del GPS, más fina que la posición
            var hayRumbo = l.rumbo != null && isFinite(l.rumbo);
            if (l.velocidad != null && (hayRumbo || l.velocidad < 0.5)) {
                var g = (l.rumbo || 0) * Math.PI / 180;
                var wx = l.velocidad < 0.5 ? 0 : l.velocidad * Math.sin(g);
                var wy = l.velocidad < 0.5 ? 0 : l.velocidad * Math.cos(g);
                var sv = p11 + 0.36;
                var h0 = p01 / sv, h1 = p11 / sv;
                var fx = wx - vx, fy = wy - vy;
                x += h0 * fx; y += h0 * fy; vx += h1 * fx; vy += h1 * fy;
                p00 -= h0 * p01; p01 = (1 - h1) * p01; p11 = (1 - h1) * p11;
            }
            t = l.t;

            // Detenida: el punto queda anclado hasta que de verdad se aleje
            previas.push({ t: t, x: x, y: y });
            while (previas.length > 1 && t - previas[0].t > 8000) previas.shift();
            // Sin velocidad del equipo se usa el avance real de los últimos segundos
            var v0 = previas[0];
            var rapidez = l.velocidad != null ? l.velocidad
                : t > v0.t ? Math.hypot(x - v0.x, y - v0.y) / Math.max(4, (t - v0.t) / 1000) : 0;
            calmas = rapidez < QUIETO_MS ? calmas + 1 : 0;
            if (ancla) {
                var lejos = Math.hypot(x - ancla.x, y - ancla.y);
                if (lejos > Math.max(10, l.precision) || (rapidez > 1.5 && lejos > 2)) ancla = null;
            } else if (calmas >= 3) {
                ancla = { x: x, y: y };
            }
            return salida(l, !!ancla);
        }

        return { agregar: agregar };
    }

    // ── Qué puntos se guardan ────────────────────────────────────────────────
    /**
     * Decide si el punto `p` del filtro se conserva en el recorrido `r`
     * ({ultimo, metros}, que actualiza). Devuelve la fila a enviar o null.
     * android/…/Trazador.java hace lo mismo: si cambia aquí, cambia allá
     * (scripts/quality/comparar-filtro-android.js lo comprueba).
     */
    function registrar(r, p) {
        var u = r.ultimo;
        var quieta = p.velocidad < QUIETO_MS;
        var avance = u ? distancia(u, p) : 0;
        var vuelta = u && u.rumbo != null && p.rumbo != null ? Math.abs(giro(u.rumbo, p.rumbo)) : 0;
        var toca = !u || quieta !== u.quieta || p.t - u.t >= LATIDO_MS ||
            (!quieta && ((avance >= 8 && p.t - u.t >= 2000) || (avance >= 3 && vuelta >= 12)));
        if (!toca || (u && p.t <= u.t)) return null;
        if (u && p.t - u.t <= HUECO_S * 1000) r.metros += avance;
        r.ultimo = { t: p.t, lat: p.lat, lng: p.lng, rumbo: p.rumbo, quieta: quieta };
        return [
            p.t, +p.lat.toFixed(6), +p.lng.toFixed(6), +p.velocidad.toFixed(1),
            p.rumbo == null ? null : Math.round(p.rumbo), Math.round(p.precision)
        ];
    }

    // ── Pistas ───────────────────────────────────────────────────────────────
    /** filas de la tabla pistas_eje → ejes en metros */
    function prepararEjes(filas) {
        return (filas || []).map(function (f) {
            var ax = f.lng1 * KX, ay = f.lat1 * KY;
            var dx = f.lng2 * KX - ax, dy = f.lat2 * KY - ay;
            var largo = Math.hypot(dx, dy);
            return {
                nombre: f.nombre, revisar: f.revisar, largo: largo, ax: ax, ay: ay,
                ux: dx / largo, uy: dy / largo, n: Math.ceil(largo / TRAMO_M)
            };
        });
    }

    function proyectar(p, e) {
        var dx = p.lng * KX - e.ax, dy = p.lat * KY - e.ay;
        return { a: dx * e.ux + dy * e.uy, d: Math.abs(dy * e.ux - dx * e.uy) };
    }

    function pistaDe(p, ejes) {
        for (var i = 0; i < ejes.length; i++) {
            var q = proyectar(p, ejes[i]);
            if (q.d < ANCHO_M && q.a > -30 && q.a < ejes[i].largo + 30) return ejes[i].nombre;
        }
        return null;
    }

    /** Extremos [lat, lng] del tramo i de una pista, para dibujarlo. */
    function tramo(e, i) {
        return [i * TRAMO_M, Math.min((i + 1) * TRAMO_M, e.largo)].map(function (a) {
            return [(e.ay + e.uy * a) / KY, (e.ax + e.ux * a) / KX];
        });
    }

    function coberturaVacia(ejes) {
        var c = {};
        ejes.forEach(function (e) { if (e.revisar) c[e.nombre] = new Array(e.n).fill(false); });
        return c;
    }

    /** Marca en `cob` los tramos que cubre el movimiento de `a` a `b`. */
    function marcar(cob, ejes, a, b) {
        ejes.forEach(function (e) {
            if (!e.revisar) return;
            var p = proyectar(a, e), q = proyectar(b, e);
            if (p.d >= ANCHO_M || q.d >= ANCHO_M) return;
            var fin = Math.min(e.n - 1, Math.floor(Math.max(p.a, q.a) / TRAMO_M));
            for (var i = Math.max(0, Math.floor(Math.min(p.a, q.a) / TRAMO_M)); i <= fin; i++) cob[e.nombre][i] = true;
        });
    }

    function porcentaje(lista) {
        return Math.round(100 * lista.filter(Boolean).length / lista.length);
    }

    /**
     * Convierte la respuesta de la base en puntos {s, lat, lng, kmh, hueco}.
     * En la ruta resumida el hueco viene marcado; en el detalle se deduce.
     */
    function leerPuntos(filas, resumida, anterior) {
        return (filas || []).map(function (f) {
            var p = { s: +f[0], lat: +f[1], lng: +f[2], kmh: +f[3] };
            p.hueco = resumida ? !!f[4] : !!(anterior && p.s - anterior.s > HUECO_S);
            anterior = p;
            return p;
        });
    }

    var api = {
        PRECISION_MAXIMA: PRECISION_MAXIMA, QUIETO_MS: QUIETO_MS, HUECO_S: HUECO_S,
        distancia: distancia, rumboEntre: rumboEntre, giro: giro, crearFiltro: crearFiltro, registrar: registrar,
        prepararEjes: prepararEjes, pistaDe: pistaDe, tramo: tramo,
        coberturaVacia: coberturaVacia, marcar: marcar, porcentaje: porcentaje, leerPuntos: leerPuntos
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else raiz.MHRRecorridoGeo = api;
})(typeof window !== 'undefined' ? window : this);
