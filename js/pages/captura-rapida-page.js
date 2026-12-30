/* ============================================================================
 * Captura rápida del formato de revisión, pensada para tableta.
 *
 *  - Hallazgo, condición y prioridad se eligen con un toque, sin desplegar listas.
 *  - El lugar se toma del GPS sin abrir el mapa, o se repite el del ítem anterior.
 *  - "Otro igual" copia un ítem para registrarlo en otro punto.
 *  - Se ofrecen los ítems, observaciones y nombres usados últimamente.
 *
 * Los <select> originales siguen siendo la fuente del dato (ocultos): guardado,
 * PDF, borrador y envío sin conexión no cambian.
 * ==========================================================================*/
(function () {
    'use strict';

    var MAX_BOTONES = 12;       // con más opciones conviene la lista con buscador
    var PRECISION_BUENA_M = 30;
    var form = document.getElementById('report-form');
    var contenedor = document.getElementById('item-selected-container');
    if (!form || !contenedor) return;

    function crear(tag, clase, texto) {
        var el = document.createElement(tag);
        if (clase) el.className = clase;
        if (texto) el.textContent = texto;
        if (tag === 'button') el.type = 'button';
        return el;
    }
    function avisarCambio(el) { el.dispatchEvent(new Event('change', { bubbles: true })); }
    function recientes() { return window.MHRReporteAnterior ? window.MHRReporteAnterior.reportes() : []; }
    function itemsRecientes() {
        return recientes().reduce(function (a, r) { return a.concat(r.report_inspection_items || []); }, []);
    }

    // Valores repetidos, del más al menos usado
    function masUsados(valores, max) {
        var cuenta = new Map();
        valores.forEach(function (v) { if (v) cuenta.set(v, (cuenta.get(v) || 0) + 1); });
        return Array.from(cuenta.keys()).sort(function (a, b) { return cuenta.get(b) - cuenta.get(a); }).slice(0, max);
    }

    // ── Listas como botones ──────────────────────────────────────────────────
    function botonesDe(select, titulo) {
        if (select.options.length - 1 > MAX_BOTONES) return;
        select.setAttribute('data-native-select', '');
        var etiqueta = select.closest('label');
        etiqueta.hidden = true;
        var grupo = crear('div', 'cr-campo');
        grupo.setAttribute('role', 'group');
        grupo.setAttribute('aria-label', titulo);
        grupo.appendChild(crear('span', 'cr-titulo', titulo));
        var fila = crear('div', 'cr-botones');
        grupo.appendChild(fila);
        etiqueta.insertAdjacentElement('afterend', grupo);

        function pintar() {
            var opciones = Array.prototype.filter.call(select.options, function (o) { return o.value; });
            if (fila.children.length !== opciones.length) {
                fila.textContent = '';
                opciones.forEach(function (o) {
                    var b = crear('button', 'cr-boton', o.textContent.trim());
                    b.dataset.valor = o.value;
                    fila.appendChild(b);
                });
            }
            Array.prototype.forEach.call(fila.children, function (b) {
                b.setAttribute('aria-pressed', String(b.dataset.valor === select.value));
            });
        }
        fila.addEventListener('click', function (e) {
            var b = e.target.closest('.cr-boton');
            if (!b) return;
            select.value = select.value === b.dataset.valor ? '' : b.dataset.valor; // otro toque lo quita
            avisarCambio(select);
        });
        select.addEventListener('change', pintar);
        pintar();
    }

    // ── Lugar ────────────────────────────────────────────────────────────────
    function ponerLugar(input, lat, lng, mapa) {
        input.value = lat + ', ' + lng;
        input.dataset.lat = lat;
        input.dataset.lng = lng;
        input.dataset.mapsUrl = 'https://www.google.com/maps?q=' + lat + ',' + lng;
        // La imagen del mapa es del punto anterior: no debe quedarse con el nuevo
        if (mapa) input.dataset.mapImage = mapa;
        else delete input.dataset.mapImage;
        avisarCambio(input);
    }

    function anteriorConLugar(card) {
        var antes = Array.prototype.filter.call(contenedor.querySelectorAll('.dynamic-item-card'), function (c) {
            return c !== card && c.querySelector('.dynamic-lugar').value;
        });
        return antes.length ? antes[antes.length - 1].querySelector('.dynamic-lugar') : null;
    }

    function atajosLugar(card) {
        var input = card.querySelector('.dynamic-lugar');
        var fila = crear('div', 'cr-atajos');
        var gps = crear('button', 'cr-atajo', 'Usar mi ubicación');
        var mismo = crear('button', 'cr-atajo', 'Mismo lugar que el otro ítem');
        var nota = crear('span', 'cr-nota');
        nota.setAttribute('role', 'status');
        mismo.hidden = !anteriorConLugar(card);
        fila.append(gps, mismo, nota);
        input.closest('label').insertAdjacentElement('afterend', fila);

        gps.addEventListener('click', function () {
            if (!navigator.geolocation) { nota.textContent = 'Este equipo no da ubicación. Elígela en el mapa.'; return; }
            gps.disabled = true;
            nota.textContent = 'Buscando ubicación…';
            navigator.geolocation.getCurrentPosition(function (p) {
                gps.disabled = false;
                ponerLugar(input, p.coords.latitude.toFixed(6), p.coords.longitude.toFixed(6));
                var metros = Math.round(p.coords.accuracy);
                nota.textContent = metros <= PRECISION_BUENA_M ? 'Listo, precisión de ' + metros + ' m'
                    : 'Poca precisión (' + metros + ' m). Repite o ajústala en el mapa.';
            }, function (err) {
                gps.disabled = false;
                nota.textContent = err.code === 1 ? 'Permite el acceso a la ubicación o elígela en el mapa.'
                    : 'No se obtuvo la ubicación. Repite o elígela en el mapa.';
            }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
        });
        mismo.addEventListener('click', function () {
            var otro = anteriorConLugar(card);
            if (!otro) return;
            var c = otro.value.split(',');
            ponerLugar(input, c[0].trim(), (c[1] || '').trim(), otro.dataset.mapImage);
            nota.textContent = 'Lugar copiado';
        });
        // Elegido en el mapa: la nota del GPS ya no corresponde
        input.addEventListener('click', function () { nota.textContent = ''; });
    }

    // ── Observaciones usadas en reportes recientes ───────────────────────────
    function sugerirObservaciones(card) {
        var texto = card.querySelector('.dynamic-observaciones');
        var hallazgo = card.querySelector('.dynamic-hallazgo');
        var fila = crear('div', 'cr-sugerencias');
        texto.closest('label').insertAdjacentElement('afterend', fila);
        function pintar() {
            fila.textContent = '';
            if (!hallazgo.value || texto.value.trim()) return;
            masUsados(itemsRecientes().filter(function (it) {
                return it.item_catalogo_id === card.dataset.itemCatalogId && it.hallazgo === hallazgo.value;
            }).map(function (it) { return String(it.observaciones || '').trim(); })
                .filter(function (t) { return t.length <= 140; }), 3)
                .forEach(function (t) { fila.appendChild(crear('button', 'cr-sugerencia', t)); });
        }
        fila.addEventListener('click', function (e) {
            var b = e.target.closest('.cr-sugerencia');
            if (!b) return;
            texto.value = b.textContent;
            avisarCambio(texto);
            pintar();
        });
        hallazgo.addEventListener('change', pintar);
        texto.addEventListener('input', pintar);
        texto.addEventListener('change', pintar);
    }

    // ── Otro igual y resumen ─────────────────────────────────────────────────
    function copiar(card) {
        var campos = {};
        ['hallazgo', 'hallazgo-otro', 'condicion', 'observaciones', 'prioridad'].forEach(function (c) {
            campos[c] = card.querySelector('.dynamic-' + c).value;
        });
        plegar(card);
        window.mhr.itemsBorrador.restaurar([{ itemId: card.dataset.itemCatalogId, campos: campos, fotos: [] }]);
        window.mhr.itemsBorrador.asegurarSelector();
        var todas = contenedor.querySelectorAll('.dynamic-item-card');
        todas[todas.length - 1].scrollIntoView({ behavior: 'smooth', block: 'start' });
        window.mhr.toast('Ítem copiado. Falta su lugar y sus fotos.', 'success');
    }

    function plegar(card) {
        if (card.querySelector('.item-card-body').style.display !== 'none') card.querySelector('.item-card-toggle').click();
    }

    function resumir(card) {
        var linea = crear('div', 'cr-resumen');
        card.querySelector('.item-card-toggle').insertAdjacentElement('afterend', linea);
        function valor(c) { return card.querySelector('.dynamic-' + c).value; }
        function pintar() {
            // Las tarjetas de un reporte anterior ya muestran hallazgo y condición
            var h = valor('hallazgo') === 'Otro' ? valor('hallazgo-otro') || 'Otro' : valor('hallazgo');
            var datos = card.dataset.previo ? '' : [h, valor('condicion')].filter(Boolean).join(' · ');
            var faltan = [['lugar', 'lugar'], ['hallazgo', 'hallazgo'], ['condicion', 'condición']]
                .filter(function (c) { return !valor(c[0]); }).map(function (c) { return c[1]; });
            linea.textContent = '';
            if (datos) linea.appendChild(crear('strong', '', datos));
            if (faltan.length) linea.appendChild(crear('span', 'cr-falta', 'Sin ' + faltan.join(', ')));
            linea.hidden = card.querySelector('.item-card-body').style.display !== 'none' || !linea.children.length;
        }
        card.addEventListener('change', pintar);
        card.addEventListener('input', pintar);
        card.querySelector('.item-card-toggle').addEventListener('click', pintar);
        linea.hidden = true;
    }

    function mejorar(card) {
        card.classList.add('cr-tarjeta');
        botonesDe(card.querySelector('.dynamic-hallazgo'), 'Hallazgo');
        botonesDe(card.querySelector('.dynamic-condicion'), 'Condición');
        botonesDe(card.querySelector('.dynamic-prioridad'), 'Prioridad');
        atajosLugar(card);
        sugerirObservaciones(card);
        resumir(card);
        var otro = crear('button', 'btn btn-ghost cr-copiar', 'Otro igual en otro lugar');
        otro.addEventListener('click', function () { copiar(card); });
        card.querySelector('.dynamic-remove').insertAdjacentElement('beforebegin', otro);
        // Al pasar al siguiente ítem, el terminado se recoge
        var siguiente = card.querySelector('.dynamic-add-next');
        if (siguiente) siguiente.addEventListener('click', function () { plegar(card); });
    }

    // ── Ítems más usados, junto al selector ──────────────────────────────────
    function ponerFrecuentes() {
        var combo = contenedor.querySelector('.item-combo-row');
        if (!combo || !window.mhr.itemsBorrador) return;
        var previo = combo.querySelector('.cr-frecuentes');
        if (previo) previo.remove();
        var ids = masUsados(itemsRecientes().map(function (it) { return it.item_catalogo_id; }), 20)
            .filter(function (id) { return window.mhr.itemsBorrador.catalogo(id); }).slice(0, 6);
        if (!ids.length) return;
        var caja = crear('div', 'cr-frecuentes');
        caja.appendChild(crear('span', 'cr-titulo', 'Los más reportados'));
        var fila = crear('div', 'cr-botones');
        ids.forEach(function (id) {
            var b = crear('button', 'cr-boton', window.mhr.itemsBorrador.catalogo(id).nombre);
            b.addEventListener('click', function () { window.mhr.itemsBorrador.activar(id, combo); });
            fila.appendChild(b);
        });
        caja.appendChild(fila);
        combo.insertBefore(caja, combo.firstChild);
    }

    // ── Nombres usados antes en este equipo ──────────────────────────────────
    function recordarNombre(input, contexto) {
        var fila = crear('div', 'cr-sugerencias');
        input.insertAdjacentElement('afterend', fila);
        function llave() {
            var c = contexto();
            return window.currentUser && window.currentUser.id && c ? 'mhr_nombres_v1:' + window.currentUser.id + ':' + c : null;
        }
        function leer() {
            try { return JSON.parse(localStorage.getItem(llave()) || '[]'); } catch (e) { return []; }
        }
        function pintar() {
            fila.textContent = '';
            if (!llave() || input.value.trim() || input.style.display === 'none') return;
            leer().forEach(function (n) { fila.appendChild(crear('button', 'cr-sugerencia', n)); });
        }
        fila.addEventListener('click', function (e) {
            var b = e.target.closest('.cr-sugerencia');
            if (!b) return;
            input.value = b.textContent;
            avisarCambio(input);
        });
        input.addEventListener('input', pintar);
        form.addEventListener('change', function () { setTimeout(pintar, 0); });
        window.addEventListener('mhr:items-listos', pintar);
        // En captura: el envío sin conexión limpia el formulario enseguida
        form.addEventListener('submit', function () {
            var n = input.value.trim();
            if (!n || !llave()) return;
            var lista = [n].concat(leer().filter(function (x) { return x.toLowerCase() !== n.toLowerCase(); })).slice(0, 4);
            try { localStorage.setItem(llave(), JSON.stringify(lista)); } catch (e) { }
        }, true);
    }

    var area = document.getElementById('report-area-rep');
    recordarNombre(document.getElementById('report-afac-name'), function () { return 'afac'; });
    recordarNombre(document.getElementById('report-area-rep-name'), function () {
        return area.value && area.value !== 'N/A' ? 'area:' + area.value : '';
    });

    window.MHRCapturaRapida = { mejorar: mejorar };

    new MutationObserver(function (cambios) {
        var nuevoCombo = cambios.some(function (c) {
            return Array.prototype.some.call(c.addedNodes, function (n) { return n.classList && n.classList.contains('item-combo-row'); });
        });
        if (nuevoCombo) ponerFrecuentes();
    }).observe(contenedor, { childList: true });
    window.addEventListener('mhr:reportes-listos', ponerFrecuentes);
})();
