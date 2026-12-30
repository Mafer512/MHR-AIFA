/* ============================================================================
 * Quién es quién en los reportes de infracción.
 *
 * Una persona es su TIA; sin TIA, su nombre. La TIA se compara sin distinguir
 * O de 0 ni I/L de 1, que se confunden al copiarla de la credencial; en ese
 * caso los nombres también deben ser compatibles ("Ana Ruiz" y "Ana Ruiz
 * Soto"). Todo lo demás que se parezca sólo se sugiere: lo decide quien captura.
 *
 * Funciones puras, sin pantalla: las usa js/pages/infracciones-page.js y las
 * prueba scripts/quality/check-infraccion-personas.js.
 * ==========================================================================*/
(function (raiz) {
    'use strict';

    function normal(t) {
        return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    }
    var memoria = {};   // se comparan los mismos nombres muchas veces
    function palabras(t) {
        t = String(t || '');
        return memoria[t] || (memoria[t] = normal(t).replace(/[^a-z0-9 ]/g, ' ').split(' ').filter(Boolean));
    }
    function claveTia(t) {
        return String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    }

    // ¿Se convierten una en otra con un solo error de dedo?
    function casiIgual(a, b) {
        if (a === b) return true;
        if (Math.abs(a.length - b.length) > 1) return false;
        var i = 0;
        while (i < a.length && a[i] === b[i]) i++;
        if (a.length === b.length) {
            return a.slice(i + 1) === b.slice(i + 1) ||
                (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)); // letras volteadas
        }
        return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
    }
    function mismaPalabra(a, b) { return a === b || (Math.min(a.length, b.length) >= 4 && casiIgual(a, b)); }

    // Cada palabra de `cortas` tiene su propia pareja en `largas`
    function contenidas(cortas, largas, igual) {
        var libres = largas.slice();
        return cortas.every(function (p) {
            for (var i = 0; i < libres.length; i++) if (igual(p, libres[i])) { libres.splice(i, 1); return true; }
            return false;
        });
    }
    // El nombre corto está completo dentro del largo
    function compatibles(a, b, minimo) {
        var x = palabras(a), y = palabras(b);
        if (x.length > y.length) { var z = x; x = y; y = z; }
        return x.length >= (minimo || 1) && contenidas(x, y, mismaPalabra);
    }

    function agrupar(l) {
        var grupos = [], porTia = {}, porNombre = {};
        function nuevo(clave) {
            var g = { clave: clave, reportes: [], tias: [] };
            grupos.push(g);
            return g;
        }
        l.forEach(function (r) {
            if (!r.tia) return;
            var k = claveTia(r.tia) || r.tia;
            var lista = porTia[k] = porTia[k] || [];
            var g = lista.filter(function (x) { return x.tias.indexOf(r.tia) !== -1; })[0] ||
                lista.filter(function (x) { return x.reportes.some(function (y) { return compatibles(y.infractor, r.infractor); }); })[0];
            if (!g) { g = nuevo('T:' + r.tia); lista.push(g); }
            if (g.tias.indexOf(r.tia) === -1) g.tias.push(r.tia);
            g.reportes.push(r);
            var n = normal(r.infractor);
            porNombre[n] = porNombre[n] || g;
        });
        l.forEach(function (r) {
            if (r.tia) return;
            var n = normal(r.infractor);
            (porNombre[n] = porNombre[n] || nuevo('N:' + n)).reportes.push(r);
        });
        grupos.forEach(function (g) {
            g.reportes.sort(function (a, b) { return (b.fecha + b.hora).localeCompare(a.fecha + a.hora); });
            var ultimo = g.reportes[0];
            // El nombre más completo, si es el mismo que el del último reporte
            g.nombre = g.reportes.reduce(function (mejor, r) {
                return palabras(r.infractor).length > palabras(mejor).length && compatibles(r.infractor, mejor) ? r.infractor : mejor;
            }, ultimo.infractor);
            // Las TIA sólo llevan letras de la A a la F: si con cero queda así, era cero
            var hex = g.tias.filter(function (t) { return /^[0-9A-F]+$/.test(t); })[0];
            g.tia = hex || (ultimo.tia || g.tias[0] || '');
            g.empresa = ultimo.empresa;
            g.ultima = ultimo.fecha;
            var cuenta = {};
            g.reportes.forEach(function (r) { (r.conceptos || []).forEach(function (c) { cuenta[c] = (cuenta[c] || 0) + 1; }); });
            g.conceptos = Object.keys(cuenta).map(Number).sort(function (a, b) { return cuenta[b] - cuenta[a] || a - b; });
        });
        return grupos;
    }

    // Quien corresponde sin duda a lo capturado, o null
    function exacta(grupos, tia, nombre) {
        var k = claveTia(tia), n = normal(nombre);
        if (k) {
            return grupos.filter(function (g) { return g.tias.indexOf(tia) !== -1; })[0] ||
                grupos.filter(function (g) {
                    return g.tias.some(function (t) { return claveTia(t) === k; }) && (!n || compatibles(g.nombre, n));
                })[0] || null;
        }
        if (palabras(n).length < 2) return null;
        return grupos.filter(function (g) { return g.reportes.some(function (r) { return normal(r.infractor) === n; }); })[0] || null;
    }

    /* Personas que podrían ser la que se está capturando, de más a menos segura.
     * `segura`: tan parecida que hay que confirmarla antes de guardar. */
    function buscar(grupos, tia, nombre) {
        var k = claveTia(tia), escritas = palabras(nombre);
        var letras = escritas.join('').length;
        var l = grupos.map(function (g) {
            var suyas = g.tias.map(claveTia);
            var igualTia = !!k && suyas.indexOf(k) !== -1;
            var casiTia = k.length >= 6 && suyas.some(function (t) { return casiIgual(t, k); });
            var mismo = compatibles(g.nombre, nombre, 2);
            var puntos = 0;
            if (igualTia) puntos = 100;
            else if (mismo) puntos = casiTia ? 95 : 80;
            else if (casiTia) puntos = 60;
            else if (k.length >= 3 && !letras && suyas.some(function (t) { return t.indexOf(k) === 0; })) puntos = 70;
            else if (letras >= 3 && contenidas(escritas, palabras(g.nombre), function (a, b) { return b.indexOf(a) === 0 || mismaPalabra(a, b); })) puntos = 50;
            // Con su TIA tal cual y un nombre compatible ya cuenta para ella
            var suya = g.tias.indexOf(tia) !== -1 && compatibles(g.nombre, nombre);
            return { g: g, puntos: puntos, segura: !suya && (igualTia || mismo) };
        }).filter(function (x) { return x.puntos; }).sort(function (a, b) {
            return b.puntos - a.puntos || b.g.reportes.length - a.g.reportes.length || b.g.ultima.localeCompare(a.g.ultima);
        });
        // Con la TIA reconocida, los tocayos sobran
        return l.length && l[0].puntos === 100 ? l.filter(function (x) { return x.puntos === 100; }) : l;
    }

    // ¿Los datos ya están escritos igual que los de esa persona?
    function coincide(g, tia, nombre) {
        return normal(nombre) === normal(g.nombre) && (g.tias.length ? tia === g.tia : !tia);
    }

    // Otra persona del seguimiento que quizá sea la misma
    function parecida(g, grupos) {
        return grupos.filter(function (o) {
            return o !== g && compatibles(o.nombre, g.nombre, 2);
        })[0] || null;
    }

    var api = { normal: normal, claveTia: claveTia, compatibles: compatibles, agrupar: agrupar, exacta: exacta, buscar: buscar, coincide: coincide, parecida: parecida, casiIgual: casiIgual };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else raiz.MHRInfraccionPersonas = api;
})(this);
