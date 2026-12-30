/* ============================================================================
 * Motor de los tutoriales con acompañamiento.
 *
 * Mismo formato que los de AIFA Operaciones: un cursor guía recorre el
 * formulario de verdad, ilumina cada parte, da los toques y escribe, mientras
 * una tarjeta explica. Se ofrece una vez a cada usuario y después queda en el
 * botón "Ver tutorial" de cada formulario.
 *
 * Nunca se guarda nada: el envío queda bloqueado y la práctica se borra
 * siempre, al terminar, al salir a la mitad o si la página se recarga.
 *
 * Lo usan tutorial-reporte-page.js y tutorial-infracciones-page.js:
 *   MHRTutorial.crear({ form, boton, titulo, pasos, enCurso, visto, oferta,
 *       fin: {titulo, texto, boton},
 *       impide():  motivo por el que no se puede empezar, o ''
 *       vacio():   si el formulario está vacío (para ofrecerlo)
 *       limpiar(): borra la práctica })
 * Cada paso: ver (qué se ilumina), accion (lo que hace el cursor la primera
 * vez), titulo, texto y opcional (se omite si no está en pantalla al empezar).
 * ==========================================================================*/
(function () {
    'use strict';

    var tour = null;    // { op, pasos, i, hechos, el: {velo, luz, cursor, card}, ocupado, cuadro }

    function quieto() { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
    function dormir(ms) { return new Promise(function (r) { setTimeout(r, quieto() ? Math.min(ms, 60) : ms); }); }
    function visible(el) { return !!el && el.getClientRects().length > 0; }
    function $(sel) { return Array.prototype.filter.call(document.querySelectorAll(sel), visible)[0] || null; }
    function ver(paso) { return typeof paso.ver === 'function' ? paso.ver() : $(paso.ver); }

    // ── El cursor guía ───────────────────────────────────────────────────────
    async function apuntar(el) {
        if (!tour || !el) return;
        var r = el.getBoundingClientRect();
        var x = r.left + Math.min(r.width / 2, 60), y = r.top + r.height / 2;
        tour.el.cursor.style.opacity = '1';
        tour.el.cursor.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
        await dormir(720);
        return { x: x, y: y };
    }

    async function tocar(buscar) {
        var el = buscar();
        if (!el) return;
        var p = await apuntar(el);
        if (!tour) return;
        var onda = document.createElement('span');
        onda.className = 'tr-onda';
        onda.style.left = p.x + 'px';
        onda.style.top = p.y + 'px';
        document.body.appendChild(onda);
        setTimeout(function () { onda.remove(); }, 650);
        el.click();
        await dormir(380);
    }

    function poner(sel, valor) {
        var el = tour && $(sel);
        if (!el) return;
        el.value = valor;
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    async function escribir(sel, texto) {
        await apuntar($(sel));
        for (var i = 1; i <= texto.length; i++) {
            var el = tour && $(sel);
            if (!el) return;
            el.value = texto.slice(0, i);
            await dormir(28);
        }
        poner(sel, texto);
    }

    // ── Luz y tarjeta ────────────────────────────────────────────────────────
    function angosta() { return window.innerWidth <= 600; }

    function acomodar() {
        var paso = tour.pasos[tour.i];
        var el = paso && ver(paso);
        var luz = tour.el.luz, card = tour.el.card;
        var vw = document.documentElement.clientWidth, vh = window.innerHeight;
        var cw = card.offsetWidth, ch = card.offsetHeight;
        luz.classList.toggle('tr-centro', !el);
        if (!el) {
            luz.style.cssText = 'left:' + vw / 2 + 'px;top:' + vh / 2 + 'px;width:0;height:0';
            card.style.left = (vw - cw) / 2 + 'px';
            card.style.top = (vh - ch) / 2 + 'px';
            return;
        }
        var r = el.getBoundingClientRect(), aire = 8;
        luz.style.cssText = 'left:' + (r.left - aire) + 'px;top:' + (r.top - aire) + 'px;width:' + (r.width + aire * 2) + 'px;height:' + (r.height + aire * 2) + 'px';
        var pie = vh - ch - 12;
        var top = angosta() ? pie : r.bottom + 20;
        if (angosta() && r.bottom + aire > pie && r.top - aire > ch + 12) top = 12; // el final de la página ya no sube más
        if (top > pie) top = r.top - ch - 20;
        if (top < 12) top = pie; // no cabe ni arriba ni abajo: al pie
        card.style.left = Math.max(12, Math.min(vw - cw - 12, r.left + r.width / 2 - cw / 2)) + 'px';
        card.style.top = top + 'px';
    }

    // En celular la tarjeta va al pie, así que lo iluminado se sube
    async function mostrar(el) {
        if (!el) return;
        var r = el.getBoundingClientRect();
        var destino = angosta() || r.height > window.innerHeight * .45 ? 96 : (window.innerHeight - r.height) / 2;
        if (Math.abs(r.top - destino) < 4) return;
        window.scrollBy({ top: r.top - destino, behavior: quieto() ? 'auto' : 'smooth' });
        await dormir(420);
    }

    function pintar(avance, detalle, titulo, texto, botones, sinSalir) {
        tour.el.card.innerHTML =
            '<div class="tr-barra"><i style="width:' + avance + '%"></i></div>' +
            (sinSalir ? '' : '<button type="button" class="tr-cerrar" data-tr="salir" aria-label="Salir del tutorial">×</button>') +
            '<div class="tr-cuerpo" aria-live="polite"><small>' + detalle + '</small><h2 id="tr-titulo">' + titulo + '</h2><p>' + texto + '</p></div>' +
            '<div class="tr-pie">' + botones + '</div>';
    }

    function pintarPaso(ocupado) {
        var n = tour.pasos.length, i = tour.i, paso = tour.pasos[i];
        var apagado = ocupado ? ' disabled' : '';
        pintar(Math.round((i + 1) / (n + 1) * 100), 'Paso ' + (i + 1) + ' de ' + n, paso.titulo, paso.texto,
            (i ? '<button type="button" class="ra-secundario" data-tr="atras"' + apagado + '>Atrás</button>' : '') +
            '<button type="button" class="ra-principal" data-tr="siguiente"' + apagado + '>' + (ocupado ? 'Mira…' : 'Siguiente') + '</button>');
        if (!ocupado) tour.el.card.querySelector('[data-tr="siguiente"]').focus({ preventScroll: true });
    }

    async function irA(i) {
        var t = tour;
        if (i >= t.pasos.length) return terminar();
        t.i = i;
        t.ocupado = true;
        var paso = t.pasos[i];
        var hacer = paso.accion && !t.hechos.has(i);
        t.el.cursor.style.opacity = '0';
        pintarPaso(true);
        await mostrar(ver(paso));
        if (tour !== t) return;
        if (hacer) {
            t.hechos.add(i);
            await dormir(500);
            if (tour === t) await paso.accion();
            if (tour !== t) return;
            await mostrar(ver(paso)); // lo que se tocó pudo mover la página
            if (tour !== t) return;
        }
        t.ocupado = false;
        pintarPaso(false);
    }

    function terminar() {
        tour.i = -1;
        tour.el.cursor.style.opacity = '0';
        pintar(100, 'Terminaste', tour.op.fin.titulo,
            tour.op.fin.texto,
            '<button type="button" class="ra-principal" data-tr="salir">' + tour.op.fin.boton + '</button>', true);
        tour.el.card.querySelector('.ra-principal').focus();
    }

    // ── Inicio y cierre ──────────────────────────────────────────────────────
    function limpiar(op) {
        op.limpiar();
        localStorage.removeItem(op.enCurso);
    }

    function bloquear(si) {
        Array.prototype.forEach.call(document.querySelectorAll('.main-content, .sidebar, #menu-toggle-btn'), function (el) { el.inert = si; });
    }

    function crear(clase) {
        var el = document.createElement('div');
        el.className = clase;
        document.body.appendChild(el);
        return el;
    }

    function empezar(op) {
        if (tour) return;
        quitarOferta();
        var aviso = op.impide();
        if (aviso) { window.mhr.toast(aviso, 'warning'); return; }
        // Si la página se recarga a la mitad, el borrador traería la práctica como si fuera real
        try { localStorage.setItem(op.enCurso, '1'); } catch (e) { return; }
        marcarVisto(op);
        if (op.alEmpezar) op.alEmpezar();
        tour = {
            op: op, i: -1, hechos: new Set(), ocupado: false,
            pasos: op.pasos.filter(function (p) { return !p.opcional || ver(p); }),
            el: { velo: crear('tr-velo'), luz: crear('tr-luz tr-centro'), cursor: crear('tr-cursor'), card: crear('tr-card') }
        };
        tour.el.cursor.innerHTML = '<svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true"><path d="M4 2.5l15.5 9.2-6.6 1.5 3.9 7.4-3 1.5-3.9-7.4-4.9 4.6z" fill="#fff" stroke="#0c1e3e" stroke-width="1.6" stroke-linejoin="round"/></svg>';
        tour.el.card.setAttribute('role', 'dialog');
        tour.el.card.setAttribute('aria-modal', 'true');
        tour.el.card.setAttribute('aria-labelledby', 'tr-titulo');
        tour.el.card.addEventListener('click', function (e) {
            var b = e.target.closest('[data-tr]');
            if (!b || !tour) return;
            if (b.dataset.tr === 'salir') return cerrar();
            if (tour.ocupado) return;
            if (b.dataset.tr === 'empezar') irA(0);
            if (b.dataset.tr === 'siguiente') irA(tour.i + 1);
            if (b.dataset.tr === 'atras') irA(tour.i - 1);
        });
        bloquear(true);
        document.addEventListener('keydown', tecla, true);
        pintar(3, 'Tutorial de 2 minutos', op.titulo,
            'Yo muevo el cursor y lleno los campos con un ejemplo. Tú mira y avanza con <b>Siguiente</b>. No se guarda nada.',
            '<button type="button" class="ra-principal" data-tr="empezar">Empezar</button>');
        tour.el.card.querySelector('.ra-principal').focus({ preventScroll: true });
        (function seguir() {
            if (!tour) return;
            acomodar();
            tour.cuadro = requestAnimationFrame(seguir);
        })();
    }

    function cerrar() {
        var t = tour;
        tour = null;
        cancelAnimationFrame(t.cuadro);
        document.removeEventListener('keydown', tecla, true);
        Object.keys(t.el).forEach(function (k) { t.el[k].remove(); });
        bloquear(false);
        limpiar(t.op);
        window.scrollTo({ top: 0, behavior: quieto() ? 'auto' : 'smooth' });
    }

    function tecla(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return cerrar(); }
        if (tour.ocupado || tour.i < 0) return;
        if (e.key === 'ArrowRight') irA(tour.i + 1);
        if (e.key === 'ArrowLeft' && tour.i > 0) irA(tour.i - 1);
    }

    // Último seguro: con la práctica en pantalla no sale ningún reporte
    window.addEventListener('submit', function (e) {
        if (tour) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);

    // ── Primera vez ──────────────────────────────────────────────────────────
    // Por usuario: varios oficiales comparten la misma tableta.
    function llaveVisto(op) { return op.visto + ':' + (window.currentUser && window.currentUser.id); }
    function marcarVisto(op) { try { localStorage.setItem(llaveVisto(op), '1'); } catch (e) { } }

    function quitarOferta() {
        var o = document.getElementById('tr-oferta');
        if (o) o.remove();
    }

    function ofrecer(op) {
        if (tour || localStorage.getItem(llaveVisto(op)) || !visible(op.form) || !op.vacio()) return;
        quitarOferta();
        var o = crear('tr-oferta');
        o.id = 'tr-oferta';
        o.setAttribute('role', 'region');
        o.setAttribute('aria-label', 'Tutorial');
        o.innerHTML = '<strong>' + op.oferta + '</strong><p>Te acompaño paso a paso con un ejemplo. Son 2 minutos.</p>' +
            '<div class="tr-pie"><button type="button" class="ra-secundario">Ahora no</button><button type="button" class="ra-principal">Ver tutorial</button></div>';
        o.querySelector('.ra-secundario').addEventListener('click', function () { marcarVisto(op); quitarOferta(); });
        o.querySelector('.ra-principal').addEventListener('click', function () { empezar(op); });
    }

    Array.prototype.forEach.call(document.querySelectorAll('.sidebar-tab'), function (t) { t.addEventListener('click', quitarOferta); });

    window.MHRTutorial = {
        $: $, visible: visible, dormir: dormir, angosta: angosta,
        apuntar: apuntar, tocar: tocar, poner: poner, escribir: escribir,
        activo: function () { return !!tour; },
        quitarOferta: function () { if (!tour) quitarOferta(); },
        crear: function (op) {
            op.boton.addEventListener('click', function () { empezar(op); });
            // Quien ya empezó a llenar no necesita la oferta encima
            op.form.addEventListener('input', function () { if (!tour) quitarOferta(); });
            op.form.addEventListener('change', function () { if (!tour) quitarOferta(); });
            return {
                ofrecer: function () { ofrecer(op); },
                // La página se recargó a media práctica
                recuperar: function () { if (localStorage.getItem(op.enCurso) && !tour) limpiar(op); }
            };
        }
    };
})();
