/* ============================================================================
 * Tutorial del primer reporte.
 *
 * Mismo formato que los de AIFA Operaciones: un cursor guía recorre el
 * formulario de verdad, ilumina cada parte, da los toques y escribe, mientras
 * una tarjeta explica. Se ofrece una vez a cada usuario y después queda en el
 * botón "Ver tutorial".
 *
 * Nunca genera un reporte: el envío queda bloqueado y lo capturado de ejemplo
 * se borra siempre, al terminar, al salir a la mitad o si la página se recarga.
 * Por eso sólo empieza con el formulario vacío.
 * ==========================================================================*/
(function () {
    'use strict';

    var form = document.getElementById('report-form');
    var boton = document.getElementById('tutorial-reporte-btn');
    if (!form || !boton) return;

    var EN_CURSO = 'mhr_tutorial_en_curso';
    var tour = null;    // { pasos, i, hechos, el: {velo, luz, cursor, card}, ocupado, cuadro }

    function quieto() { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
    function dormir(ms) { return new Promise(function (r) { setTimeout(r, quieto() ? Math.min(ms, 60) : ms); }); }
    function visible(el) { return !!el && el.getClientRects().length > 0; }
    function $(sel) { return Array.prototype.filter.call(document.querySelectorAll(sel), visible)[0] || null; }
    function opcion(campo) { return function () { return $('#report-form label:has(> input[name="' + campo + '"])'); }; }
    function grupo(campo) { return function () { var o = opcion(campo)(); return o && o.parentElement; }; }
    function bloque(clase) {
        return function () {
            var campo = document.querySelector('.cr-tarjeta .dynamic-' + clase);
            if (!campo) return null;
            var etiqueta = campo.closest('label');
            return visible(etiqueta) ? etiqueta : etiqueta.nextElementSibling; // botones en lugar de la lista
        };
    }

    // ── Pasos ────────────────────────────────────────────────────────────────
    // ver: qué se ilumina. accion: lo que hace el cursor la primera vez.
    // opcional: se omite si no está en pantalla al empezar.
    var PASOS = [
        {
            ver: '#reporte-anterior', opcional: true, titulo: 'Empieza con el reporte anterior',
            texto: 'Si ya hubo un reporte, toca <b>Partir de este reporte</b>. Revisas qué sigue igual y qué ya se resolvió, y los ítems llegan escritos. En esta práctica empezamos desde cero.'
        },
        {
            ver: grupo('tipo_inspeccion'), titulo: 'Tipo de inspección',
            texto: 'Elige <b>Primaria</b> o <b>Secundaria</b>. Al elegir aparece el turno.',
            accion: function () { return tocar(opcion('tipo_inspeccion')); }
        },
        {
            ver: grupo('turno'), titulo: 'Turno',
            texto: 'Marca si la inspección es <b>diurna</b> o <b>nocturna</b>.',
            accion: function () { return tocar(opcion('turno')); }
        },
        {
            ver: '#pista-section', titulo: 'Pista',
            texto: 'Al elegirla queda fija para que no se mueva por error. Si te equivocas, usa <b>Cambiar pista</b>.',
            accion: function () { return tocar(opcion('pista')); }
        },
        {
            ver: '#report-form .mhr-select:has(#report-authors-select)', titulo: 'Tu nombre ya está puesto',
            texto: 'Tu nombre y tu puesto se toman de tu sesión. No tienes que escribirlos.'
        },
        {
            ver: '#report-afac-name', titulo: 'Quién te acompaña',
            texto: 'Escribe aquí al representante de AFAC y, abajo, elige al representante de área. La próxima vez esta tableta te sugiere los nombres. Si no hubo, déjalo vacío o elige N/A.'
        },
        {
            ver: '.item-combo-row, .cr-tarjeta > .item-card-toggle', titulo: 'Agrega lo que revisaste',
            texto: 'Cada cosa que revisas es un <b>ítem</b>. Toca uno de los más reportados o búscalo en la lista.',
            accion: elegirItem
        },
        {
            ver: '.cr-tarjeta .cr-atajos', titulo: '¿Dónde está?',
            texto: 'Parado junto al hallazgo, toca <b>Usar mi ubicación</b>. Si ya no estás ahí, toca el campo de arriba y márcalo en el mapa. Aquí puse un punto de ejemplo.',
            accion: async function () {
                await apuntar($('.cr-tarjeta .cr-atajo'));
                poner('.cr-tarjeta .dynamic-lugar', '19.746100, -99.012300');
            }
        },
        {
            ver: bloque('hallazgo'), titulo: '¿Qué encontraste?',
            texto: 'Toca el hallazgo. Si no está, elige <b>Otro</b> y escríbelo. Otro toque lo quita.',
            accion: function () { return tocar(function () { return bloque('hallazgo')().querySelector('.cr-boton'); }); }
        },
        {
            ver: bloque('condicion'), titulo: 'Condición',
            texto: '<b>Satisfactorio</b> si está bien, <b>No Satisfactorio</b> si hay que atenderlo y <b>N/A</b> si no aplica.',
            accion: function () { return tocar(function () { return $('.cr-tarjeta .cr-boton[data-valor="No Satisfactorio"]'); }); }
        },
        {
            ver: '.cr-tarjeta .dynamic-photo-upload-area', titulo: 'Toma la foto',
            texto: '<b>Foto</b> abre la cámara y <b>Archivo</b> usa una que ya tengas. Puedes poner varias; salen en el PDF.'
        },
        {
            ver: bloque('observaciones'), titulo: 'Observaciones',
            texto: 'Describe lo necesario para que otra persona lo encuentre y lo entienda. Si el equipo ya escribió algo parecido, sale como sugerencia debajo.',
            accion: function () { return escribir('.cr-tarjeta .dynamic-observaciones', 'Ejemplo: 2 m de largo, junto al borde'); }
        },
        {
            ver: bloque('prioridad'), titulo: 'Prioridad',
            texto: 'Qué tan urgente es atenderlo: <b>baja</b>, <b>media</b> o <b>alta</b>.',
            accion: function () { return tocar(function () { return $('.cr-tarjeta .cr-boton[data-valor="2"]'); }); }
        },
        {
            ver: '.cr-tarjeta .cr-copiar', titulo: '¿Hay más?',
            texto: '<b>Otro igual en otro lugar</b> copia este ítem para que sólo cambies el lugar y las fotos. Para algo distinto, usa <b>Agregar Item</b>.'
        },
        {
            // En celular los recuadros no caben junto a la tarjeta
            ver: function () { return !angosta() && firmasAbiertas() || $('#firma-toggle-btn'); }, titulo: 'Firmas',
            texto: 'Toca <b>Mostrar Firmas</b> y cada quien firma con el dedo en su recuadro. <b>Limpiar firma</b> la borra para repetirla.',
            accion: async function () { if (!firmasAbiertas()) await tocar(function () { return $('#firma-toggle-btn'); }); await dormir(400); }
        },
        {
            ver: '#report-form > input[type="submit"]', titulo: 'Genera el reporte',
            texto: 'Se crea el PDF, se guarda y se envía por correo. Sin internet queda en la tableta y se sube al volver la conexión. Si se cierra la página, lo capturado se recupera. En esta práctica no se genera nada.'
        }
    ];

    function firmasAbiertas() { return $('#revision-section .firma-section.visible'); }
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

    async function elegirItem() {
        var frecuente = $('.cr-frecuentes .cr-boton');
        if (frecuente) await tocar(function () { return frecuente; });
        else {
            var lista = document.querySelector('.item-combo-row select');
            await apuntar($('.item-combo-row'));
            var primero = tour && lista && Array.prototype.filter.call(lista.options, function (o) { return o.value; })[0];
            if (!primero) return;
            lista.value = primero.value;
            lista.dispatchEvent(new Event('change', { bubbles: true }));
        }
        await dormir(300);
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
        pintar(100, 'Terminaste', 'Ya sabes llenar un reporte',
            'Borro la práctica y dejo el formulario limpio. Si quieres repasarlo, toca <b>Ver tutorial</b> al inicio.',
            '<button type="button" class="ra-principal" data-tr="salir">Empezar mi reporte</button>', true);
        tour.el.card.querySelector('.ra-principal').focus();
    }

    // ── Inicio y cierre ──────────────────────────────────────────────────────
    function vacio() {
        return !document.querySelector('#item-selected-container .dynamic-item-card') &&
            !form.querySelector('input[name="tipo_inspeccion"]:checked, input[name="turno"]:checked, input[name="pista"]:checked') &&
            ['report-afac-name', 'report-area-rep', 'report-area-rep-name', 'report-notas-generales'].every(function (id) {
                return !document.getElementById(id).value.trim();
            });
    }

    function limpiarPractica() {
        document.getElementById('clear-all-btn').click();
        if (firmasAbiertas()) window.toggleFirmas();
        localStorage.removeItem(EN_CURSO);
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

    function empezar() {
        if (tour) return;
        quitarOferta();
        if (!vacio()) {
            window.mhr.toast('Ya tienes datos en el formulario. Genera ese reporte o límpialo para ver el tutorial.', 'warning');
            return;
        }
        if (!document.querySelector('.item-combo-row')) {
            window.mhr.toast('Espera a que cargue la lista de ítems y vuelve a intentarlo.', 'warning');
            return;
        }
        // Si la página se recarga a la mitad, el borrador traería la práctica como si fuera real
        try { localStorage.setItem(EN_CURSO, '1'); } catch (e) { return; }
        marcarVisto();
        tour = {
            i: -1, hechos: new Set(), ocupado: false,
            pasos: PASOS.filter(function (p) { return !p.opcional || ver(p); }),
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
        pintar(3, 'Tutorial de 2 minutos', 'Cómo llenar un reporte',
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
        limpiarPractica();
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
    function llaveVisto() { return 'mhr_tutorial_reporte_v1:' + (window.currentUser && window.currentUser.id); }
    function marcarVisto() { try { localStorage.setItem(llaveVisto(), '1'); } catch (e) { } }

    function quitarOferta() {
        var o = document.getElementById('tr-oferta');
        if (o) o.remove();
    }

    function ofrecer() {
        if (tour || localStorage.getItem(llaveVisto()) || !visible(form) || !vacio()) return;
        quitarOferta();
        var o = crear('tr-oferta');
        o.id = 'tr-oferta';
        o.setAttribute('role', 'region');
        o.setAttribute('aria-label', 'Tutorial');
        o.innerHTML = '<strong>¿Es tu primer reporte aquí?</strong><p>Te acompaño paso a paso con un ejemplo. Son 2 minutos.</p>' +
            '<div class="tr-pie"><button type="button" class="ra-secundario">Ahora no</button><button type="button" class="ra-principal">Ver tutorial</button></div>';
        o.querySelector('.ra-secundario').addEventListener('click', function () { marcarVisto(); quitarOferta(); });
        o.querySelector('.ra-principal').addEventListener('click', empezar);
    }

    boton.addEventListener('click', empezar);
    // Quien ya empezó a llenar no necesita la oferta encima
    form.addEventListener('change', function () { if (!tour) quitarOferta(); });
    Array.prototype.forEach.call(document.querySelectorAll('.sidebar-tab'), function (t) { t.addEventListener('click', quitarOferta); });
    window.addEventListener('mhr:borrador-listo', function () {
        if (localStorage.getItem(EN_CURSO) && !tour) limpiarPractica();
        ofrecer();
    });
})();
