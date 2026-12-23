/* ============================================================================
 * Mapa en vivo de camionetas e historial de recorridos (sólo administradores).
 *
 * En vivo: la base avisa cada cambio en `recorridos`; con cada aviso se piden
 * los puntos nuevos y la camioneta avanza por ellos. Si el aviso en vivo se
 * corta, se consulta cada 15 s.
 * Recorridos: lista por fechas y reproducción sobre el mapa. Después de 90 días
 * la base conserva la ruta resumida, que se reproduce igual.
 * Tabletas: las que registran solas la ruta (app de Android, tableta-page.js),
 * con su último estado. Se dan de alta desde la propia tableta.
 * ==========================================================================*/
(function () {
    'use strict';

    var Geo = window.MHRRecorridoGeo;
    var seccion = document.getElementById('mapa-vivo-section');
    if (!seccion || !Geo) return;

    var COLORES = ['#2563eb', '#c2410c', '#7c3aed', '#0f766e', '#be185d', '#a16207', '#0369a1', '#4d7c0f'];
    var GRIS = '#64748b';
    var SIN_SENAL_S = 75;
    var TABLETA_SIN_SENAL_S = 180;     // envía su estado cada minuto
    var SESION_MS = 12 * 3600 * 1000;  // igual que mhr_tableta_enviar
    var ANIMACION_MS = 4500;
    var RASTRO_S = 600;

    var mapa, capaPistas, capaCamiones, capaHistoria, capaTabletas;
    var ejes = [], tramos = {}, camionetas = [], tabletas = [], nombres = {};
    var vista = 'vivo';
    var viva = {};            // id de recorrido → estado en pantalla
    var elegida = null;
    var canal = null, conectado = false, ultimoRepaso = 0;
    var desfase = 0;          // hora de la base menos hora de este equipo, en s
    var hist = { lista: [], actual: null, puntos: [], s: 0, corre: false };

    function $(q) { return seccion.querySelector(q); }
    function esc(t) {
        var d = document.createElement('div');
        d.textContent = t == null ? '' : t;
        return d.innerHTML.replace(/"/g, '&quot;');
    }
    function db() { return window.supabaseClient; }
    function dos(n) { return String(n).padStart(2, '0'); }
    function hora(ms) { var d = new Date(ms); return dos(d.getHours()) + ':' + dos(d.getMinutes()); }
    function dia(d) { return d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate()); }
    function fechaLarga(d) { return d.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); }
    function ahora() { return Date.now() + desfase * 1000; }
    function minutos(s) {
        var m = Math.max(1, Math.round(s / 60));
        return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
    }
    function color(nombre) {
        var lista = tabletas.map(function (t) { return t.nombre; }).concat(camionetas.map(function (c) { return c.nombre; }));
        var i = lista.indexOf(nombre);
        return COLORES[(i < 0 ? 7 : i) % COLORES.length];
    }
    // "Camioneta 3" → "3"; "Halcón" → "Hal"
    function corto(nombre) { var m = String(nombre).match(/\d+/); return m ? m[0] : String(nombre).slice(0, 3); }
    function visible() { return seccion.classList.contains('active') && !document.hidden; }
    function lanzar(res) { if (res.error) throw res.error; return res.data; }

    // ── Mapa ─────────────────────────────────────────────────────────────────
    function crearMapa() {
        if (mapa) return;
        mapa = window.L.map($('#mv-mapa'), { zoomSnap: 0.25, zoomControl: false });
        window.L.control.zoom({ position: 'topright' }).addTo(mapa);
        window.L.tileLayer('https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
            attribution: '&copy; Google Maps', subdomains: ['0', '1', '2', '3'], maxZoom: 21
        }).addTo(mapa);
        capaPistas = window.L.layerGroup().addTo(mapa);
        capaHistoria = window.L.layerGroup().addTo(mapa);
        capaTabletas = window.L.layerGroup().addTo(mapa);
        capaCamiones = window.L.layerGroup().addTo(mapa);
        mapa.on('dragstart', function () { seguir(false); });
        encuadrar();
        new ResizeObserver(function () { mapa.invalidateSize(); }).observe($('#mv-mapa'));
    }

    function encuadrar() {
        var p = [];
        ejes.forEach(function (e) { p.push(Geo.tramo(e, 0)[0], Geo.tramo(e, e.n - 1)[1]); });
        mapa.fitBounds(p.length ? p : [[19.7258, -99.0397], [19.7607, -98.9906]], { padding: [24, 24] });
    }

    function dibujarPistas() {
        capaPistas.clearLayers();
        tramos = {};
        ejes.forEach(function (e) {
            if (!e.revisar) return;
            tramos[e.nombre] = [];
            for (var i = 0; i < e.n; i++) {
                tramos[e.nombre].push(window.L.polyline(Geo.tramo(e, i), {
                    color: '#ffffff', opacity: 0.35, weight: 9, lineCap: 'butt', interactive: false
                }).addTo(capaPistas));
            }
        });
    }

    function pintarPistas(cob) {
        Object.keys(tramos).forEach(function (n) {
            tramos[n].forEach(function (l, i) {
                var si = !!cob[n][i];
                if (l.revisado === si) return;
                l.revisado = si;
                l.setStyle(si ? { color: '#22c55e', opacity: 0.75 } : { color: '#ffffff', opacity: 0.35 });
            });
        });
    }

    function icono(nombre, tinte, rumbo, latiendo) {
        return window.L.divIcon({
            className: 'mv-camion', iconSize: [44, 44], iconAnchor: [22, 22],
            html: '<svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">' +
                (latiendo ? '<circle class="mv-halo" cx="22" cy="22" r="21" fill="' + tinte + '"/>' : '') +
                '<g class="mv-giro" transform="rotate(' + rumbo + ' 22 22)">' +
                '<path d="M22 3l6 8H16z" fill="' + tinte + '" stroke="#fff" stroke-width="1.5"/>' +
                '<rect x="14.5" y="11" width="15" height="26" rx="4" fill="' + tinte + '" stroke="#fff" stroke-width="2"/>' +
                '<rect x="17" y="15.5" width="10" height="5" rx="1.5" fill="#fff"/>' +
                '<rect x="17" y="24" width="10" height="10" rx="1" fill="#fff" opacity=".35"/></g></svg>' +
                '<span class="mv-etiqueta">' + esc(corto(nombre)) + '</span>'
        });
    }

    function girar(marca, rumbo) {
        var g = marca.getElement() && marca.getElement().querySelector('.mv-giro');
        if (g) g.setAttribute('transform', 'rotate(' + rumbo + ' 22 22)');
    }

    /** Separa los puntos en líneas continuas y huecos sin señal. */
    function lineas(puntos) {
        var continuas = [], huecos = [], actual = [], ant = null;
        puntos.forEach(function (p) {
            var c = [p.lat, p.lng];
            if (p.hueco && ant) { huecos.push([[ant.lat, ant.lng], c]); continuas.push(actual); actual = []; }
            actual.push(c);
            ant = p;
        });
        continuas.push(actual);
        return { continuas: continuas.filter(function (l) { return l.length > 1; }), huecos: huecos };
    }

    function dibujarRuta(capa, puntos, tinte) {
        var l = lineas(puntos);
        window.L.polyline(l.continuas, { color: '#fff', weight: 6, opacity: 0.6, interactive: false }).addTo(capa);
        window.L.polyline(l.continuas, { color: tinte, weight: 3.5, interactive: false }).addTo(capa);
        window.L.polyline(l.huecos, { color: '#fff', weight: 2.5, dashArray: '3 8', interactive: false }).addTo(capa);
    }

    // ── En vivo ──────────────────────────────────────────────────────────────
    function estado(v) {
        if (v.rec.fin) return { texto: 'Terminó ' + hora(Date.parse(v.rec.fin)), clase: 'fin' };
        if (!v.rec.lat) return { texto: 'Buscando GPS', clase: 'mal' };
        var s = (ahora() - Date.parse(v.rec.ultima_senal)) / 1000;
        if (s > SIN_SENAL_S) return { texto: 'Sin señal', clase: 'mal', hace: s };
        return v.rec.velocidad < Geo.QUIETO_MS ? { texto: 'Detenida', clase: 'quieta' } : { texto: 'En movimiento', clase: 'bien' };
    }

    function agregarPuntos(v, nuevos) {
        nuevos.forEach(function (p) {
            var a = v.puntos[v.puntos.length - 1];
            if (a && !p.hueco) {
                v.metros += Geo.distancia(a, p);
                Geo.marcar(v.cob, ejes, a, p);
            }
            var t = Date.parse(v.rec.inicio) + p.s * 1000;
            if (p.hueco && a) v.avisos.push({ t: t, x: 'volvió a tener señal tras ' + minutos(p.s - a.s) });
            var pista = Geo.pistaDe(p, ejes);
            // Dos puntos seguidos, para no avisar por una lectura en la orilla
            if (pista !== v.pista && pista === v.pistaPrevia) {
                v.avisos.push({ t: t, x: pista ? 'entró a pista ' + pista : 'salió de pista ' + v.pista });
                v.pista = pista;
            }
            v.pistaPrevia = pista;
            v.puntos.push(p);
        });
    }

    async function traer(rec) {
        var v = viva[rec.id];
        if (!v) {
            v = viva[rec.id] = {
                rec: rec, puntos: [], metros: 0, cob: Geo.coberturaVacia(ejes), pista: null, pistaPrevia: null,
                avisos: [{ t: Date.parse(rec.inicio), x: 'inició recorrido' }]
            };
        }
        v.rec = rec;
        if (rec.fin && !v.cerrado) {
            v.cerrado = true;
            v.avisos.push({ t: Date.parse(rec.fin), x: 'finalizó recorrido' });
        }
        if (v.pidiendo) { v.otra = true; return; }
        v.pidiendo = true;
        try {
            var ult = v.puntos[v.puntos.length - 1];
            var d = lanzar(await db().rpc('mhr_recorrido_traza',
                ult ? { p_id: rec.id, p_desde: ult.s + 0.05 } : { p_id: rec.id }));
            desfase = d.ahora - Date.now() / 1000;
            var nuevos = Geo.leerPuntos(d.puntos, false, ult);
            agregarPuntos(v, nuevos);
            colocar(v, ult ? nuevos : []);
        } finally {
            v.pidiendo = false;
            if (v.otra) { v.otra = false; traer(v.rec).then(pintarVivo).catch(avisarFalla); }
        }
    }

    function colocar(v, nuevos) {
        var u = v.puntos[v.puntos.length - 1];
        if (!u || v.rec.fin) { quitarMarca(v); return; }
        if (!v.marca) {
            v.linea = window.L.layerGroup().addTo(capaCamiones);
            v.punta = window.L.polyline([], { color: color(v.rec.camioneta), weight: 3.5, interactive: false }).addTo(capaCamiones);
            v.marca = window.L.marker([u.lat, u.lng], { title: v.rec.camioneta + ', ' + v.rec.oficial }).addTo(capaCamiones);
            v.marca.on('click', function () { elegir(v.rec.id); });
            v.pos = u;
            v.giro = v.rec.rumbo || 0;
        }
        // Si llegan muchos puntos juntos (volvió la señal) no se animan
        v.anim = nuevos.length && nuevos.length < 40 ? { p: [v.pos].concat(nuevos), t: performance.now() } : null;
        if (!v.anim) v.pos = u;
        rastro(v);
        if (!v.cuadro) avanzar(v);
    }

    function quitarMarca(v) {
        if (!v.marca) return;
        [v.marca, v.linea, v.punta].forEach(function (c) { capaCamiones.removeLayer(c); });
        v.marca = v.linea = v.punta = v.anim = v.aspecto = null;
    }

    /** Rastro ya recorrido: los últimos 10 minutos, o completo si está elegida. */
    function rastro(v) {
        if (!v.linea) return;
        v.linea.clearLayers();
        var hechos = v.puntos.slice(0, v.puntos.length - (v.anim ? v.anim.p.length - 1 : 0));
        if (elegida !== v.rec.id && hechos.length) {
            var desde = hechos[hechos.length - 1].s - RASTRO_S;
            hechos = hechos.filter(function (p) { return p.s >= desde; });
        }
        dibujarRuta(v.linea, hechos, color(v.rec.camioneta));
    }

    /** Mueve la camioneta por los puntos recibidos, en vez de saltar. */
    function avanzar(v) {
        v.cuadro = null;
        if (!v.marca) return;
        if (v.anim) {
            var a = v.anim, n = a.p.length - 1;
            var f = Math.min(1, (performance.now() - a.t) / ANIMACION_MS) * n;
            var i = Math.min(n - 1, Math.floor(f)), r = f - i;
            var de = a.p[i], al = a.p[i + 1];
            v.pos = { lat: de.lat + (al.lat - de.lat) * r, lng: de.lng + (al.lng - de.lng) * r, s: al.s };
            if (al.kmh >= 3 && Geo.distancia(de, al) > 3) v.giro += Geo.giro(v.giro, Geo.rumboEntre(de, al)) * 0.15;
            v.punta.setLatLngs(a.p.slice(0, i + 1).map(function (p) { return [p.lat, p.lng]; }).concat([[v.pos.lat, v.pos.lng]]));
            if (f >= n) { v.anim = null; rastro(v); v.punta.setLatLngs([]); }
            else v.cuadro = requestAnimationFrame(function () { avanzar(v); });
        }
        v.marca.setLatLng([v.pos.lat, v.pos.lng]);
        aspecto(v);
        girar(v.marca, v.giro.toFixed(0));
        if (elegida === v.rec.id && v.sigue && vista === 'vivo') mapa.panTo([v.pos.lat, v.pos.lng], { animate: false });
    }

    function aspecto(v) {
        if (!v.marca) return;
        var e = estado(v), tinte = e.clase === 'mal' ? GRIS : color(v.rec.camioneta);
        if (v.aspecto === e.clase + tinte) return;
        v.aspecto = e.clase + tinte;
        v.marca.setIcon(icono(v.rec.camioneta, tinte, v.giro.toFixed(0), e.clase === 'bien'));
    }

    function seguir(si) { if (elegida && viva[elegida]) viva[elegida].sigue = si; }

    function elegir(id) {
        var previa = viva[elegida];
        elegida = elegida === id ? null : id;
        if (previa) rastro(previa);
        var v = viva[elegida];
        if (v) {
            rastro(v);
            seguir(true);
            if (v.marca) mapa.setView([v.pos.lat, v.pos.lng], Math.max(mapa.getZoom(), 15.5));
            if (window.innerWidth <= 780) $('#mv-mapa').scrollIntoView({ block: 'nearest' });
        }
        pintarVivo();
    }

    function barraPista(nombre, pct) {
        return '<div class="mv-cob"><div><span>Pista ' + esc(nombre) + '</span><b>' + pct + '%</b></div>' +
            '<div class="mv-bar"><i style="width:' + pct + '%"></i></div></div>';
    }

    function tarjetaViva(v) {
        var e = estado(v);
        var pista = v.puntos.length && Geo.pistaDe(v.puntos[v.puntos.length - 1], ejes);
        var datos = [
            e.hace ? 'Última señal hace ' + minutos(e.hace) : e.clase === 'bien' ? Math.round(v.rec.velocidad * 3.6) + ' km/h' : '',
            pista ? 'Pista ' + pista : '', (v.metros / 1000).toFixed(1) + ' km', 'desde ' + hora(Date.parse(v.rec.inicio))
        ].filter(Boolean);
        return '<button type="button" class="mv-camioneta" data-id="' + esc(v.rec.id) + '" aria-pressed="' + (elegida === v.rec.id) + '">' +
            '<span class="mv-num" style="background:' + (e.clase === 'mal' ? GRIS : color(v.rec.camioneta)) + '">' + esc(corto(v.rec.camioneta)) + '</span>' +
            '<b>' + esc(v.rec.oficial) + '</b><span class="mv-estado ' + e.clase + '">' + e.texto + '</span>' +
            '<small>' + esc(datos.join(', ')) + '</small></button>';
    }

    function pintarVivo() {
        if (vista !== 'vivo' || !ejes.length) return;
        var todos = Object.keys(viva).map(function (k) { return viva[k]; })
            .sort(function (a, b) { return Date.parse(b.rec.inicio) - Date.parse(a.rec.inicio); });
        var campo = todos.filter(function (v) { return !v.rec.fin; });
        var idos = todos.filter(function (v) { return v.rec.fin; });

        var html = '<h2>En campo</h2>' + (campo.map(tarjetaViva).join('') ||
            '<p class="mv-vacio">No hay camionetas en recorrido. Aparecerán aquí en cuanto se mueva una tableta.</p>');

        var union = Geo.coberturaVacia(ejes);
        todos.forEach(function (v) {
            Object.keys(union).forEach(function (n) { v.cob[n].forEach(function (si, i) { if (si) union[n][i] = true; }); });
        });
        pintarPistas(union);
        html += '<h2>Pista revisada hoy</h2>' + Object.keys(union).map(function (n) { return barraPista(n, Geo.porcentaje(union[n])); }).join('');

        if (idos.length) {
            html += '<h2>Terminaron hoy</h2><ul class="mv-lista">' + idos.map(function (v) {
                return '<li><button type="button" class="mv-enlace" data-ver="' + esc(v.rec.id) + '">' +
                    hora(Date.parse(v.rec.inicio)) + ' a ' + hora(Date.parse(v.rec.fin)) +
                    '</button><span>' + esc(v.rec.camioneta + ', ' + v.rec.oficial) + '</span></li>';
            }).join('') + '</ul>';
        }

        var avisos = [];
        todos.forEach(function (v) {
            v.avisos.forEach(function (a) { avisos.push({ t: a.t, x: v.rec.camioneta + ' ' + a.x }); });
            if (!v.rec.fin && estado(v).hace) avisos.push({ t: Date.parse(v.rec.ultima_senal), x: v.rec.camioneta + ' dejó de enviar señal' });
        });
        avisos.sort(function (a, b) { return b.t - a.t; });
        if (avisos.length) {
            html += '<h2>Actividad de hoy</h2><ul class="mv-lista">' + avisos.slice(0, 12).map(function (a) {
                return '<li><time>' + hora(a.t) + '</time><span>' + esc(a.x) + '</span></li>';
            }).join('') + '</ul>';
        }
        html += '<h2>Tabletas</h2>' + (tabletas.map(tarjetaTableta).join('') ||
            '<p class="mv-vacio">Aún no hay tabletas dadas de alta.</p>');
        html += '<button type="button" class="mv-secundario" data-tabletas>Administrar tabletas</button>';

        var panel = $('#mv-panel');
        if (panel.dataset.html !== html) {
            // Conserva el foco del teclado al refrescar
            var foco = panel.contains(document.activeElement) && document.activeElement.dataset.id;
            panel.innerHTML = html;
            panel.dataset.html = html;
            var el = foco && panel.querySelector('[data-id="' + CSS.escape(foco) + '"]');
            if (el) el.focus();
        }
        campo.forEach(aspecto);
        pintarTabletasMapa(campo);
    }

    // ── Tabletas ─────────────────────────────────────────────────────────────
    function enRecorrido(t) {
        // Un recorrido abierto que dejó de recibir señal no cuenta
        return Object.keys(viva).some(function (k) {
            var v = viva[k];
            return v.rec.tableta_id === t.id && !v.rec.fin && estado(v).clase !== 'mal';
        });
    }

    function estadoTableta(t) {
        if (!t.ultima_senal) return { texto: 'Esperando su primera señal', clase: 'quieta' };
        var s = (ahora() - Date.parse(t.ultima_senal)) / 1000;
        if (s > TABLETA_SIN_SENAL_S) return { texto: 'Sin señal', clase: 'mal', hace: s };
        if (t.gps === 'sin_permiso') return { texto: 'Sin permiso de ubicación', clase: 'mal' };
        if (t.gps === 'apagado') return { texto: 'Ubicación apagada', clase: 'mal' };
        if (t.gps === 'sin_senal') return { texto: 'Sin señal GPS', clase: 'quieta' };
        if (enRecorrido(t)) return { texto: 'En recorrido', clase: 'bien' };
        return { texto: 'Encendida, sin moverse', clase: 'fin' };
    }

    function quienTiene(t) {
        if (!t.usuario_id || !t.usuario_visto || ahora() - Date.parse(t.usuario_visto) > SESION_MS) return '';
        return nombres[t.usuario_id] || '';
    }

    function tarjetaTableta(t) {
        var e = estadoTableta(t), quien = quienTiene(t);
        var datos = [
            e.hace ? 'última hace ' + minutos(e.hace) + ', puede estar apagada o sin internet' : '',
            t.bateria != null ? 'batería ' + t.bateria + '%' + (t.cargando ? ', cargando' : '') : '',
            quien ? 'sesión de ' + quien : 'sin sesión iniciada'
        ].filter(Boolean);
        return '<div class="mv-camioneta mv-tableta">' +
            '<span class="mv-num" style="background:' + (e.clase === 'mal' ? GRIS : color(t.nombre)) + '">' + esc(corto(t.nombre)) + '</span>' +
            '<b>' + esc(t.nombre) + '</b><span class="mv-estado ' + e.clase + '">' + e.texto + '</span>' +
            '<small>' + esc(datos.join(', ')) + '</small></div>';
    }

    /** Las que no van en recorrido, donde se quedaron. */
    function pintarTabletasMapa(campo) {
        if (!capaTabletas) return;
        capaTabletas.clearLayers();
        tabletas.forEach(function (t) {
            if (!t.lat || enRecorrido(t)) return;
            var e = estadoTableta(t);
            window.L.circleMarker([t.lat, t.lng], {
                radius: 7, color: '#fff', weight: 2, fillOpacity: 0.95, fillColor: e.clase === 'mal' ? GRIS : color(t.nombre)
            }).bindTooltip(t.nombre + ', ' + e.texto.toLowerCase() + (t.ultima_senal ? ' (' + hora(Date.parse(t.ultima_senal)) + ')' : '')).addTo(capaTabletas);
        });
    }

    async function cargarTabletas() {
        tabletas = lanzar(await db().from('tabletas')
            .select('id, nombre, configurada, usuario_id, usuario_visto, ultima_senal, lat, lng, precision_m, bateria, cargando, gps, version_app')
            .order('nombre'));
        var faltan = tabletas.map(function (t) { return t.usuario_id; })
            .filter(function (u, i, a) { return u && !(u in nombres) && a.indexOf(u) === i; });
        if (faltan.length) {
            var r = await db().from('profiles').select('id, full_name').in('id', faltan);
            (r.data || []).forEach(function (p) { nombres[p.id] = p.full_name || ''; });
        }
    }

    function nombreLibre() {
        for (var n = 1; ; n++) {
            var nombre = 'Tableta ' + n;
            if (!tabletas.some(function (t) { return t.nombre === nombre; })) return nombre;
        }
    }

    function pintarFlota() {
        var T = window.MHRTableta, esta = T && T.id();
        $('#mv-flota').innerHTML = tabletas.map(function (t) {
            var e = estadoTableta(t);
            return '<li><input type="text" maxlength="40" value="' + esc(t.nombre) + '" data-tableta="' + esc(t.id) + '" aria-label="Nombre de la tableta">' +
                '<span class="mv-estado ' + e.clase + '">' + (t.id === esta ? 'Esta tableta' : e.texto) + '</span>' +
                '<button type="button" class="mv-quitar" data-quitar="' + esc(t.id) + '">Quitar</button></li>';
        }).join('') || '<li class="mv-vacio">Aún no hay tabletas dadas de alta.</li>';

        var caja = $('#mv-esta'), propia = esta && tabletas.find(function (t) { return t.id === esta; });
        var pend = T && T.pendiente();
        if (!T || !T.nativa) {
            caja.innerHTML = '<p class="mv-nota">Para dar de alta una tableta: instala en ella la app MHR, entra con una cuenta de administrador y abre aquí mismo «Administrar tabletas».</p>';
        } else if (pend && propia) {
            caja.innerHTML = '<p class="mv-nota"><b>' + esc(pend.nombre) + '</b> quedó dada de alta. Falta un paso: toca el botón y concede los permisos que pida la tableta.</p>' +
                '<button type="button" class="mv-principal" data-configurar>Dar permisos</button>';
        } else if (propia) {
            caja.innerHTML = '<p class="mv-nota">Esta tableta es <b>' + esc(propia.nombre) + '</b>. Si dejó de registrar, revisa sus permisos.</p>' +
                '<button type="button" class="mv-secundario" data-revisar>Revisar permisos</button>';
        } else {
            caja.innerHTML = '<form id="mv-alta"><label for="mv-nueva">Dar de alta esta tableta</label><div class="mv-fila">' +
                '<input type="text" id="mv-nueva" maxlength="40" value="' + esc(nombreLibre()) + '" aria-label="Nombre de esta tableta">' +
                '<button type="submit" class="mv-principal">Dar de alta</button></div>' +
                '<p class="mv-nota">Si ya existe una con ese nombre, esta la reemplaza.</p></form>';
        }
    }

    async function refrescarFlota() {
        try { await cargarTabletas(); } catch (e) { avisarFalla(e); }
        pintarFlota();
        pintarVivo();
    }

    function conexion(texto, clase) {
        $('#mv-conexion').textContent = texto;
        $('#mv-conexion').className = clase;
    }

    function avisarFalla(e) {
        console.warn('[Mapa en vivo]', e && (e.message || e));
        conexion('Sin conexión, reintentando', 'mal');
    }

    async function repasar() {
        ultimoRepaso = Date.now();
        var hoy = new Date(); hoy.setHours(0, 0, 0, 0);
        var lista = lanzar((await Promise.all([db().from('recorridos').select('*')
            .or('fin.is.null,inicio.gte.' + hoy.toISOString()).order('inicio'), cargarTabletas()]))[0]);
        var vigentes = lista.map(function (r) { return r.id; });
        Object.keys(viva).forEach(function (id) {
            if (vigentes.indexOf(id) === -1) { quitarMarca(viva[id]); delete viva[id]; }
        });
        await Promise.all(lista.map(function (r) {
            var v = viva[r.id];
            if (v && v.rec.ultima_senal === r.ultima_senal && v.rec.fin === r.fin && v.puntos.length) return null;
            return traer(r);
        }));
        conexion(conectado ? 'Conectado' : 'Actualizando cada 15 s', conectado ? 'bien' : 'regular');
        pintarVivo();
    }

    function conectar() {
        if (canal) return;
        canal = db().channel('mapa-vivo').on('postgres_changes', { event: '*', schema: 'public', table: 'recorridos' }, function (m) {
            if (m.new && m.new.id) traer(m.new).then(pintarVivo).catch(avisarFalla);
        }).subscribe(function (s) {
            conectado = s === 'SUBSCRIBED';
            if (conectado) repasar().catch(avisarFalla);
        });
    }

    function desconectar() {
        if (!canal) return;
        db().removeChannel(canal);
        canal = null;
        conectado = false;
    }

    setInterval(function () {
        if (!visible() || vista !== 'vivo' || !ejes.length) return;
        pintarVivo();
        if (Date.now() - ultimoRepaso > (conectado ? 60000 : 15000)) repasar().catch(avisarFalla);
    }, 5000);

    // ── Recorridos guardados ─────────────────────────────────────────────────
    async function buscar() {
        var desde = $('#mv-desde').value, hasta = $('#mv-hasta').value;
        if (!desde || !hasta) return;
        var fin = new Date(hasta + 'T00:00:00'); fin.setDate(fin.getDate() + 1);
        $('#mv-resultados').innerHTML = '<p class="mv-vacio">Buscando…</p>';
        try {
            hist.lista = lanzar(await db().from('recorridos').select('*').not('fin', 'is', null)
                .gte('inicio', new Date(desde + 'T00:00:00').toISOString()).lt('inicio', fin.toISOString())
                .order('inicio', { ascending: false }).limit(1000));
        } catch (e) {
            console.warn('[Recorridos]', e);
            $('#mv-resultados').innerHTML = '<p class="mv-vacio">No se pudo consultar. Revisa tu conexión y cambia la fecha para volver a buscar.</p>';
            return;
        }
        var sel = $('#mv-oficial'), previo = sel.value;
        var nombres = Array.from(new Set(hist.lista.map(function (r) { return r.oficial; }))).sort();
        sel.innerHTML = '<option value="">Todos los oficiales</option>' + nombres.map(function (n) {
            return '<option' + (n === previo ? ' selected' : '') + '>' + esc(n) + '</option>';
        }).join('');
        pintarLista();
    }

    function pintarLista() {
        var quien = $('#mv-oficial').value;
        var lista = hist.lista.filter(function (r) { return !quien || r.oficial === quien; });
        var km = lista.reduce(function (s, r) { return s + r.distancia_m; }, 0) / 1000;
        var html = !lista.length ? '<p class="mv-vacio">No hay recorridos terminados en esas fechas.</p>'
            : '<p class="mv-total">' + (lista.length === 1 ? '1 recorrido, ' : (lista.length === 1000 ? 'Los 1000 más recientes, ' : lista.length + ' recorridos, ')) + km.toFixed(1) + ' km</p>';
        var ultimo = '';
        lista.forEach(function (r) {
            var i = new Date(r.inicio), titulo = fechaLarga(i);
            if (titulo !== ultimo) { html += '<h2>' + esc(titulo) + '</h2>'; ultimo = titulo; }
            var pistas = Object.keys(r.cobertura || {}).filter(function (n) { return r.cobertura[n] > 0; })
                .map(function (n) { return n + ' ' + r.cobertura[n] + '%'; });
            html += '<button type="button" class="mv-camioneta" data-ver="' + esc(r.id) + '">' +
                '<span class="mv-num" style="background:' + color(r.camioneta) + '">' + esc(corto(r.camioneta)) + '</span>' +
                '<b>' + esc(r.oficial) + '</b><span class="mv-estado fin">' + hora(i) + ' a ' + hora(Date.parse(r.fin)) + '</span>' +
                '<small>' + esc([(r.distancia_m / 1000).toFixed(1) + ' km'].concat(pistas).join(', ')) + '</small></button>';
        });
        $('#mv-resultados').innerHTML = html;
    }

    /** Hallazgos que la misma persona reportó durante el recorrido. */
    async function hallazgos(r) {
        if (!r.user_id) return [];
        var res = await db().from('reports')
            .select('folio, created_at, report_inspection_items(item_nombre, hallazgo, condicion, lugar)')
            .eq('user_id', r.user_id).gte('created_at', r.inicio)
            .lte('created_at', new Date(Date.parse(r.fin) + 30 * 60000).toISOString());
        var out = [];
        (res.data || []).forEach(function (rep) {
            (rep.report_inspection_items || []).forEach(function (it) {
                var m = String(it.lugar || '').match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
                if (it.item_nombre === '__firmas__' || !m) return;
                out.push({
                    lat: +m[1], lng: +m[2], folio: rep.folio, t: Date.parse(rep.created_at),
                    nombre: it.item_nombre, texto: [it.hallazgo, it.condicion].filter(Boolean).join(', ')
                });
            });
        });
        return out;
    }

    async function abrirRecorrido(id) {
        var r = hist.lista.find(function (x) { return x.id === id; }) || (viva[id] && viva[id].rec);
        if (!r) return;
        if (vista !== 'historial') cambiarVista('historial');
        var detalle = $('#mv-detalle');
        $('#mv-buscador').hidden = true;
        detalle.hidden = false;
        detalle.innerHTML = '<button type="button" class="mv-secundario" data-volver>Volver a la lista</button><p class="mv-vacio">Cargando recorrido…</p>';
        hist.pedido = id;
        var res, puntos, hallados;
        try {
            var partes = await Promise.all([
                db().from('recorrido_resumenes').select('*').eq('recorrido_id', id).maybeSingle(),
                r.detalle ? db().rpc('mhr_recorrido_traza', { p_id: id }) : null, hallazgos(r)
            ]);
            res = lanzar(partes[0]) || { ruta: [], paradas: [] };
            puntos = r.detalle ? Geo.leerPuntos(lanzar(partes[1]).puntos, false) : Geo.leerPuntos(res.ruta, true);
            hallados = partes[2];
        } catch (e) {
            console.warn('[Recorridos]', e);
            detalle.lastElementChild.textContent = 'No se pudo cargar. Revisa tu conexión.';
            return;
        }
        if (hist.pedido !== id) return;   // mientras cargaba se eligió otra cosa
        if (!puntos.length) { detalle.lastElementChild.textContent = 'Este recorrido no recibió ninguna ubicación.'; return; }
        hist.actual = r;
        hist.puntos = puntos;
        hist.fin = puntos[puntos.length - 1].s;
        var ini = Date.parse(r.inicio), m = 0;
        puntos.forEach(function (p, i) { if (i && !p.hueco) m += Geo.distancia(puntos[i - 1], p); p.m = m; });

        var datos = [
            ['Salida', hora(ini)], ['Fin', hora(Date.parse(r.fin))],
            ['Distancia', (r.distancia_m / 1000).toFixed(1) + ' km'], ['Duración', minutos((Date.parse(r.fin) - ini) / 1000)]
        ];
        if (r.segundos_sin_senal) datos.push(['Sin señal', minutos(r.segundos_sin_senal)]);
        detalle.innerHTML = '<button type="button" class="mv-secundario" data-volver>Volver a la lista</button>' +
            '<h2>' + esc(r.camioneta + ', ' + r.oficial) + '</h2>' +
            '<p class="mv-total">' + esc(fechaLarga(new Date(ini))) + (r.detalle ? '' : '. Ruta resumida, tiene más de 90 días.') + '</p>' +
            '<div class="mv-play"><button type="button" class="mv-principal" id="mv-play">Reproducir</button>' +
            '<label>Velocidad <select id="mv-rapidez" data-native-select><option value="10">10×</option><option value="30" selected>30×</option><option value="60">60×</option></select></label></div>' +
            '<input type="range" id="mv-tiempo" min="' + Math.floor(puntos[0].s) + '" max="' + Math.ceil(hist.fin) + '" aria-label="Momento del recorrido">' +
            '<p class="mv-momento" id="mv-momento"></p>' +
            '<dl class="mv-datos">' + datos.map(function (d) { return '<div><dt>' + d[0] + '</dt><dd>' + d[1] + '</dd></div>'; }).join('') + '</dl>' +
            '<h2>Pista revisada</h2>' + Object.keys(r.cobertura || {}).map(function (n) { return barraPista(n, r.cobertura[n]); }).join('') +
            '<h2>Paradas</h2><ul class="mv-lista">' + (res.paradas.map(function (p) {
                var pista = Geo.pistaDe(p, ejes);
                return '<li><button type="button" class="mv-enlace" data-ir="' + p.t + '">' + hora(ini + p.t * 1000) + '</button><span>' +
                    minutos(p.s) + (pista ? ' en pista ' + esc(pista) : '') + '</span></li>';
            }).join('') || '<li><span>Sin paradas de un minuto o más.</span></li>') + '</ul>' +
            (hallados.length ? '<h2>Hallazgos reportados</h2><ul class="mv-lista">' + hallados.map(function (h) {
                return '<li><time>' + hora(h.t) + '</time><span>' + esc(h.nombre + (h.texto ? ': ' + h.texto : '') + ' (' + h.folio + ')') + '</span></li>';
            }).join('') + '</ul>' : '');

        capaHistoria.clearLayers();
        var l = lineas(puntos);
        window.L.polyline(l.continuas, { color: '#fff', weight: 3, opacity: 0.85, dashArray: '6 6', interactive: false }).addTo(capaHistoria);
        window.L.polyline(l.huecos, { color: '#fbbf24', weight: 2.5, dashArray: '2 9' }).bindTooltip('Sin señal en este tramo').addTo(capaHistoria);
        hist.capa = window.L.layerGroup().addTo(capaHistoria);
        res.paradas.forEach(function (p) {
            window.L.circleMarker([p.lat, p.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#f59e0b', fillOpacity: 1 })
                .bindTooltip('Parada ' + hora(ini + p.t * 1000) + ', ' + minutos(p.s)).addTo(capaHistoria);
        });
        hallados.forEach(function (h) {
            window.L.circleMarker([h.lat, h.lng], { radius: 8, color: '#fff', weight: 2, fillColor: '#dc2626', fillOpacity: 1 })
                .bindPopup('<b>' + esc(h.nombre) + '</b><br>' + esc(h.texto) + '<br>' + esc(h.folio)).addTo(capaHistoria);
        });
        hist.marca = window.L.marker([puntos[0].lat, puntos[0].lng], { icon: icono(r.camioneta, color(r.camioneta), 0, false) }).addTo(capaHistoria);
        hist.giro = 0;
        mapa.fitBounds(window.L.latLngBounds(puntos.map(function (p) { return [p.lat, p.lng]; })).pad(0.1), { maxZoom: 17 });
        mover(puntos[0].s);
    }

    function mover(s) {
        var P = hist.puntos;
        hist.s = Math.max(P[0].s, Math.min(hist.fin, s));
        // Último punto en este momento o antes
        var a = 0, b = P.length - 1;
        while (a < b) { var c = (a + b + 1) >> 1; if (P[c].s <= hist.s) a = c; else b = c - 1; }
        var p = P[a], q = P[a + 1], pos = p, hechos = P.slice(0, a + 1);
        if (q && !q.hueco) {
            var f = (hist.s - p.s) / (q.s - p.s);
            pos = { lat: p.lat + (q.lat - p.lat) * f, lng: p.lng + (q.lng - p.lng) * f };
            hechos.push(pos);
        }
        // Rumbo del último tramo en que se movió; detenida, el GPS no lo sabe
        for (var j = Math.min(a + 1, P.length - 1); j > 0; j--) {
            if (!P[j].hueco && P[j].kmh >= 3 && Geo.distancia(P[j - 1], P[j]) > 3) {
                hist.giro = Geo.rumboEntre(P[j - 1], P[j]);
                break;
            }
        }
        hist.capa.clearLayers();
        dibujarRuta(hist.capa, hechos, color(hist.actual.camioneta));
        hist.marca.setLatLng([pos.lat, pos.lng]);
        girar(hist.marca, hist.giro.toFixed(0));

        var cob = Geo.coberturaVacia(ejes);
        for (var i = 1; i < hechos.length; i++) if (!hechos[i].hueco) Geo.marcar(cob, ejes, hechos[i - 1], hechos[i]);
        pintarPistas(cob);

        var pista = Geo.pistaDe(pos, ejes);
        $('#mv-tiempo').value = Math.round(hist.s);
        $('#mv-momento').textContent = [
            hora(Date.parse(hist.actual.inicio) + hist.s * 1000),
            q && q.hueco && hist.s > p.s + 5 ? 'sin señal' : Math.round(p.kmh) + ' km/h',
            (p.m / 1000).toFixed(1) + ' km', pista ? 'pista ' + pista : ''
        ].filter(Boolean).join(', ');
    }

    function pausar() {
        hist.corre = false;
        var b = $('#mv-play');
        if (b) b.textContent = 'Reproducir';
    }

    function reproducir() {
        if (hist.corre) return pausar();
        if (hist.s >= hist.fin) mover(hist.puntos[0].s);
        hist.corre = true;
        $('#mv-play').textContent = 'Pausar';
        var antes = performance.now();
        (function cuadro(t) {
            if (!hist.corre) return;
            // 20 cuadros por segundo bastan y no calientan el equipo
            if (t - antes >= 50) {
                mover(hist.s + Math.min(t - antes, 500) / 1000 * +$('#mv-rapidez').value);
                antes = t;
                if (hist.s >= hist.fin) return pausar();
            }
            requestAnimationFrame(cuadro);
        })(antes);
    }

    function cerrarDetalle() {
        pausar();
        hist.actual = hist.pedido = null;
        capaHistoria.clearLayers();
        pintarPistas(Geo.coberturaVacia(ejes));
        $('#mv-detalle').hidden = true;
        $('#mv-buscador').hidden = false;
    }

    // ── Camionetas: sólo dan color a los recorridos de antes de las tabletas ──
    async function cargarCamionetas() {
        camionetas = lanzar(await db().from('camionetas').select('id, nombre, activa').order('id'));
    }

    async function cambiarTableta(operacion) {
        var res = await operacion;
        if (res.error) {
            window.mhr.toast(res.error.code === '23505' ? 'Ya existe una tableta con ese nombre.' : 'No se pudo guardar: ' + res.error.message, 'warning');
        }
        await refrescarFlota();
        return !res.error;
    }

    // ── Vista ────────────────────────────────────────────────────────────────
    function cambiarVista(nueva) {
        vista = nueva;
        seccion.querySelectorAll('[data-vista]').forEach(function (b) {
            b.setAttribute('aria-selected', String(b.dataset.vista === nueva));
        });
        $('#mv-panel').hidden = nueva !== 'vivo';
        $('#mv-historial').hidden = nueva === 'vivo';
        $('#mv-conexion').hidden = nueva !== 'vivo';
        cerrarDetalle();
        if (nueva === 'vivo') {
            mapa.addLayer(capaCamiones);
            mapa.addLayer(capaTabletas);
            conectar();
            repasar().catch(avisarFalla);
            encuadrar();
        } else {
            mapa.removeLayer(capaCamiones);
            mapa.removeLayer(capaTabletas);
            desconectar();
        }
    }

    async function abrir() {
        crearMapa();
        mapa.invalidateSize();
        try {
            if (!ejes.length) {
                var r = await Promise.all([db().from('pistas_eje').select('*'), cargarCamionetas()]);
                ejes = Geo.prepararEjes(lanzar(r[0]));
                dibujarPistas();
                encuadrar();
            }
        } catch (e) {
            avisarFalla(e);
            setTimeout(function () { if (visible()) abrir(); }, 10000);
            return;
        }
        if (vista === 'vivo') { conectar(); repasar().catch(avisarFalla); }
    }

    var hoy = new Date(), semana = new Date();
    semana.setDate(hoy.getDate() - 6);
    $('#mv-hasta').value = dia(hoy);
    $('#mv-desde').value = dia(semana);

    seccion.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b) return;
        var d = b.dataset;
        if (d.vista && d.vista !== vista) { cambiarVista(d.vista); if (d.vista === 'historial') buscar(); }
        else if (d.id) elegir(d.id);
        else if (d.ver) abrirRecorrido(d.ver);
        else if (d.ir) { pausar(); mover(+d.ir); }
        else if ('volver' in d) { cerrarDetalle(); buscar(); }
        else if ('tabletas' in d) { pintarFlota(); $('#mv-dialogo').showModal(); refrescarFlota(); }
        else if ('configurar' in d) { if (window.MHRTableta.configurar()) $('#mv-dialogo').close(); }
        else if ('revisar' in d) window.MHRTableta.revisar();
        else if (d.quitar) quitarTableta(d.quitar);
        else if (b.id === 'mv-play') reproducir();
        else if (b.id === 'mv-encuadrar') { seguir(false); encuadrar(); }
        else if (b.id === 'mv-completa') {
            if (document.fullscreenElement) document.exitFullscreen();
            else if ($('.mv-marco').requestFullscreen) $('.mv-marco').requestFullscreen().catch(function () { });
        }
    });
    seccion.addEventListener('input', function (e) { if (e.target.id === 'mv-tiempo') { pausar(); mover(+e.target.value); } });
    seccion.addEventListener('change', function (e) {
        var t = e.target;
        if (t.id === 'mv-desde' || t.id === 'mv-hasta') buscar();
        else if (t.id === 'mv-oficial') pintarLista();
        else if (t.dataset.tableta && !t.value.trim()) pintarFlota();
        else if (t.dataset.tableta) cambiarTableta(db().from('tabletas').update({ nombre: t.value.trim() }).eq('id', t.dataset.tableta));
    });
    seccion.addEventListener('submit', async function (e) {
        if (e.target.id !== 'mv-alta') return;
        e.preventDefault();
        var nombre = $('#mv-nueva').value.trim(), boton = e.target.querySelector('button');
        if (!nombre) return;
        boton.disabled = true;
        try {
            await window.MHRTableta.registrar(nombre);
        } catch (err) {
            window.mhr.toast('No se pudo dar de alta: ' + (err.message || err), 'warning');
        }
        boton.disabled = false;
        refrescarFlota();
    });

    async function quitarTableta(id) {
        var t = tabletas.find(function (x) { return x.id === id; });
        if (!t || !confirm('¿Quitar «' + t.nombre + '»? Dejará de registrar su ubicación. Sus recorridos guardados se conservan.')) return;
        if (await cambiarTableta(db().from('tabletas').delete().eq('id', id))) window.MHRTableta.olvidar(id);
    }
    $('#mv-cerrar').addEventListener('click', function () { $('#mv-dialogo').close(); });

    // La conexión en vivo sólo existe mientras alguien mira el mapa
    new MutationObserver(function () {
        if (!seccion.classList.contains('active')) { desconectar(); pausar(); }
    }).observe(seccion, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('visibilitychange', function () {
        if (visible() && vista === 'vivo' && ejes.length) repasar().catch(avisarFalla);
    });

    window.MHRMapaVivo = { abrir: abrir };
})();
