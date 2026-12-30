/* ============================================================================
 * Reportes de infracción de seguridad operacional (Anexo 3, Enmienda 20).
 *
 * Nuevo reporte: el formato en papel, con firmas en pantalla.
 * Reportes: búsqueda, detalle, PDF (se arma en el equipo, no se sube) y CSV.
 * Seguimiento: cuántas infracciones lleva cada persona, por TIA o por nombre.
 *
 * Todo se guarda en la base (`infracciones`; las fotos de la TIA y la unidad en
 * `infracciones_fotos`, ver js/ui/infraccion-fotos.js). Sin conexión, el reporte
 * queda en este equipo y se envía solo al volver; el folio lo pone la base.
 * Permisos: vista "infracciones" (ver / capturar); anular es de administradores.
 * ==========================================================================*/
(function () {
    'use strict';

    var seccion = document.getElementById('infracciones-section');
    if (!seccion) return;

    var VISTA = 'infracciones';
    var FORMATO = {
        nombre: 'Anexo 3 · Enmienda 20',
        capitulo: 'Capítulo 7 Procedimientos a seguirse para el movimiento de personas, aeronaves y vehículos en el Aeropuerto',
        pagina: 'Página 43',
        aplicacion: '17/07/2026',
        publicacion: '21/03/2022',
        leyenda: 'El reporte de infracción y las sanciones aplicables en consecuencia serán proporcionadas y determinadas única y exclusivamente por personal de la Gerencia de Seguridad Operacional o personal del Aeropuerto que se designe para desempeñar estas funciones, de acuerdo con el procedimiento establecido en las Reglas de Operación.',
        nota: 'Negarse a firmar este reporte implicará el retiro del permiso de conducir, y será notificado a su superior jerárquico, el cual firmará en nombre del infractor.'
    };

    // [número, texto del formato, nombre corto para listas]
    var CONCEPTOS = [
        [1, 'Negarse a firmar el reporte de infracciones de seguridad operacional en el área de movimiento.', 'Negarse a firmar el reporte'],
        [2, 'Alterar el orden (estado de ebriedad y/o bajo influjo de estupefacientes y/o escandalizar, etc.).', 'Alterar el orden'],
        [3, 'Daños a la infraestructura y/o equipos del Aeropuerto.', 'Daños a infraestructura o equipos'],
        [4, 'Falsificación de identificaciones (Alterar o modificar).', 'Falsificación de identificaciones'],
        [5, 'Portar licencia que no es del titular.', 'Licencia de otro titular'],
        [6, 'Prestar licencia de conducir.', 'Prestar licencia'],
        [7, 'Incursión en Pista.', 'Incursión en pista'],
        [8, 'Fumar en cualquier área.', 'Fumar'],
        [9, 'No acatar instrucciones del personal de Seguridad Operacional y/o instrucciones de Control de Tránsito Aéreo, Centro de Control Operativo (CCO) y Torre de Control (TWR).', 'No acatar instrucciones'],
        [10, 'Ingerir sustancias ilícitas, bebidas alcohólicas, presentarse bajo el efecto de las mismas y/o obtener resultados positivos en una prueba de alcoholimetría.', 'Alcohol o sustancias ilícitas'],
        [11, 'Incursión en calle de rodaje.', 'Incursión en calle de rodaje'],
        [12, 'Transportar objetos no permitidos en los vehículos en área de movimiento sus vialidades y terrenos adyacentes.', 'Objetos no permitidos en vehículo'],
        [13, 'Usar el teléfono mientras se conduce en área de movimiento sus vialidades y terrenos adyacentes.', 'Teléfono al conducir'],
        [14, 'Contaminación en plataforma, calles de rodaje y pista.', 'Contaminación en plataforma, rodajes o pista'],
        [15, 'Cruce imprudencial a una aeronave.', 'Cruce imprudencial a aeronave'],
        [16, 'Interferir a la operación de aeronaves.', 'Interferir con aeronaves'],
        [17, 'Daños provocados a vehículos y equipos entre particulares.', 'Daños entre particulares'],
        [18, 'Portar TIA, TIAV, Sticker, PC, o Licencia vencidos.', 'TIA, TIAV, sticker, PC o licencia vencidos'],
        [19, 'Cruce imprudencial a vehículos.', 'Cruce imprudencial a vehículos'],
        [20, 'Luz Centelleante (torreta) apagado en horas de penumbra.', 'Torreta apagada en penumbra'],
        [21, 'Circulación inadecuada en área de movimiento, vialidades y terrenos adyacentes a esta.', 'Circulación inadecuada'],
        [22, 'Circular en área de movimiento, vialidades y terrenos adyacentes a esta sin licencia federal o estatal vigente.', 'Circular sin licencia vigente'],
        [23, 'Equipo de apoyo en tierra abandonado.', 'Equipo de apoyo abandonado'],
        [24, 'Estacionarse en área no autorizada.', 'Estacionarse en área no autorizada'],
        [25, 'Exceso de velocidad.', 'Exceso de velocidad'],
        [26, 'Falla mecánica y/o eléctrica de vehículos terrestres en área de movimiento, vialidades y terrenos adyacentes a esta.', 'Falla mecánica o eléctrica'],
        [27, 'Imprudencia al conducir.', 'Imprudencia al conducir'],
        [28, 'Trasladar personas y/o equipaje a bordo de vehículos no autorizados o diseñados para este fin.', 'Traslado no autorizado de personas o equipaje'],
        [29, 'Ingreso con vehículo en zonas del área de movimiento, vialidades y terrenos adyacentes a esta no autorizadas.', 'Ingreso a zona no autorizada'],
        [30, 'Realizar mantenimiento de los vehículos en lugares no autorizados.', 'Mantenimiento en lugar no autorizado'],
        [31, 'Descargar aguas negras en lugares no autorizados.', 'Descarga de aguas negras'],
        [32, 'Invadir áreas ajenas con mobiliario, herramienta, equipamiento o similares.', 'Invadir áreas ajenas'],
        [33, 'No contar con el balizamiento adecuado en área de movimiento, vialidades y terrenos adyacentes a esta. (Prendas de alta visibilidad o balizamiento de vehículos).', 'Sin balizamiento adecuado'],
        [34, 'TIA/PC oculta en área de movimiento, vialidades y terrenos adyacentes a esta.', 'TIA o PC oculta']
    ];
    var POR_NUMERO = {};
    CONCEPTOS.forEach(function (c) { POR_NUMERO[c[0]] = { n: c[0], texto: c[1], corto: c[2] }; });

    var FIRMANTE = {
        infractor: 'Firmó el infractor',
        superior: 'Se negó a firmar; firmó su superior jerárquico',
        nadie: 'Se negó a firmar; falta la firma de su superior'
    };
    var COLUMNAS = 'id,folio,formato,fecha,hora,tia,infractor,empresa,lugar,infraccion,conceptos,oficial,firmante,superior,firmado_en,observaciones,creado_por,creado_en,anulada_en,motivo_anulacion';
    var POR_PAGINA = 40;

    var lista = [];            // reportes de la base, sin firmas
    var cargada = false, cargando = null, errorCarga = '';
    var permisos = { ver: false, editar: false, admin: false };
    var vista = null;
    var filtro = { texto: '', desde: '', hasta: '', concepto: '', anuladas: false, persona: null };
    var mostrar = POR_PAGINA;
    var periodo = 'todo';
    var nombrePropio = '';
    var abierto = null;        // reporte en el detalle
    var ultimoGuardado = null; // para el PDF después de guardar
    var pads = {};
    var F = window.MHRInfraccionFotos;
    var P = window.MHRInfraccionPersonas;
    var fotosEspera = 0, fotosError = '';   // reportes con fotos sin enviar

    // ── Utilidades ───────────────────────────────────────────────────────────
    function $(q) { return seccion.querySelector(q); }
    function $$(q) { return Array.prototype.slice.call(seccion.querySelectorAll(q)); }
    function esc(t) {
        var d = document.createElement('div');
        d.textContent = t == null ? '' : String(t);
        return d.innerHTML.replace(/"/g, '&quot;');
    }
    function db() { return window.supabaseClient; }
    function usuario() {
        if (window.currentUser) return window.currentUser;
        try { return JSON.parse(localStorage.getItem('mhr_current_user')); } catch (e) { return null; }
    }
    function uid() { var u = usuario(); return u && u.id; }
    function dos(n) { return String(n).padStart(2, '0'); }
    function hoyISO() { var d = new Date(); return d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate()); }
    function horaAhora() { var d = new Date(); return dos(d.getHours()) + ':' + dos(d.getMinutes()); }
    function fechaCorta(iso) { if (!iso) return ''; var p = String(iso).slice(0, 10).split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
    function horaCorta(h) { return h ? String(h).slice(0, 5) : ''; }
    function fechaHora(ts) {
        if (!ts) return '';
        var d = new Date(ts);
        return dos(d.getDate()) + '/' + dos(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + dos(d.getHours()) + ':' + dos(d.getMinutes());
    }
    function normal(t) {
        return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    }
    function limpiarTia(t) { return String(t || '').replace(/\s+/g, '').toUpperCase(); }
    function plural(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }
    function nuevoId() {
        if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
            var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
        });
    }
    function sinRed(error) {
        if (!navigator.onLine) return true;
        var m = String((error && (error.message || error.details)) || error || '');
        return !(error && error.code) && /fetch|network|load failed|timeout|abort/i.test(m);
    }
    function mensajeError(error) {
        var m = String((error && error.message) || error || '');
        if (error && error.code === '42501') return 'Tu usuario no tiene permiso para esta acción. Consulta al administrador.';
        if (/jwt|token/i.test(m)) return 'Tu sesión venció. Cierra sesión y vuelve a entrar.';
        return m || 'Ocurrió un error. Intenta de nuevo.';
    }

    // ── Firma en pantalla ───────────────────────────────────────────────────
    // Los trazos se guardan en proporción al recuadro: al girar el equipo o
    // cambiar de tamaño se vuelven a dibujar igual.
    function Pad(canvas, alCambiar) {
        var trazos = [], actual = null;

        function ajustar() {
            var r = canvas.getBoundingClientRect();
            if (!r.width) return;
            var k = window.devicePixelRatio || 1;
            canvas.width = Math.round(r.width * k);
            canvas.height = Math.round(r.height * k);
            dibujar(canvas, 2.2 * k);
        }
        function dibujar(lienzo, grosor) {
            var ctx = lienzo.getContext('2d');
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, lienzo.width, lienzo.height);
            ctx.strokeStyle = '#1e3a8a';
            ctx.fillStyle = '#1e3a8a';
            ctx.lineWidth = grosor;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            trazos.forEach(function (t) {
                if (t.length === 1) {
                    ctx.beginPath();
                    ctx.arc(t[0][0] * lienzo.width, t[0][1] * lienzo.height, grosor / 2, 0, Math.PI * 2);
                    ctx.fill();
                    return;
                }
                ctx.beginPath();
                ctx.moveTo(t[0][0] * lienzo.width, t[0][1] * lienzo.height);
                for (var i = 1; i < t.length; i++) ctx.lineTo(t[i][0] * lienzo.width, t[i][1] * lienzo.height);
                ctx.stroke();
            });
        }
        function punto(e) {
            var r = canvas.getBoundingClientRect();
            return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
        }
        canvas.addEventListener('pointerdown', function (e) {
            if (e.button > 0) return;
            e.preventDefault();
            try { canvas.setPointerCapture(e.pointerId); } catch (x) { }
            actual = [punto(e)];
            trazos.push(actual);
            dibujar(canvas, 2.2 * (window.devicePixelRatio || 1));
        });
        canvas.addEventListener('pointermove', function (e) {
            if (!actual) return;
            e.preventDefault();
            actual.push(punto(e));
            dibujar(canvas, 2.2 * (window.devicePixelRatio || 1));
        });
        function soltar() { if (actual) { actual = null; alCambiar && alCambiar(); } }
        canvas.addEventListener('pointerup', soltar);
        canvas.addEventListener('pointercancel', soltar);
        new ResizeObserver(ajustar).observe(canvas);

        return {
            vacio: function () {
                var puntos = 0;
                trazos.forEach(function (t) { puntos += t.length; });
                return puntos < 6;
            },
            borrar: function () { trazos = []; actual = null; ajustar(); alCambiar && alCambiar(); },
            imagen: function () {
                var c = document.createElement('canvas');
                c.width = 600; c.height = 200;
                dibujar(c, 3.2);
                return c.toDataURL('image/png');
            },
            ajustar: ajustar
        };
    }

    function prepararPad(nombre) {
        var canvas = seccion.querySelector('canvas[data-firma="' + nombre + '"]') || document.querySelector('canvas[data-firma="' + nombre + '"]');
        if (!canvas || pads[nombre]) return pads[nombre];
        pads[nombre] = Pad(canvas, function () {
            var caja = canvas.closest('.inf-firma');
            if (caja) caja.classList.toggle('con-trazo', !pads[nombre].vacio());
            if (nombre !== 'detalle') { revalidar(); guardarBorrador(); }
        });
        var btn = canvas.closest('.inf-firma').querySelector('[data-borrar-firma]');
        if (btn) btn.addEventListener('click', function () { pads[nombre].borrar(); });
        return pads[nombre];
    }

    // ── Pendientes sin conexión ──────────────────────────────────────────────
    function llavePendientes() { return 'mhr_infracciones_pendientes:' + (uid() || ''); }
    function pendientes() {
        try { return JSON.parse(localStorage.getItem(llavePendientes())) || []; } catch (e) { return []; }
    }
    function guardarPendientes(l) {
        if (l.length) localStorage.setItem(llavePendientes(), JSON.stringify(l));
        else localStorage.removeItem(llavePendientes());
    }

    var enviando = false;
    async function enviarPendientes() {
        if (enviando || !uid() || !db() || !navigator.onLine) return;
        var l = pendientes();
        if (!l.length) return enviarFotos();
        enviando = true;
        var cambio = false;
        try {
            for (var i = 0; i < l.length; i++) {
                var item = l[i];
                var r = await db().from('infracciones').insert(item.registro);
                if (!r.error || r.error.code === '23505') { item.listo = true; cambio = true; continue; }
                if (sinRed(r.error)) break;
                item.error = mensajeError(r.error);
            }
        } catch (e) { /* sin conexión: se reintenta */ }
        enviando = false;
        guardarPendientes(l.filter(function (x) { return !x.listo; }));
        if (cambio) { await cargar(true).catch(function () { }); pintarTodo(); }
        await enviarFotos();
    }

    // Las fotos van después de su reporte; si fallan, esperan en este equipo
    async function enviarFotos() {
        var error = await F.enviar(pendientes().map(function (p) { return p.registro.id; }));
        fotosError = !error || sinRed(error) ? ''
            : F.faltaTabla(error) ? 'la base todavía no está lista para recibirlas. Avisa al administrador; no se pierden.'
            : mensajeError(error);
        await contarFotos();
    }
    async function contarFotos() {
        var enCola = pendientes().map(function (p) { return p.registro.id; });
        fotosEspera = (await F.pendientes()).filter(function (id) { return enCola.indexOf(id) === -1; }).length;
        pintarPendientes();
    }

    function pintarPendientes() {
        var caja = $('#inf-pendientes');
        if (!caja) return;
        var l = pendientes();
        if (!l.length && fotosEspera) {
            caja.hidden = false;
            caja.classList.toggle('con-error', !!fotosError);
            caja.innerHTML = '<strong>Fotos de ' + plural(fotosEspera, 'reporte', 'reportes') + ' por enviar.</strong> ' +
                (fotosError ? 'No se pudieron enviar: ' + esc(fotosError) : 'El reporte ya está guardado; las fotos se enviarán solas al volver la conexión.') +
                ' <button type="button" class="inf-enlace" data-reintentar>Enviar ahora</button>';
            return;
        }
        if (!l.length) { caja.hidden = true; return; }
        var conError = l.filter(function (x) { return x.error; });
        caja.hidden = false;
        caja.classList.toggle('con-error', conError.length > 0);
        caja.innerHTML = '<strong>' + plural(l.length, 'reporte guardado en este equipo', 'reportes guardados en este equipo') + '.</strong> ' +
            (conError.length
                ? 'No se pudo enviar: ' + esc(conError[0].error)
                : 'Se enviarán solos al volver la conexión; el folio se asigna al enviarse.') +
            ' <button type="button" class="inf-enlace" data-reintentar>Enviar ahora</button>';
    }

    // ── Permisos ─────────────────────────────────────────────────────────────
    async function leerPermisos() {
        var api = window.MHRPermissions;
        var P = window.MHRViewPermissions && window.MHRViewPermissions.get();
        var u = usuario();
        if (!P && api && u && u.id) {
            P = await api.cargarDeUsuario(db(), u.id, u.role || (u.user_metadata && u.user_metadata.role));
        }
        permisos = {
            ver: !!(api && api.puedeVer(P, VISTA)),
            editar: !!(api && api.puedeEditar(P, VISTA)),
            admin: !!(P && P.total)
        };
        $$('[data-inf-vista="nuevo"]').forEach(function (b) { b.hidden = !permisos.editar; });
        return permisos;
    }

    async function leerNombre() {
        if (nombrePropio) return nombrePropio;
        var u = usuario();
        if (!u) return '';
        nombrePropio = u.full_name || (u.user_metadata && u.user_metadata.full_name) || '';
        try {
            var p = window.MHRUserService && await window.MHRUserService.getUserProfile(db(), u.id);
            if (p && p.full_name) nombrePropio = p.full_name;
        } catch (e) { }
        return nombrePropio;
    }

    // ── Datos ────────────────────────────────────────────────────────────────
    function cargar(forzar) {
        if (cargando) return cargando;
        if (cargada && !forzar) return Promise.resolve();
        cargando = (async function () {
            var todo = [];
            for (var desde = 0; ; desde += 1000) {
                var r = await db().from('infracciones').select(COLUMNAS)
                    .order('fecha', { ascending: false }).order('hora', { ascending: false }).order('folio', { ascending: false })
                    .range(desde, desde + 999);
                if (r.error) throw r.error;
                todo = todo.concat(r.data || []);
                if (!r.data || r.data.length < 1000) break;
            }
            lista = todo;
            cargada = true;
            errorCarga = '';
        })().catch(function (e) {
            errorCarga = sinRed(e) ? 'Sin conexión: no se pudieron cargar los reportes.' : mensajeError(e);
            throw e;
        }).finally(function () { cargando = null; });
        return cargando;
    }

    function vigentes(l) { return (l || lista).filter(function (r) { return !r.anulada_en; }); }

    // Quién es quién: js/ui/infraccion-personas.js
    function agrupar(l) { return P.agrupar(l); }

    function personaDe(r) {
        var grupos = agrupar(vigentes());
        for (var i = 0; i < grupos.length; i++) {
            if (grupos[i].reportes.some(function (x) { return x.id === r.id; })) return grupos[i];
        }
        return null;
    }

    // ── Formulario ───────────────────────────────────────────────────────────
    function pintarConceptos() {
        var caja = $('#inf-conceptos');
        if (!caja || caja.childElementCount) return;
        caja.innerHTML = CONCEPTOS.map(function (c) {
            return '<label class="inf-concepto" data-texto="' + esc(normal(c[0] + ' ' + c[1] + ' ' + c[2])) + '">' +
                '<input type="checkbox" name="inf-concepto" value="' + c[0] + '">' +
                '<span class="inf-num">' + c[0] + '</span><span>' + esc(c[1]) + '</span></label>';
        }).join('');
        var sel = $('#inf-f-concepto');
        if (sel) sel.insertAdjacentHTML('beforeend', CONCEPTOS.map(function (c) {
            return '<option value="' + c[0] + '">' + c[0] + '. ' + esc(c[2]) + '</option>';
        }).join(''));
    }

    function marcados() {
        return $$('input[name="inf-concepto"]:checked').map(function (i) { return Number(i.value); });
    }
    function firmante() {
        var r = seccion.querySelector('input[name="inf-firmante"]:checked');
        return r ? r.value : 'infractor';
    }

    function contarConceptos() {
        var n = marcados().length;
        var c = $('#inf-conceptos-cuenta');
        if (c) c.textContent = n ? plural(n, 'marcado', 'marcados') : 'Ninguno marcado';
        $$('.inf-concepto').forEach(function (l) { l.classList.toggle('marcado', l.querySelector('input').checked); });
    }

    function alCambiarFirmante() {
        var f = firmante();
        $('#inf-superior-caja').hidden = f !== 'superior';
        $('#inf-firma-infractor-caja').hidden = f === 'nadie';
        $('#inf-firma-infractor-titulo').textContent = f === 'superior' ? 'Firma del superior jerárquico' : 'Firma del infractor';
        $('#inf-aviso-negativa').hidden = f === 'infractor';
        if (f !== 'infractor') {
            var uno = seccion.querySelector('input[name="inf-concepto"][value="1"]');
            if (uno && !uno.checked) { uno.checked = true; contarConceptos(); }
        }
        if (pads.infractor) setTimeout(pads.infractor.ajustar, 0);
    }

    function filtrarConceptos() {
        var t = normal($('#inf-buscar-concepto').value);
        var visibles = 0;
        $$('.inf-concepto').forEach(function (l) {
            var ve = !t || l.dataset.texto.indexOf(t) !== -1 || l.querySelector('input').checked;
            l.hidden = !ve;
            if (ve) visibles++;
        });
        $('#inf-sin-conceptos').hidden = visibles > 0;
    }

    // ── ¿Ya tiene infracciones? ──────────────────────────────────────────────
    // Mientras se escribe el nombre o la TIA se sugieren las personas ya
    // registradas, para no duplicarlas por una letra o un apellido de menos.
    var practica = false;      // tutorial: sólo existe la persona de ejemplo
    var DEMO = [
        { id: 'demo1', fecha: '2026-01-12', hora: '09:30', tia: 'EJEMP10', infractor: 'Persona Ejemplo Pérez', empresa: 'Empresa de ejemplo', conceptos: [25] },
        { id: 'demo2', fecha: '2026-01-05', hora: '16:10', tia: 'EJEMP10', infractor: 'Persona Ejemplo Pérez', empresa: 'Empresa de ejemplo', conceptos: [24] }
    ];
    var otraPersona = {};      // claves que quien captura ya descartó
    var confirmada = '';       // clave + datos con los que se eligió
    var memoPersonas = null;

    function personas() {
        if (practica) return agrupar(DEMO);
        var enCola = localStorage.getItem(llavePendientes()) || '';
        var m = memoPersonas;
        if (!m || m.lista !== lista || m.n !== lista.length || m.enCola !== enCola) {
            m = memoPersonas = { lista: lista, n: lista.length, enCola: enCola };
            m.grupos = agrupar(pendientes().map(function (p) { return p.registro; }).concat(vigentes()));
        }
        return m.grupos;
    }
    function capturado() { return { tia: limpiarTia($('#inf-tia').value), nombre: $('#inf-infractor').value.trim() }; }
    function firmaDe(g, d) { return g.clave + '|' + d.tia + '|' + normal(d.nombre); }

    function candidatas() {
        var d = capturado();
        var l = P.buscar(personas(), d.tia, d.nombre);
        if (l.some(function (x) { return P.coincide(x.g, d.tia, d.nombre) || confirmada === firmaDe(x.g, d); })) return [];
        return l.filter(function (x) { return !otraPersona[x.g.clave]; });
    }

    var sugerenciasPintadas = '';
    function pintarSugerencias(urgente) {
        var caja = $('#inf-sugerencias');
        var l = candidatas().slice(0, 4);
        if (!l.length) urgente = false;
        var html = !l.length ? '' :
            '<p role="status">' + (urgente ? '<strong>Antes de guardar, confirma quién es.</strong> Ya hay reportes con datos casi iguales:'
                : l.length === 1 ? '¿Es esta persona? Ya tiene reportes.' : '¿Es alguna de estas personas? Ya tienen reportes.') + '</p>' +
            l.map(function (x) {
                var g = x.g, n = g.reportes.length;
                return '<button type="button" class="inf-sugerida" data-es-persona="' + esc(g.clave) + '">' +
                    '<span class="inf-p-cuenta ' + (n >= 3 ? 'alto' : n === 2 ? 'medio' : '') + '" aria-label="' + plural(n, 'reporte', 'reportes') + '">' + n + '</span>' +
                    '<span class="inf-p-datos"><strong>' + esc(g.nombre) + '</strong><span>' + (g.tia ? 'TIA ' + esc(g.tia) : 'Sin TIA') + ' · ' + esc(g.empresa) + '</span></span>' +
                    '<span class="inf-s-elegir">Es esta</span></button>';
            }).join('') +
            '<button type="button" class="inf-enlace" data-otra-persona>' + (l.length === 1 ? 'No, es otra persona' : 'No, ninguna de ellas') + '</button>';
        caja.hidden = !l.length;
        caja.classList.toggle('con-duda', !!urgente);
        // Volver a pintar lo mismo quitaría el botón justo al tocarlo
        if (html !== sugerenciasPintadas) { caja.innerHTML = html; sugerenciasPintadas = html; }
        return caja;
    }

    function elegirPersona(clave) {
        var g = personas().filter(function (x) { return x.clave === clave; })[0];
        if (!g) return;
        var d = capturado(), k = P.claveTia(d.tia);
        // Una TIA claramente distinta puede ser la nueva: se respeta la escrita
        var misma = !k || g.tias.some(function (t) { return P.casiIgual(P.claveTia(t), k) || P.claveTia(t).indexOf(k) === 0; });
        if (g.tia && misma) $('#inf-tia').value = g.tia;
        $('#inf-infractor').value = g.nombre;
        if (!$('#inf-empresa').value.trim()) $('#inf-empresa').value = g.empresa;
        confirmada = firmaDe(g, capturado());
        revisarAntecedentes();
        revalidar();
        guardarBorrador();
        if (g.tia && !misma) window.mhr.toast('⚠️ Se conservó la TIA que escribiste; en el seguimiento saldrá aparte de la ' + g.tia + '.', 'warning');
        $('#inf-lugar').focus({ preventScroll: true });
    }

    function descartarSugerencias() {
        candidatas().forEach(function (x) { otraPersona[x.g.clave] = true; });
        revisarAntecedentes();
        $('#inf-empresa').focus({ preventScroll: true });
    }

    // Aviso de reincidencia mientras se captura
    function revisarAntecedentes() {
        var caja = $('#inf-antecedentes');
        if (!caja) return;
        pintarSugerencias();
        var d = capturado();
        var g = d.nombre ? P.exacta(personas(), d.tia, d.nombre) : null;
        if (!g) { caja.hidden = true; return; }
        if (otraPersona[g.clave]) {
            caja.hidden = false;
            caja.innerHTML = 'Con estos datos, el seguimiento la contaría junto con <strong>' + esc(g.nombre) + '</strong>. ' +
                (d.tia ? 'Revisa el número de TIA.' : 'Escribe su TIA o su nombre completo para distinguirlas.');
            return;
        }
        var u = g.reportes[0], n = g.reportes.length;
        caja.hidden = false;
        caja.innerHTML = '<strong>Ya tiene ' + plural(n, 'reporte registrado', 'reportes registrados') + '.</strong> ' +
            'El último, el ' + fechaCorta(u.fecha) + ': ' + esc((u.conceptos || []).map(function (c) { return POR_NUMERO[c] ? POR_NUMERO[c].corto : c; }).join(', ')) + '.';
    }

    function pintarEmpresas() {
        var dl = document.getElementById('inf-empresas');
        if (!dl) return;
        var vistas = {};
        lista.forEach(function (r) { var k = normal(r.empresa); if (k && !vistas[k]) vistas[k] = r.empresa; });
        dl.innerHTML = Object.keys(vistas).sort().map(function (k) { return '<option value="' + esc(vistas[k]) + '">'; }).join('');
    }

    var CAMPOS = ['inf-fecha', 'inf-hora', 'inf-tia', 'inf-infractor', 'inf-empresa', 'inf-lugar', 'inf-infraccion', 'inf-oficial', 'inf-superior', 'inf-observaciones'];
    function llaveBorrador() { return 'mhr_infraccion_borrador:' + (uid() || ''); }
    var relojBorrador = null;
    function guardarBorrador() {
        clearTimeout(relojBorrador);
        relojBorrador = setTimeout(function () {
            if (!uid() || practica) return;
            var datos = { campos: {}, conceptos: marcados(), firmante: firmante(), t: Date.now() };
            CAMPOS.forEach(function (id) { var el = document.getElementById(id); if (el) datos.campos[id] = el.value; });
            var algo = datos.conceptos.length || ['inf-tia', 'inf-infractor', 'inf-empresa', 'inf-lugar', 'inf-infraccion', 'inf-observaciones'].some(function (id) { return datos.campos[id]; });
            if (algo) localStorage.setItem(llaveBorrador(), JSON.stringify(datos));
            else localStorage.removeItem(llaveBorrador());
        }, 400);
    }
    function recuperarBorrador() {
        var datos;
        try { datos = JSON.parse(localStorage.getItem(llaveBorrador())); } catch (e) { }
        if (!datos || Date.now() - datos.t > 48 * 3600e3) { localStorage.removeItem(llaveBorrador()); return false; }
        Object.keys(datos.campos || {}).forEach(function (id) { var el = document.getElementById(id); if (el && datos.campos[id]) el.value = datos.campos[id]; });
        (datos.conceptos || []).forEach(function (n) { var i = seccion.querySelector('input[name="inf-concepto"][value="' + n + '"]'); if (i) i.checked = true; });
        var r = seccion.querySelector('input[name="inf-firmante"][value="' + datos.firmante + '"]');
        if (r) r.checked = true;
        return true;
    }

    function limpiarFormulario() {
        var form = $('#inf-form');
        form.reset();
        otraPersona = {};
        confirmada = '';
        $$('[aria-invalid]').forEach(function (el) { el.removeAttribute('aria-invalid'); });
        $('#inf-errores').hidden = true;
        $('#inf-fecha').value = hoyISO();
        $('#inf-hora').value = horaAhora();
        $('#inf-oficial').value = nombrePropio;
        Object.keys(pads).forEach(function (k) { pads[k].borrar(); });
        F.limpiar();
        clearTimeout(relojBorrador);
        localStorage.removeItem(llaveBorrador());
        contarConceptos();
        alCambiarFirmante();
        filtrarConceptos();
        revisarAntecedentes();
    }

    // Tras un intento de guardar, la lista de faltantes se actualiza sola
    function revalidar() { if (!$('#inf-errores').hidden) validar(true); }

    function validar(silencioso) {
        var faltan = [];
        function exige(id, nombre, ok) {
            var el = document.getElementById(id);
            var bien = ok !== undefined ? ok : !!el.value.trim();
            if (el) { if (bien) el.removeAttribute('aria-invalid'); else el.setAttribute('aria-invalid', 'true'); }
            if (!bien) faltan.push({ id: id, nombre: nombre });
        }
        var fecha = $('#inf-fecha').value;
        exige('inf-fecha', fecha && fecha > hoyISO() ? 'Fecha (no puede ser futura)' : 'Fecha', !!fecha && fecha <= hoyISO());
        exige('inf-hora', 'Hora');
        exige('inf-infractor', 'Nombre del infractor', $('#inf-infractor').value.trim().length >= 2);
        exige('inf-empresa', 'Empresa o dependencia');
        exige('inf-lugar', 'Lugar de la infracción');
        var hay = marcados().length > 0;
        $('#inf-conceptos-caja').toggleAttribute('data-falta', !hay);
        if (!hay) faltan.push({ id: 'inf-buscar-concepto', nombre: 'Al menos un concepto de sanción' });
        exige('inf-oficial', 'Nombre del oficial de operación', $('#inf-oficial').value.trim().length >= 2);
        var vacia = pads.oficial.vacio();
        $('#inf-firma-oficial-caja').toggleAttribute('data-falta', vacia);
        if (vacia) faltan.push({ id: 'inf-firma-oficial-caja', nombre: 'Firma del oficial' });
        var f = firmante();
        if (f === 'superior') exige('inf-superior', 'Nombre del superior jerárquico', $('#inf-superior').value.trim().length >= 2);
        if (f !== 'nadie') {
            var sin = pads.infractor.vacio();
            $('#inf-firma-infractor-caja').toggleAttribute('data-falta', sin);
            if (sin) faltan.push({ id: 'inf-firma-infractor-caja', nombre: f === 'superior' ? 'Firma del superior' : 'Firma del infractor' });
        } else {
            $('#inf-firma-infractor-caja').removeAttribute('data-falta');
        }
        var caja = $('#inf-errores');
        if (!faltan.length) { caja.hidden = true; return true; }
        caja.hidden = false;
        caja.innerHTML = '<strong>Falta completar:</strong><ul>' + faltan.map(function (x) {
            return '<li><button type="button" class="inf-enlace" data-ir="' + x.id + '">' + esc(x.nombre) + '</button></li>';
        }).join('') + '</ul>';
        if (!silencioso) caja.focus();
        return false;
    }

    function registroDelFormulario() {
        var f = firmante();
        return {
            id: nuevoId(),
            fecha: $('#inf-fecha').value,
            hora: $('#inf-hora').value,
            tia: limpiarTia($('#inf-tia').value) || null,
            infractor: $('#inf-infractor').value.trim(),
            empresa: $('#inf-empresa').value.trim(),
            lugar: $('#inf-lugar').value.trim(),
            infraccion: $('#inf-infraccion').value.trim() || null,
            conceptos: marcados(),
            oficial: $('#inf-oficial').value.trim(),
            firma_oficial: pads.oficial.imagen(),
            firmante: f,
            superior: f === 'superior' ? $('#inf-superior').value.trim() : null,
            firma_infractor: f === 'nadie' ? null : pads.infractor.imagen(),
            observaciones: $('#inf-observaciones').value.trim() || null
        };
    }

    async function guardar(e) {
        e.preventDefault();
        if (!permisos.editar) return;
        if (!validar()) return;
        if (candidatas().some(function (x) { return x.segura; })) {
            var duda = pintarSugerencias(true);
            duda.scrollIntoView({ block: 'center' });
            duda.focus({ preventScroll: true });
            return;
        }
        var btn = $('#inf-guardar');
        btn.disabled = true;
        btn.textContent = 'Guardando…';
        var reg = registroDelFormulario();
        var resultado;
        var fotos = await F.tomar();
        // Primero en el equipo: si se corta la conexión a la mitad no se pierden
        var apartadas = await F.apartar(reg.id, fotos).then(function () { return true; }, function () { return false; });
        try {
            var r = await db().from('infracciones').insert(reg).select('folio').single();
            if (r.error && r.error.code === '23505') r = await db().from('infracciones').select('folio').eq('id', reg.id).single();
            if (r.error) throw r.error;
            resultado = { enLinea: true, folio: r.data.folio };
        } catch (err) {
            if (!sinRed(err)) {
                F.descartar(reg.id);
                btn.disabled = false;
                btn.textContent = 'Guardar reporte';
                var caja = $('#inf-errores');
                caja.hidden = false;
                caja.innerHTML = '<strong>No se guardó.</strong> ' + esc(mensajeError(err));
                caja.focus();
                return;
            }
            var l = pendientes();
            l.push({ registro: reg, t: Date.now() });
            guardarPendientes(l);
            resultado = { enLinea: false };
        }
        if (!apartadas) {
            // El equipo no dejó guardarlas: sólo se pueden enviar ahora mismo
            var fallo = resultado.enLinea ? await F.subir(reg.id, fotos) : true;
            if (fallo) alert('El reporte se guardó, pero las fotos no: este equipo no tiene espacio para conservarlas.');
        } else if (resultado.enLinea) {
            await enviarFotos();
        }
        btn.disabled = false;
        btn.textContent = 'Guardar reporte';
        ultimoGuardado = Object.assign({}, reg, { folio: resultado.folio || '', formato: FORMATO.nombre, creado_en: new Date().toISOString(), fotos: fotos });
        F.limpiar();
        clearTimeout(relojBorrador);
        localStorage.removeItem(llaveBorrador());
        if (resultado.enLinea) {
            lista.unshift(Object.assign({}, ultimoGuardado, { firma_oficial: undefined, firma_infractor: undefined, creado_por: uid() }));
            cargar(true).then(pintarTodo, function () { });
        }
        mostrarHecho(resultado);
        pintarPendientes();
    }

    function mostrarHecho(res) {
        $('#inf-form').hidden = true;
        var h = $('#inf-hecho');
        h.hidden = false;
        h.querySelector('h2').textContent = res.enLinea ? 'Reporte guardado' : 'Guardado en este equipo';
        h.querySelector('p').innerHTML = res.enLinea
            ? 'Folio <strong>' + esc(res.folio) + '</strong>. Ya aparece en Reportes y en el seguimiento de la persona.'
            : 'No hay conexión. El reporte se enviará solo en cuanto vuelva, y ahí se le asigna el folio. No borres los datos del navegador mientras tanto.';
        h.focus();
    }

    function nuevoReporte() {
        $('#inf-hecho').hidden = true;
        $('#inf-form').hidden = false;
        limpiarFormulario();
        window.scrollTo(0, 0);
    }

    // ── Reportes ─────────────────────────────────────────────────────────────
    function filtrados() {
        var t = normal(filtro.texto);
        var tiaT = limpiarTia(filtro.texto);
        var persona = filtro.persona;
        var conPendientes = pendientes().map(function (p) {
            return Object.assign({}, p.registro, { folio: '', pendiente: true, error: p.error, firma_oficial: undefined, firma_infractor: undefined });
        });
        return conPendientes.concat(lista).filter(function (r) {
            if (!filtro.anuladas && r.anulada_en) return false;
            if (filtro.desde && r.fecha < filtro.desde) return false;
            if (filtro.hasta && r.fecha > filtro.hasta) return false;
            if (filtro.concepto && (r.conceptos || []).indexOf(Number(filtro.concepto)) === -1) return false;
            if (persona && persona.ids.indexOf(r.id) === -1) return false;
            if (t) {
                var texto = normal([r.folio, r.infractor, r.empresa, r.lugar, r.infraccion, r.oficial, r.superior].join(' '));
                if (texto.indexOf(t) === -1 && (!r.tia || !P.claveTia(tiaT) || P.claveTia(r.tia).indexOf(P.claveTia(tiaT)) === -1)) return false;
            }
            return true;
        });
    }

    function chipsConceptos(r, max) {
        var c = r.conceptos || [];
        var html = c.slice(0, max).map(function (n) {
            return '<span class="inf-chip">' + n + ' · ' + esc(POR_NUMERO[n] ? POR_NUMERO[n].corto : '') + '</span>';
        }).join('');
        if (c.length > max) html += '<span class="inf-chip inf-chip-mas">+' + (c.length - max) + '</span>';
        return html;
    }

    function estados(r) {
        var e = [];
        if (r.pendiente) e.push('<span class="inf-estado pendiente">' + (r.error ? 'No se pudo enviar' : 'Pendiente de enviar') + '</span>');
        if (r.anulada_en) e.push('<span class="inf-estado anulada">Anulado</span>');
        else if (r.firmante === 'nadie') e.push('<span class="inf-estado falta">Falta firma del superior</span>');
        return e.join('');
    }

    function pintarReportes() {
        var caja = $('#inf-lista');
        if (!caja) return;
        var chip = $('#inf-f-persona');
        chip.hidden = !filtro.persona;
        if (filtro.persona) chip.querySelector('span').textContent = filtro.persona.nombre + (filtro.persona.tia ? ' · TIA ' + filtro.persona.tia : '');
        if (!cargada && errorCarga) {
            caja.innerHTML = '<p class="inf-vacio">' + esc(errorCarga) + ' <button type="button" class="inf-enlace" data-recargar>Intentar de nuevo</button></p>';
            $('#inf-cuenta').textContent = '';
            return;
        }
        if (!cargada) { caja.innerHTML = '<p class="inf-vacio">Cargando reportes…</p>'; return; }
        var l = filtrados();
        $('#inf-cuenta').textContent = plural(l.length, 'reporte', 'reportes');
        $('#inf-exportar').disabled = !l.length;
        if (!l.length) {
            caja.innerHTML = '<p class="inf-vacio">' + (lista.length || pendientes().length ? 'Ningún reporte coincide con la búsqueda.' : 'Todavía no hay reportes de infracción.') + '</p>';
            return;
        }
        caja.innerHTML = l.slice(0, mostrar).map(function (r) {
            return '<button type="button" class="inf-tarjeta' + (r.anulada_en ? ' es-anulada' : '') + '" data-abrir="' + esc(r.id) + '">' +
                '<span class="inf-t-cab"><strong>' + esc(r.folio || 'Sin folio aún') + '</strong><span>' + fechaCorta(r.fecha) + ' · ' + horaCorta(r.hora) + '</span></span>' +
                '<span class="inf-t-nombre">' + esc(r.infractor) + (r.tia ? ' <small>TIA ' + esc(r.tia) + '</small>' : '') + '</span>' +
                '<span class="inf-t-linea">' + esc(r.empresa) + ' · ' + esc(r.lugar) + '</span>' +
                '<span class="inf-chips">' + chipsConceptos(r, 3) + estados(r) + '</span>' +
                '</button>';
        }).join('') + (l.length > mostrar ? '<button type="button" class="inf-secundario inf-mas" data-mas>Mostrar ' + Math.min(POR_PAGINA, l.length - mostrar) + ' más</button>' : '');
    }

    function exportar() {
        var l = filtrados();
        var cab = ['Folio', 'Fecha', 'Hora', 'No. TIA', 'Infractor', 'Empresa o dependencia', 'Lugar', 'Infracción', 'Conceptos', 'Oficial de operación', 'Firma', 'Superior jerárquico', 'Observaciones', 'Estado', 'Motivo de anulación', 'Capturado'];
        var filas = l.map(function (r) {
            return [r.folio || 'Pendiente de enviar', fechaCorta(r.fecha), horaCorta(r.hora), r.tia || '', r.infractor, r.empresa, r.lugar, r.infraccion || '',
                (r.conceptos || []).map(function (n) { return n + '. ' + (POR_NUMERO[n] ? POR_NUMERO[n].corto : ''); }).join('; '),
                r.oficial, FIRMANTE[r.firmante] || '', r.superior || '', r.observaciones || '',
                r.anulada_en ? 'Anulado' : (r.pendiente ? 'Pendiente de enviar' : 'Vigente'), r.motivo_anulacion || '', fechaHora(r.creado_en)];
        });
        var csv = '\uFEFF' + [cab].concat(filas).map(function (f) {
            return f.map(function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }).join(',');
        }).join('\r\n');
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
        a.download = 'infracciones_' + hoyISO().replace(/-/g, '') + '.csv';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    }

    // ── Seguimiento ──────────────────────────────────────────────────────────
    function enPeriodo(l) {
        if (periodo === 'todo') return l;
        var d = new Date();
        var desde = periodo === 'anio' ? d.getFullYear() + '-01-01'
            : new Date(d.getFullYear() - 1, d.getMonth(), d.getDate() + 1).toISOString().slice(0, 10);
        return l.filter(function (r) { return r.fecha >= desde; });
    }

    function barras(pares, total) {
        if (!pares.length) return '<p class="inf-vacio">Sin datos en este periodo.</p>';
        var max = pares[0][1];
        return '<ol class="inf-barras">' + pares.map(function (p) {
            return '<li><span class="inf-b-texto">' + p[0] + '</span><span class="inf-b-num">' + p[1] + '</span>' +
                '<span class="inf-b-pista" aria-hidden="true"><span style="width:' + Math.max(3, Math.round(p[1] / max * 100)) + '%"></span></span></li>';
        }).join('') + '</ol>';
    }

    function pintarSeguimiento() {
        var caja = $('#inf-seguimiento');
        if (!caja) return;
        if (!cargada) {
            caja.innerHTML = '<p class="inf-vacio">' + (errorCarga ? esc(errorCarga) + ' <button type="button" class="inf-enlace" data-recargar>Intentar de nuevo</button>' : 'Cargando…') + '</p>';
            return;
        }
        var l = enPeriodo(vigentes());
        var grupos = agrupar(l);
        var mes = hoyISO().slice(0, 7);
        var reincidentes = grupos.filter(function (g) { return g.reportes.length >= 2; }).length;

        var porConcepto = {}, porEmpresa = {}, nombreEmpresa = {};
        l.forEach(function (r) {
            (r.conceptos || []).forEach(function (c) { porConcepto[c] = (porConcepto[c] || 0) + 1; });
            var k = normal(r.empresa);
            porEmpresa[k] = (porEmpresa[k] || 0) + 1;
            nombreEmpresa[k] = nombreEmpresa[k] || r.empresa;
        });
        var conceptos = Object.keys(porConcepto).map(function (c) { return [esc(c + '. ' + POR_NUMERO[c].corto), porConcepto[c]]; })
            .sort(function (a, b) { return b[1] - a[1]; }).slice(0, 8);
        var empresas = Object.keys(porEmpresa).map(function (k) { return [esc(nombreEmpresa[k]), porEmpresa[k]]; })
            .sort(function (a, b) { return b[1] - a[1]; }).slice(0, 8);

        var buscar = normal($('#inf-s-buscar') ? $('#inf-s-buscar').value : '');
        var personas = grupos.filter(function (g) {
            return !buscar || normal(g.nombre + ' ' + g.tias.join(' ') + ' ' + g.empresa).indexOf(buscar) !== -1;
        }).sort(function (a, b) { return b.reportes.length - a.reportes.length || b.ultima.localeCompare(a.ultima); });

        $('#inf-s-resumen').innerHTML = [
            ['Reportes en el periodo', l.length],
            ['Este mes', vigentes().filter(function (r) { return r.fecha.slice(0, 7) === mes; }).length],
            ['Personas con reportes', grupos.length],
            ['Con 2 o más reportes', reincidentes]
        ].map(function (x) { return '<div class="inf-dato"><strong>' + x[1] + '</strong><span>' + x[0] + '</span></div>'; }).join('');
        $('#inf-s-conceptos').innerHTML = barras(conceptos);
        $('#inf-s-empresas').innerHTML = barras(empresas);
        $('#inf-s-cuenta').textContent = plural(personas.length, 'persona', 'personas');
        $('#inf-personas').innerHTML = personas.length ? personas.slice(0, 200).map(function (g) {
            var n = g.reportes.length;
            var otras = g.tias.filter(function (t) { return t !== g.tia; });
            var par = P.parecida(g, grupos);
            var nivel = n >= 3 ? 'alto' : (n === 2 ? 'medio' : '');
            return '<button type="button" class="inf-persona" data-persona="' + esc(g.clave) + '">' +
                '<span class="inf-p-cuenta ' + nivel + '" aria-label="' + plural(n, 'reporte', 'reportes') + '">' + n + '</span>' +
                '<span class="inf-p-datos"><strong>' + esc(g.nombre) + '</strong>' +
                '<span>' + (g.tia ? 'TIA ' + esc(g.tia) + ' · ' : 'Sin TIA · ') + esc(g.empresa) + '</span>' +
                '<span class="inf-p-conceptos">' + g.conceptos.slice(0, 2).map(function (c) { return esc(POR_NUMERO[c].corto); }).join(' · ') + '</span>' +
                (otras.length ? '<span class="inf-p-nota">TIA también escrita como ' + esc(otras.join(', ')) + '</span>' : '') +
                (par ? '<span class="inf-p-nota">Revisa si es la misma que ' + esc(par.nombre) + (par.tia ? ', TIA ' + esc(par.tia) : ', sin TIA') + '</span>' : '') + '</span>' +
                '<span class="inf-p-ultima">Último<br>' + fechaCorta(g.ultima) + '</span>' +
                '</button>';
        }).join('') : '<p class="inf-vacio">' + (buscar ? 'Nadie coincide con la búsqueda.' : 'Sin reportes en este periodo.') + '</p>';
    }

    function verPersona(clave) {
        var g = agrupar(enPeriodo(vigentes())).filter(function (x) { return x.clave === clave; })[0];
        if (!g) return;
        filtro = { texto: '', desde: '', hasta: '', concepto: '', anuladas: false, persona: { nombre: g.nombre, tia: g.tia, ids: g.reportes.map(function (r) { return r.id; }) } };
        ['#inf-f-texto', '#inf-f-desde', '#inf-f-hasta', '#inf-f-concepto'].forEach(function (q) { $(q).value = ''; });
        $('#inf-f-anuladas').checked = false;
        mostrar = POR_PAGINA;
        cambiarVista('reportes');
    }

    // ── Detalle ──────────────────────────────────────────────────────────────
    var dlg = document.getElementById('inf-detalle');

    function buscarReporte(id) {
        for (var i = 0; i < lista.length; i++) if (lista[i].id === id) return lista[i];
        var p = pendientes().filter(function (x) { return x.registro.id === id; })[0];
        return p ? Object.assign({}, p.registro, { folio: '', pendiente: true, error: p.error }) : null;
    }

    async function conFirmas(r) {
        if (r.firma_oficial) return r;
        if (r.pendiente) return r;
        var x = await db().from('infracciones').select('firma_oficial,firma_infractor').eq('id', r.id).single();
        if (x.error) throw x.error;
        r.firma_oficial = x.data.firma_oficial;
        r.firma_infractor = x.data.firma_infractor;
        return r;
    }

    async function conFotos(r) {
        if (!r.fotos) r.fotos = await F.de(r.id);
        return r.fotos;
    }

    function fila(nombre, valor) {
        return valor ? '<div><dt>' + nombre + '</dt><dd>' + valor + '</dd></div>' : '';
    }

    function abrirDetalle(id) {
        var r = buscarReporte(id);
        if (!r) return;
        abierto = r;
        var g = !r.pendiente && !r.anulada_en ? personaDe(r) : null;
        dlg.querySelector('#inf-d-titulo').textContent = r.folio || 'Reporte sin folio aún';
        dlg.querySelector('#inf-d-cuerpo').innerHTML =
            (r.anulada_en ? '<p class="inf-aviso con-error"><strong>Anulado el ' + fechaHora(r.anulada_en) + '.</strong> Motivo: ' + esc(r.motivo_anulacion) + '</p>' : '') +
            (r.pendiente ? '<p class="inf-aviso">' + (r.error ? 'No se pudo enviar: ' + esc(r.error) : 'Guardado en este equipo; se enviará al volver la conexión.') + '</p>' : '') +
            (g && g.reportes.length > 1 ? '<p class="inf-aviso">Esta persona tiene <strong>' + g.reportes.length + ' reportes</strong> vigentes. <button type="button" class="inf-enlace" data-ver-persona="' + esc(g.clave) + '">Ver todos</button></p>' : '') +
            '<dl class="inf-datos">' +
            fila('Fecha y hora', fechaCorta(r.fecha) + ' · ' + horaCorta(r.hora)) +
            fila('No. TIA', esc(r.tia || 'Sin TIA')) +
            fila('Infractor', esc(r.infractor)) +
            fila('Empresa o dependencia', esc(r.empresa)) +
            fila('Lugar', esc(r.lugar)) +
            fila('Infracción', esc(r.infraccion)) +
            fila('Oficial de operación', esc(r.oficial)) +
            fila('Firma', esc(FIRMANTE[r.firmante]) + (r.superior ? ': ' + esc(r.superior) : '')) +
            fila('Observaciones', esc(r.observaciones)) +
            fila('Capturado', fechaHora(r.creado_en)) +
            '</dl>' +
            '<h3 class="inf-subtitulo">Concepto de sanción</h3><ul class="inf-lista-conceptos">' +
            (r.conceptos || []).map(function (n) { return '<li><span class="inf-num">' + n + '</span>' + esc(POR_NUMERO[n].texto) + '</li>'; }).join('') + '</ul>' +
            '<div id="inf-d-fotos"></div>' +
            '<div class="inf-firmas-ver"><figure><div class="inf-firma-img" data-img="oficial">Cargando firma…</div><figcaption>Oficial de Operación<br><strong>' + esc(r.oficial) + '</strong></figcaption></figure>' +
            '<figure><div class="inf-firma-img" data-img="infractor">' + (r.firmante === 'nadie' ? 'Se negó a firmar' : 'Cargando firma…') + '</div><figcaption>' +
            (r.firmante === 'superior' ? 'Superior jerárquico<br><strong>' + esc(r.superior) + '</strong>' : 'Infractor<br><strong>' + esc(r.infractor) + '</strong>') + '</figcaption></figure></div>';

        dlg.querySelector('[data-firmar-superior]').hidden = !(permisos.editar && r.firmante === 'nadie' && !r.anulada_en && !r.pendiente);
        dlg.querySelector('[data-anular]').hidden = !(permisos.admin && !r.anulada_en && !r.pendiente);
        dlg.querySelector('#inf-d-accion').hidden = true;
        if (!dlg.open) dlg.showModal();
        dlg.scrollTop = 0;
        pintarFotos(r);

        conFirmas(r).then(function () {
            if (abierto !== r) return;
            [['oficial', r.firma_oficial], ['infractor', r.firma_infractor]].forEach(function (x) {
                var el = dlg.querySelector('[data-img="' + x[0] + '"]');
                if (el && x[1]) el.innerHTML = '<img alt="Firma" src="' + esc(x[1]) + '">';
            });
        }, function () {
            dlg.querySelectorAll('.inf-firma-img').forEach(function (el) { if (/Cargando/.test(el.textContent)) el.textContent = 'Sin conexión para ver la firma'; });
        });
    }

    function pintarFotos(r) {
        conFotos(r).then(function (fotos) {
            if (abierto !== r) return;
            var hay = F.TIPOS.filter(function (t) { return fotos[t[0]]; });
            if (!hay.length) return;
            dlg.querySelector('#inf-d-fotos').innerHTML = '<h3 class="inf-subtitulo">Fotografías</h3><div class="inf-fotos-ver">' + hay.map(function (t) {
                return '<figure><div class="inf-foto-marco"><button type="button" class="inf-foto-ver" data-ampliar="' + t[0] + '" aria-label="Ampliar: ' + t[1] + '">' +
                    '<img alt="' + t[1] + '" src="' + esc(fotos[t[0]]) + '"></button></div><figcaption>' + t[1] + '</figcaption></figure>';
            }).join('') + '</div>';
        }, function (e) {
            if (abierto !== r) return;
            dlg.querySelector('#inf-d-fotos').innerHTML = '<p class="inf-vacio">' + (sinRed(e) ? 'Sin conexión para ver las fotos.' : 'No se pudieron cargar las fotos.') + '</p>';
        });
    }

    function accionDetalle(tipo) {
        var caja = dlg.querySelector('#inf-d-accion');
        caja.hidden = false;
        caja.dataset.tipo = tipo;
        if (tipo === 'anular') {
            caja.innerHTML = '<h3 class="inf-subtitulo">Anular el reporte</h3>' +
                '<p>El reporte se conserva, pero deja de contar en el seguimiento. Escribe por qué se anula.</p>' +
                '<label for="inf-motivo">Motivo</label><textarea id="inf-motivo" maxlength="300" rows="3"></textarea>' +
                '<p class="inf-error-linea" hidden></p>' +
                '<div class="inf-botones"><button type="button" class="inf-peligro" data-confirmar>Anular reporte</button><button type="button" class="inf-secundario" data-cancelar>Cancelar</button></div>';
        } else {
            caja.innerHTML = '<h3 class="inf-subtitulo">Firma del superior jerárquico</h3>' +
                '<p>Firma en nombre del infractor, que se negó a firmar.</p>' +
                '<label for="inf-d-superior">Nombre del superior jerárquico</label><input type="text" id="inf-d-superior" maxlength="120" autocomplete="off">' +
                '<div class="inf-firma"><span class="inf-firma-titulo">Firma</span><canvas data-firma="detalle" aria-label="Recuadro para firmar"></canvas>' +
                '<button type="button" class="inf-enlace" data-borrar-firma>Borrar firma</button></div>' +
                '<p class="inf-error-linea" hidden></p>' +
                '<div class="inf-botones"><button type="button" class="inf-principal" data-confirmar>Guardar firma</button><button type="button" class="inf-secundario" data-cancelar>Cancelar</button></div>';
            delete pads.detalle;
            prepararPad('detalle');
        }
        caja.scrollIntoView({ block: 'nearest' });
        var primero = caja.querySelector('textarea, input');
        if (primero) primero.focus();
    }

    async function confirmarAccion() {
        var caja = dlg.querySelector('#inf-d-accion');
        var error = caja.querySelector('.inf-error-linea');
        var btn = caja.querySelector('[data-confirmar]');
        var r = abierto;
        var res;
        error.hidden = true;
        if (caja.dataset.tipo === 'anular') {
            var motivo = caja.querySelector('#inf-motivo').value.trim();
            if (motivo.length < 3) { error.hidden = false; error.textContent = 'Escribe el motivo.'; return; }
            btn.disabled = true;
            res = await db().rpc('mhr_infraccion_anular', { p_id: r.id, p_motivo: motivo }).then(null, function (e) { return { error: e }; });
        } else {
            var superior = caja.querySelector('#inf-d-superior').value.trim();
            if (superior.length < 2) { error.hidden = false; error.textContent = 'Escribe el nombre del superior.'; return; }
            if (pads.detalle.vacio()) { error.hidden = false; error.textContent = 'Falta la firma.'; return; }
            btn.disabled = true;
            res = await db().rpc('mhr_infraccion_firma_superior', { p_id: r.id, p_superior: superior, p_firma: pads.detalle.imagen() }).then(null, function (e) { return { error: e }; });
        }
        btn.disabled = false;
        if (res.error) { error.hidden = false; error.textContent = sinRed(res.error) ? 'Sin conexión. Intenta de nuevo cuando vuelva.' : mensajeError(res.error); return; }
        await cargar(true).catch(function () { });
        pintarTodo();
        abrirDetalle(r.id);
    }

    async function descargarPdf(r) {
        if (!window.MHRInfraccionPdf) return alert('No se pudo preparar el PDF. Recarga la página con conexión.');
        try {
            await conFirmas(r);
            var fotos = await conFotos(r).catch(function () { return null; });
            await window.MHRInfraccionPdf.descargar(r, {
                conceptos: CONCEPTOS, formato: FORMATO, firmante: FIRMANTE,
                fotos: F.TIPOS.map(function (t) { return { titulo: t[1], imagen: fotos && fotos[t[0]] }; })
            });
            if (!fotos) window.mhr.toast('⚠️ El PDF salió sin las fotos: no se pudieron cargar.', 'warning');
        } catch (e) {
            alert(sinRed(e) ? 'Sin conexión: no se pudieron leer las firmas para el PDF.' : 'No se pudo crear el PDF: ' + mensajeError(e));
        }
    }

    // ── Vistas ───────────────────────────────────────────────────────────────
    function cambiarVista(v) {
        if (v === 'nuevo' && !permisos.editar) v = 'reportes';
        vista = v;
        $$('[data-inf-vista]').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.infVista === v)); });
        $$('[data-inf-panel]').forEach(function (p) { p.hidden = p.dataset.infPanel !== v; });
        if (v === 'nuevo') { Object.keys(pads).forEach(function (k) { pads[k].ajustar(); }); }
        pintarTodo();
    }

    function pintarTodo() {
        pintarEmpresas();
        if (vista === 'reportes') pintarReportes();
        if (vista === 'seguimiento') pintarSeguimiento();
        if (vista === 'nuevo') revisarAntecedentes();
    }

    var iniciado = false;
    function iniciar() {
        if (iniciado) return;
        iniciado = true;
        pintarConceptos();
        prepararPad('oficial');
        prepararPad('infractor');
        F.iniciar({ raiz: $('#inf-fotos'), uid: uid });

        var form = $('#inf-form');
        form.addEventListener('submit', guardar);
        form.addEventListener('input', function (e) {
            if (e.target.name === 'inf-concepto') contarConceptos();
            if (e.target.id === 'inf-buscar-concepto') filtrarConceptos();
            if (e.target.id === 'inf-tia' || e.target.id === 'inf-infractor') revisarAntecedentes();
            revalidar();
            guardarBorrador();
        });
        form.addEventListener('change', function (e) {
            if (e.target.name === 'inf-firmante') alCambiarFirmante();
            if (e.target.id === 'inf-tia' || e.target.id === 'inf-infractor') revisarAntecedentes();
            if (e.target.name === 'inf-concepto') contarConceptos();
            revalidar();
            guardarBorrador();
        });
        $('#inf-limpiar').addEventListener('click', function () {
            if (confirm('¿Borrar todo lo capturado en este reporte?')) limpiarFormulario();
        });

        seccion.addEventListener('click', function (e) {
            var b = e.target.closest('button');
            if (!b) return;
            if (b.dataset.infVista) return cambiarVista(b.dataset.infVista);
            if (b.dataset.abrir) return abrirDetalle(b.dataset.abrir);
            if (b.dataset.persona) return verPersona(b.dataset.persona);
            if (b.dataset.esPersona) return elegirPersona(b.dataset.esPersona);
            if (b.hasAttribute('data-otra-persona')) return descartarSugerencias();
            if (b.hasAttribute('data-mas')) { mostrar += POR_PAGINA; return pintarReportes(); }
            if (b.hasAttribute('data-recargar')) { cargar(true).then(pintarTodo, pintarTodo); return pintarTodo(); }
            if (b.hasAttribute('data-reintentar')) return enviarPendientes();
            if (b.hasAttribute('data-nuevo')) return nuevoReporte();
            if (b.hasAttribute('data-ver-reportes')) { nuevoReporte(); return cambiarVista('reportes'); }
            if (b.hasAttribute('data-pdf-ultimo')) return ultimoGuardado && descargarPdf(ultimoGuardado);
            if (b.hasAttribute('data-quitar-persona')) { filtro.persona = null; return pintarReportes(); }
            if (b.dataset.ir) {
                var el = document.getElementById(b.dataset.ir);
                if (el) { el.scrollIntoView({ block: 'center' }); if (el.focus) el.focus({ preventScroll: true }); }
                return;
            }
        });

        $('#inf-filtros').addEventListener('input', function () {
            filtro.texto = $('#inf-f-texto').value;
            filtro.desde = $('#inf-f-desde').value;
            filtro.hasta = $('#inf-f-hasta').value;
            filtro.concepto = $('#inf-f-concepto').value;
            filtro.anuladas = $('#inf-f-anuladas').checked;
            mostrar = POR_PAGINA;
            pintarReportes();
        });
        $('#inf-filtros').addEventListener('submit', function (e) { e.preventDefault(); });
        $('#inf-exportar').addEventListener('click', exportar);
        $('#inf-s-periodo').addEventListener('change', function () { periodo = this.value; pintarSeguimiento(); });
        $('#inf-s-buscar').addEventListener('input', pintarSeguimiento);

        dlg.addEventListener('click', function (e) {
            if (e.target === dlg) return dlg.close();
            var b = e.target.closest('button');
            if (!b) return;
            if (b.hasAttribute('data-cerrar')) return dlg.close();
            if (b.dataset.ampliar) return F.ampliar(abierto.fotos[b.dataset.ampliar], b.querySelector('img').alt);
            if (b.hasAttribute('data-pdf')) return abierto && descargarPdf(abierto);
            if (b.hasAttribute('data-anular')) return accionDetalle('anular');
            if (b.hasAttribute('data-firmar-superior')) return accionDetalle('firma');
            if (b.hasAttribute('data-cancelar')) { dlg.querySelector('#inf-d-accion').hidden = true; return; }
            if (b.hasAttribute('data-confirmar')) return confirmarAccion();
            if (b.dataset.verPersona) { dlg.close(); return verPersona(b.dataset.verPersona); }
        });
        dlg.addEventListener('close', function () { abierto = null; });

        window.addEventListener('online', function () { setTimeout(enviarPendientes, 2000); });
        setInterval(enviarPendientes, 60000);
    }

    async function abrir() {
        iniciar();
        await leerPermisos();
        if (!permisos.ver) return;
        var nombre = await leerNombre();
        var guia = window.MHRTutorialInfracciones, listo;
        if (guia) guia.recuperar();
        var oficial = $('#inf-oficial');
        if (!oficial.value) oficial.value = nombre;
        if (!$('#inf-fecha').value) {
            if (!recuperarBorrador()) { $('#inf-fecha').value = hoyISO(); }
            if (!$('#inf-hora').value) $('#inf-hora').value = horaAhora();
            if (!oficial.value) oficial.value = nombre;
            contarConceptos();
            alCambiarFirmante();
            listo = F.recuperar();
        }
        cambiarVista(vista || (permisos.editar ? 'nuevo' : 'reportes'));
        if (guia && permisos.editar) Promise.resolve(listo).then(guia.ofrecer);
        contarFotos();
        enviarPendientes();
        cargar(true).then(pintarTodo, pintarTodo);
    }

    // Al iniciar sesión se envía lo que haya quedado pendiente
    window.addEventListener('mhr:sesion', function () { setTimeout(enviarPendientes, 3000); });
    if (uid()) setTimeout(enviarPendientes, 5000);

    // Para el tutorial (tutorial-infracciones-page.js)
    function vacio() {
        return $('#inf-hecho').hidden && !marcados().length && !$('#inf-fotos .con-foto') && firmante() === 'infractor' &&
            Object.keys(pads).every(function (k) { return pads[k].vacio(); }) &&
            ['inf-tia', 'inf-infractor', 'inf-empresa', 'inf-lugar', 'inf-infraccion', 'inf-observaciones'].every(function (id) { return !document.getElementById(id).value.trim(); });
    }

    window.MHRInfracciones = { vacio: vacio, limpiar: limpiarFormulario, practica: function (si) { practica = si; }, abrir: abrir, CONCEPTOS: CONCEPTOS, FORMATO: FORMATO, agrupar: agrupar };
})();
