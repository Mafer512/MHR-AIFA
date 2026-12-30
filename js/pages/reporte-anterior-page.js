/* ============================================================================
 * Partir del último reporte.
 *
 * Al empezar un reporte se ofrece el más reciente del equipo (de la pista
 * elegida, si ya hay una). Se revisa ítem por ítem —sigue igual, ya se resolvió
 * o no incluir— y lo revisado pasa al formulario ya escrito y editable.
 *
 * No se copian fotos, firmas, turno ni notas: son del día en que se hicieron.
 * Las fotos anteriores sólo se muestran como referencia.
 *
 * Los últimos reportes quedan en el dispositivo para poder usarlos sin conexión.
 * ==========================================================================*/
(function () {
    'use strict';

    var ATENDIDO = 'Atendido satisfactoriamente';
    var ACTIVO = 'Sigue activo';
    var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    var PRIORIDADES = { '1': 'Prioridad baja', '2': 'Prioridad media', '3': 'Prioridad alta' };
    var RECARGA_MS = 2 * 60 * 1000;

    var caja = document.getElementById('reporte-anterior');
    var contenedor = document.getElementById('item-selected-container');
    var form = document.getElementById('report-form');
    if (!caja || !contenedor || !form) return;

    var reportes = [];
    var cargadoEn = 0;
    var dialogo = null;
    var visor = null;
    var elegido = null;     // reporte abierto en el diálogo
    var respuestas = {};    // id del ítem → 'activo' | 'resuelto' | 'fuera'

    function esc(t) {
        return String(t == null ? '' : t).replace(/[&<>'"]/g, function (m) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[m];
        });
    }
    function plural(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }

    // ── Fechas ───────────────────────────────────────────────────────────────
    // created_at es cuando se subió; un reporte hecho sin conexión puede haber
    // subido horas después, así que manda la hora escrita en el reporte.
    function momento(r) {
        var p = String(r.fecha_utc || '').match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})/);
        return p ? new Date(Date.UTC(+p[3], p[2] - 1, +p[1], +p[4], +p[5])) : new Date(r.created_at);
    }
    function diasDesde(fecha) {
        var a = new Date(fecha), b = new Date();
        return Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) -
            new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
    }
    function dia(fecha) {
        var d = new Date(fecha), n = diasDesde(d);
        if (n === 0) return 'hoy';
        if (n === 1) return 'ayer';
        return d.getDate() + ' ' + MESES[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
    }
    function cuando(r) {
        var d = momento(r);
        return dia(d) + ', ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }
    function antiguedad(desde) {
        var n = diasDesde(desde);
        return n > 0 ? 'Pendiente desde ' + dia(desde) + (n > 1 ? ' (' + n + ' días)' : '') : '';
    }

    // ── Datos ────────────────────────────────────────────────────────────────
    function llave() {
        return window.currentUser && window.currentUser.id ? 'mhr_ultimos_reportes_v1:' + window.currentUser.id : null;
    }

    function cargar(forzar) {
        var k = llave();
        if (!k) return Promise.resolve();
        if (!reportes.length) {
            try { reportes = JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { reportes = []; }
            pintar();
            window.dispatchEvent(new Event('mhr:reportes-listos'));
        }
        if (!window.supabaseClient || !navigator.onLine) return Promise.resolve();
        if (!forzar && Date.now() - cargadoEn < RECARGA_MS) return Promise.resolve();
        cargadoEn = Date.now();
        return window.MHRReportService.getUltimosReportes(window.supabaseClient).then(function (lista) {
            if (llave() !== k) return;
            reportes = lista;
            try { localStorage.setItem(k, JSON.stringify(lista)); } catch (e) { }
            pintar();
            window.dispatchEvent(new Event('mhr:reportes-listos'));
        }).catch(function (e) {
            cargadoEn = 0;
            console.warn('[Reporte anterior] No se pudo consultar:', e);
        });
    }

    function items(r) {
        return (r.report_inspection_items || []).filter(function (it) { return it.item_nombre !== '__firmas__'; })
            .sort(function (a, b) { return a.orden - b.orden; });
    }
    function atendido(it) { return (it.datos_extra || {}).followup_status === ATENDIDO; }
    function pendientes(r) { return items(r).filter(function (it) { return !atendido(it); }); }
    function enCatalogo(it) { return !!window.mhr.itemsBorrador.catalogo(it.item_catalogo_id); }
    // Un punto revisado y en buen estado no es algo que se "resuelva".
    function esHallazgo(it) { return it.condicion !== 'Satisfactorio'; }
    function desde(it, r) { return (it.datos_extra || {}).pendiente_desde || momento(r).toISOString(); }

    function sugerido() {
        var pista = form.querySelector('input[name="pista"]:checked');
        return reportes.filter(function (r) { return !pista || r.pista === pista.value; })[0] || null;
    }

    // ── Aviso en el formulario ───────────────────────────────────────────────
    function tarjetas() {
        return Array.prototype.slice.call(contenedor.querySelectorAll('.dynamic-item-card[data-previo]'));
    }

    function pintar() {
        var puestas = tarjetas();
        var r = sugerido();
        caja.hidden = !puestas.length && !reportes.length;
        caja.classList.toggle('ra-listo', !!puestas.length);
        if (caja.hidden) return;

        if (puestas.length) {
            var datos = puestas.map(function (c) { return JSON.parse(c.dataset.previo); });
            var resueltos = datos.filter(function (d) { return d.estado === ATENDIDO; }).length;
            caja.innerHTML =
                '<div class="ra-texto"><strong>' + plural(puestas.length, 'ítem tomado', 'ítems tomados') +
                ' del reporte de ' + esc(dia(datos[0].fecha)) + '</strong>' +
                '<span>' + (resueltos ? plural(resueltos, 'resuelto', 'resueltos') + '. ' : '') +
                'Revísalos abajo y agrega lo nuevo que encuentres.</span></div>' +
                '<div class="ra-botones"><button type="button" class="ra-secundario" data-ra="quitar">Quitar estos ítems</button></div>';
            return;
        }

        if (!r) {
            caja.innerHTML = '<div class="ra-texto"><strong>No hay reportes recientes de esta pista</strong></div>' +
                '<div class="ra-botones"><button type="button" class="ra-secundario" data-ra="lista">Elegir otro</button></div>';
            return;
        }
        var n = pendientes(r).length;
        caja.innerHTML =
            '<div class="ra-texto"><strong>Último reporte: ' + esc(cuando(r)) + '</strong>' +
            '<span>' + esc(resumen(r)) + '</span>' +
            '<span>' + (n ? plural(n, 'ítem por revisar', 'ítems por revisar') : 'Sin pendientes: todo quedó atendido') + '</span></div>' +
            '<div class="ra-botones">' +
            (n ? '<button type="button" class="ra-principal" data-ra="usar">Partir de este reporte</button>' : '') +
            '<button type="button" class="ra-secundario" data-ra="lista">Elegir otro</button></div>';
    }

    function resumen(r) {
        return [r.pista && r.pista !== '-' ? 'Pista ' + r.pista : '', r.tipo_inspeccion, r.turno, r.responsable]
            .filter(function (t) { return t && t !== '-'; }).join(' · ');
    }

    caja.addEventListener('click', function (e) {
        var b = e.target.closest('[data-ra]');
        if (!b) return;
        if (b.dataset.ra === 'usar') abrir(sugerido());
        if (b.dataset.ra === 'lista') abrir(null);
        if (b.dataset.ra === 'quitar') quitar();
    });

    function quitar() {
        var puestas = tarjetas();
        if (!window.confirm('¿Quitar ' + plural(puestas.length, 'ítem', 'ítems') + ' del reporte anterior?\n\nSe pierden también los cambios y las fotos que les agregaste.')) return;
        puestas.forEach(function (c) {
            delete window.itemPhotos[c.dataset.fotosKey];
            c.remove();
        });
        window.mhr.itemsBorrador.asegurarSelector();
    }

    // ── Diálogo de revisión ──────────────────────────────────────────────────
    function crearDialogo() {
        dialogo = document.createElement('dialog');
        dialogo.className = 'ra-dialogo';
        dialogo.setAttribute('aria-labelledby', 'ra-titulo');
        document.body.appendChild(dialogo);
        dialogo.addEventListener('click', function (e) {
            var foto = e.target.closest('.ra-foto');
            if (foto) return ampliar(foto.querySelector('img').src);
            var op = e.target.closest('[data-estado]');
            if (op) return responder(op.closest('.ra-item').dataset.id, op.dataset.estado);
            var fila = e.target.closest('[data-reporte]');
            if (fila) return mostrar(reportes.filter(function (r) { return r.id === fila.dataset.reporte; })[0]);
            var b = e.target.closest('[data-ra]');
            if (!b) return;
            if (b.dataset.ra === 'cerrar') dialogo.close();
            if (b.dataset.ra === 'lista') mostrar(null);
            if (b.dataset.ra === 'resto') {
                visibles().forEach(function (it) { if (!respuestas[it.id]) respuestas[it.id] = 'activo'; });
                refrescar();
            }
            if (b.dataset.ra === 'pasar') pasar();
        });
    }

    function abrir(r) {
        if (!dialogo) crearDialogo();
        mostrar(r);
        dialogo.showModal();
    }

    function visibles() { return pendientes(elegido).filter(enCatalogo); }

    function mostrar(r) {
        if (!r) dialogo.innerHTML = htmlLista();
        else {
            if (!elegido || elegido.id !== r.id) respuestas = {};
            elegido = r;
            dialogo.innerHTML = htmlRevision(r);
            refrescar();
            ponerFotos(r);
        }
        var cuerpo = dialogo.querySelector('.ra-cuerpo');
        cuerpo.scrollTop = 0;
    }

    function cabecera(titulo, detalle) {
        return '<header class="ra-cabecera"><div><h2 id="ra-titulo">' + esc(titulo) + '</h2>' +
            (detalle ? '<p>' + esc(detalle) + '</p>' : '') + '</div>' +
            '<button type="button" class="ra-cerrar" data-ra="cerrar" aria-label="Cerrar">×</button></header>';
    }

    function htmlLista() {
        return cabecera('Elige un reporte', 'Los más recientes de todo el equipo') +
            '<div class="ra-cuerpo"><ul class="ra-lista">' + reportes.map(function (r) {
                var n = pendientes(r).length;
                return '<li><button type="button" data-reporte="' + esc(r.id) + '"' + (n ? '' : ' disabled') + '>' +
                    '<strong>' + esc(cuando(r)) + '</strong><span>' + esc(resumen(r)) + '</span>' +
                    '<em>' + (n ? plural(n, 'ítem', 'ítems') : 'Sin pendientes') + '</em></button></li>';
            }).join('') + '</ul></div>';
    }

    function htmlRevision(r) {
        var todos = pendientes(r);
        var atendidos = items(r).length - todos.length;
        var fuera = todos.filter(function (it) { return !enCatalogo(it); });
        var html = cabecera('¿Cómo está cada ítem hoy?', 'Reporte de ' + cuando(r) + ' · ' + resumen(r)) + '<div class="ra-cuerpo">';

        if ((r.estatus && r.estatus !== 'No Atendido') || r.observacion) {
            html += '<p class="ra-nota"><strong>En el Historial: ' + esc(r.estatus || 'No Atendido') + '</strong>' +
                (r.observacion ? '<br>' + esc(r.observacion) : '') + '</p>';
        }
        html += '<ol class="ra-items">' + visibles().map(function (it) { return htmlItem(it, r); }).join('') + '</ol>';
        if (fuera.length) {
            html += '<p class="ra-nota">Ya no están en el catálogo y hay que capturarlos a mano: ' +
                fuera.map(function (it) { return nombre(it); }).join('; ') + '.</p>';
        }
        if (atendidos) html += '<p class="ra-pie-nota">' + plural(atendidos, 'ítem ya estaba atendido y no se muestra', 'ítems ya estaban atendidos y no se muestran') + '.</p>';
        return html + '</div><footer class="ra-pie"><div class="ra-avance" role="status"></div>' +
            '<button type="button" class="ra-secundario" data-ra="resto"></button>' +
            '<button type="button" class="ra-principal" data-ra="pasar"></button></footer>';
    }

    // item_nombre ya se guarda escapado (dataset.itemNombre en el compositor).
    function nombre(it) {
        var item = window.mhr.itemsBorrador.catalogo(it.item_catalogo_id);
        if (item) return esc(item.nombre);
        var t = document.createElement('textarea');
        t.innerHTML = it.item_nombre;
        return esc(t.value);
    }

    function htmlItem(it, r) {
        var item = window.mhr.itemsBorrador.catalogo(it.item_catalogo_id);
        var hallazgo = esHallazgo(it);
        var coords = String(it.lugar || '').match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
        var fotos = (it.report_inspection_item_photos || []).length;
        var detalles = [it.condicion, PRIORIDADES[it.prioridad], it.codigo_seguimiento ? 'Código ' + it.codigo_seguimiento : '']
            .filter(Boolean).map(esc);
        if (coords) detalles.push('<a href="https://www.google.com/maps?q=' + coords[1] + ',' + coords[2] + '" target="_blank" rel="noopener">Ver lugar en el mapa</a>');
        else if (it.lugar) detalles.push(esc(it.lugar));
        var espera = hallazgo ? antiguedad(desde(it, r)) : '';

        return '<li class="ra-item" data-id="' + esc(it.id) + '">' +
            '<span class="ra-categoria">' + esc(item.categoria) + '</span>' +
            '<strong>' + esc(item.nombre) + (it.hallazgo ? ': ' + esc(it.hallazgo) : '') + '</strong>' +
            (detalles.length ? '<span class="ra-detalles">' + detalles.join(' · ') + '</span>' : '') +
            (espera ? '<span class="ra-espera">' + esc(espera) + '</span>' : '') +
            (it.observaciones ? '<p>' + esc(it.observaciones) + '</p>' : '') +
            (fotos ? '<div class="ra-fotos" data-fotos="' + esc(it.id) + '"></div>' : '') +
            '<div class="ra-opciones" role="group" aria-label="Estado de hoy">' +
            opcion('activo', 'Sigue igual') + (hallazgo ? opcion('resuelto', 'Ya se resolvió') : '') + opcion('fuera', 'No incluir') +
            '</div></li>';
    }
    function opcion(estado, texto) {
        return '<button type="button" data-estado="' + estado + '" aria-pressed="false">' + texto + '</button>';
    }

    function responder(id, estado) {
        respuestas[id] = respuestas[id] === estado ? undefined : estado;
        refrescar();
    }

    function refrescar() {
        Array.prototype.forEach.call(dialogo.querySelectorAll('.ra-item'), function (li) {
            var r = respuestas[li.dataset.id] || '';
            li.dataset.respuesta = r;
            if (r) li.classList.remove('ra-falta');
            Array.prototype.forEach.call(li.querySelectorAll('[data-estado]'), function (b) {
                b.setAttribute('aria-pressed', String(b.dataset.estado === r));
            });
        });
        var lista = visibles();
        var faltan = lista.filter(function (it) { return !respuestas[it.id]; }).length;
        var pasan = lista.filter(function (it) { return respuestas[it.id] && respuestas[it.id] !== 'fuera'; }).length;
        var resto = dialogo.querySelector('[data-ra="resto"]');
        resto.hidden = !faltan;
        resto.textContent = faltan === lista.length ? 'Todos siguen igual' : 'Los demás siguen igual';
        dialogo.querySelector('.ra-avance').textContent = !lista.length ? '' :
            faltan ? plural(lista.length - faltan, 'revisado', 'revisados') + ' de ' + lista.length : 'Todo revisado';
        var boton = dialogo.querySelector('[data-ra="pasar"]');
        boton.textContent = faltan || !pasan ? 'Pasar al reporte' : 'Pasar ' + plural(pasan, 'ítem', 'ítems') + ' al reporte';
        boton.disabled = !faltan && !pasan;
    }

    // ── Fotos anteriores (almacén privado: enlaces firmados por una hora) ────
    function firmar(fotos) {
        var porBucket = {};
        (fotos || []).forEach(function (f) {
            if (f.storage_path) (porBucket[f.bucket] = porBucket[f.bucket] || []).push(f.storage_path);
        });
        var enlaces = {};
        return Promise.all(Object.keys(porBucket).map(function (bucket) {
            return window.supabaseClient.storage.from(bucket).createSignedUrls(porBucket[bucket], 3600).then(function (res) {
                (res.data || []).forEach(function (f) { if (f.signedUrl) enlaces[f.path] = f.signedUrl; });
            });
        })).then(function () { return enlaces; });
    }

    function pintarFotos(destino, fotos, enlaces) {
        destino.innerHTML = fotos.filter(function (f) { return enlaces[f.storage_path]; }).map(function (f, i) {
            return '<button type="button" class="ra-foto" aria-label="Ampliar foto ' + (i + 1) + '"><img alt="" loading="lazy" src="' + esc(enlaces[f.storage_path]) + '"></button>';
        }).join('') || '<span class="ra-detalles">Las fotos anteriores sólo se ven con conexión.</span>';
    }

    function ponerFotos(r) {
        var conFotos = visibles().filter(function (it) { return (it.report_inspection_item_photos || []).length; });
        if (!conFotos.length) return;
        var todas = conFotos.reduce(function (a, it) { return a.concat(it.report_inspection_item_photos); }, []);
        firmar(todas).catch(function () { return {}; }).then(function (enlaces) {
            if (elegido !== r) return;
            conFotos.forEach(function (it) {
                var destino = dialogo.querySelector('[data-fotos="' + CSS.escape(it.id) + '"]');
                if (destino) pintarFotos(destino, it.report_inspection_item_photos, enlaces);
            });
        });
    }

    function ampliar(url) {
        if (!visor) {
            visor = document.createElement('dialog');
            visor.className = 'ra-visor';
            visor.setAttribute('aria-label', 'Foto del reporte anterior');
            visor.innerHTML = '<img alt="Foto del reporte anterior"><button type="button" class="ra-cerrar" aria-label="Cerrar">×</button>';
            visor.addEventListener('click', function () { visor.close(); });
            document.body.appendChild(visor);
        }
        visor.querySelector('img').src = url;
        visor.showModal();
    }

    // ── Paso al formulario ───────────────────────────────────────────────────
    function marcar(nombreCampo, valor, conservar) {
        if (conservar && form.querySelector('input[name="' + nombreCampo + '"]:checked')) return;
        Array.prototype.forEach.call(form.querySelectorAll('input[name="' + nombreCampo + '"]'), function (el) {
            if (el.value !== valor || el.checked) return;
            el.checked = true;
            el.dispatchEvent(new Event('change', { bubbles: true }));
        });
    }

    function pasar() {
        var r = elegido;
        var lista = visibles();
        var sinRevisar = lista.filter(function (it) { return !respuestas[it.id]; });
        if (sinRevisar.length) {
            sinRevisar.forEach(function (it) {
                dialogo.querySelector('.ra-item[data-id="' + CSS.escape(it.id) + '"]').classList.add('ra-falta');
            });
            dialogo.querySelector('.ra-falta').scrollIntoView({ behavior: 'smooth', block: 'center' });
            dialogo.querySelector('.ra-avance').textContent = 'Falta revisar ' + sinRevisar.length;
            return;
        }

        var nuevos = lista.filter(function (it) { return respuestas[it.id] !== 'fuera'; }).map(function (it) {
            var enLista = window.mhr.itemsBorrador.catalogo(it.item_catalogo_id).hallazgos
                .some(function (h) { return h.nombre === it.hallazgo; });
            return {
                itemId: it.item_catalogo_id,
                campos: {
                    lugar: it.lugar,
                    hallazgo: enLista || !it.hallazgo ? it.hallazgo : 'Otro',
                    'hallazgo-otro': enLista || it.hallazgo === 'Otro' ? '' : it.hallazgo,
                    condicion: it.condicion,
                    observaciones: it.observaciones,
                    prioridad: it.prioridad,
                    codigo: it.codigo_seguimiento
                },
                fotos: [],
                plegada: true,
                previo: {
                    folio: r.folio,
                    fecha: momento(r).toISOString(),
                    desde: desde(it, r),
                    estado: !esHallazgo(it) ? '' : respuestas[it.id] === 'resuelto' ? ATENDIDO : ACTIVO,
                    fotos: (it.report_inspection_item_photos || []).map(function (f) {
                        return { bucket: f.bucket, storage_path: f.storage_path };
                    })
                }
            };
        });

        marcar('tipo_inspeccion', r.tipo_inspeccion, true);
        marcar('pista', r.pista);
        var puestos = window.mhr.itemsBorrador.restaurar(nuevos);
        window.mhr.itemsBorrador.asegurarSelector();
        respuestas = {};
        dialogo.close();
        pintar();
        if (window.MHRBorrador) window.MHRBorrador.guardar();
        caja.scrollIntoView({ behavior: 'smooth', block: 'start' });
        window.mhr.toast('✅ ' + plural(puestos, 'ítem listo', 'ítems listos') + '. ' +
            (form.querySelector('input[name="turno"]:checked') ? 'Faltan las firmas.' : 'Falta el turno y las firmas.'), 'success');
    }

    // ── Franja en cada tarjeta que viene de un reporte anterior ──────────────
    function decorar(card, previo) {
        card.dataset.previo = JSON.stringify(previo);
        var franja = document.createElement('div');
        franja.className = 'ra-franja';
        franja.innerHTML =
            '<strong class="ra-resumen"></strong>' +
            '<span class="ra-detalles">' + esc(previo.estado && antiguedad(previo.desde) || 'Del reporte de ' + dia(previo.fecha)) + '</span>' +
            (previo.estado ? '<div class="ra-opciones" role="group" aria-label="Estado de hoy">' +
                opcion(ACTIVO, 'Sigue igual') + opcion(ATENDIDO, 'Ya se resolvió') + '</div>' : '') +
            '<input type="hidden" class="dynamic-followup-status">' +
            (previo.fotos.length ? '<button type="button" class="ra-secundario ra-ver-fotos">Ver ' +
                plural(previo.fotos.length, 'foto anterior', 'fotos anteriores') + '</button><div class="ra-fotos" hidden></div>' : '');
        card.querySelector('.item-card-toggle').insertAdjacentElement('afterend', franja);

        function pintarEstado() {
            franja.querySelector('.dynamic-followup-status').value = previo.estado;
            card.dataset.previo = JSON.stringify(previo);
            card.classList.toggle('ra-resuelta', previo.estado === ATENDIDO);
            Array.prototype.forEach.call(franja.querySelectorAll('[data-estado]'), function (b) {
                b.setAttribute('aria-pressed', String(b.dataset.estado === previo.estado));
            });
        }
        function pintarResumen() {
            var h = card.querySelector('.dynamic-hallazgo').value;
            if (h === 'Otro') h = card.querySelector('.dynamic-hallazgo-otro').value || h;
            franja.querySelector('.ra-resumen').textContent = [h, card.querySelector('.dynamic-condicion').value].filter(Boolean).join(' · ');
        }
        franja.addEventListener('click', function (e) {
            var op = e.target.closest('[data-estado]');
            if (op) {
                previo.estado = op.dataset.estado;
                pintarEstado();
                return pintar();
            }
            var foto = e.target.closest('.ra-foto');
            if (foto) return ampliar(foto.querySelector('img').src);
            var ver = e.target.closest('.ra-ver-fotos');
            if (!ver) return;
            ver.disabled = true;
            firmar(previo.fotos).catch(function () { return {}; }).then(function (enlaces) {
                var destino = franja.querySelector('.ra-fotos');
                pintarFotos(destino, previo.fotos, enlaces);
                destino.hidden = false;
                ver.disabled = false;
                ver.hidden = Object.keys(enlaces).length > 0; // sin conexión se puede reintentar
            });
        });
        card.addEventListener('change', pintarResumen);
        card.addEventListener('input', pintarResumen);
        pintarEstado();
        pintarResumen();
    }

    // Lo que se guarda en datos_extra para seguir la antigüedad entre reportes.
    function datosDe(card) {
        if (!card.dataset.previo) return {};
        var p = JSON.parse(card.dataset.previo);
        var datos = { reporte_origen: p.folio };
        if (p.estado) datos.pendiente_desde = p.desde;
        return datos;
    }

    window.MHRReporteAnterior = { decorar: decorar, datosDe: datosDe, reportes: function () { return reportes; } };

    // ── Cuándo se actualiza ──────────────────────────────────────────────────
    new MutationObserver(pintar).observe(contenedor, { childList: true });
    form.addEventListener('change', function (e) { if (e.target.name === 'pista') pintar(); });
    document.getElementById('pista-change-btn').addEventListener('click', function () { setTimeout(pintar, 0); });
    window.addEventListener('mhr:items-listos', function () { reportes = []; cargar(true); });
    window.addEventListener('mhr:reporte-guardado', function () { cargar(true); });
    window.addEventListener('online', function () { cargar(true); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) cargar(); });
})();
