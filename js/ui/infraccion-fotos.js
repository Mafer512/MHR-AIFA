/* ============================================================================
 * Fotos del reporte de infracción: la TIA y la unidad infractora.
 *
 * Se guardan dentro de la base (tabla `infracciones_fotos`), no como archivos.
 * Mientras se captura, o si no hay conexión, viven en este equipo (IndexedDB,
 * por usuario: no caben en localStorage) y se borran al enviarse.
 * Lo usa js/pages/infracciones-page.js.
 * ==========================================================================*/
(function () {
    'use strict';

    var TIPOS = [['tia', 'Foto de la TIA'], ['unidad', 'Foto de la unidad infractora']];
    var raiz = null, uid = null;
    var LADO = 1280;             // basta para leer la credencial y la matrícula
    var MAXIMO = 1400000;        // la base acepta hasta 1,500,000 caracteres
    var VIGENCIA = 48 * 3600e3;  // igual que el borrador de los textos

    var actuales = {};           // { tia: dataURL, unidad: dataURL }
    var turno = {};              // descarta una lectura si ya se cambió o quitó
    var leyendo = Promise.resolve();

    // ── Almacén del equipo ───────────────────────────────────────────────────
    function operar(modo, accion) {
        return new Promise(function (resolve, reject) {
            var abrir = indexedDB.open('mhr-infracciones', 1);
            abrir.onupgradeneeded = function () { abrir.result.createObjectStore('fotos'); };
            abrir.onerror = function () { reject(abrir.error); };
            abrir.onsuccess = function () {
                var base = abrir.result;
                var tx = base.transaction('fotos', modo);
                var req = accion(tx.objectStore('fotos'));
                tx.oncomplete = function () { base.close(); resolve(req && req.result); };
                tx.onerror = tx.onabort = function () { base.close(); reject(tx.error); };
            };
        });
    }
    function leer(k) { return operar('readonly', function (s) { return s.get(k); }); }
    function poner(k, v) { return operar('readwrite', function (s) { return s.put(v, k); }); }
    function quitar(k) { return operar('readwrite', function (s) { return s.delete(k); }); }

    function llaveBorrador() { return 'borrador:' + uid(); }
    function prefijo() { return 'pendiente:' + uid() + ':'; }

    function guardarBorrador() {
        if (!uid()) return;
        var hay = Object.keys(actuales).length;
        (hay ? poner(llaveBorrador(), { t: Date.now(), fotos: Object.assign({}, actuales) }) : quitar(llaveBorrador()))
            .catch(function () { });
    }

    // ── Captura ──────────────────────────────────────────────────────────────
    function reducir(dataURL) {
        return new Promise(function (resolve) {
            var img = new Image();
            img.onerror = function () { resolve(null); };
            img.onload = function () {
                var lado = LADO, calidad = 0.8, salida = '';
                for (var i = 0; i < 6; i++) {
                    var k = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight));
                    var c = document.createElement('canvas');
                    c.width = Math.max(1, Math.round(img.naturalWidth * k));
                    c.height = Math.max(1, Math.round(img.naturalHeight * k));
                    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                    salida = c.toDataURL('image/jpeg', calidad);
                    if (salida.length <= MAXIMO) return resolve(salida);
                    lado = Math.round(lado * 0.8);
                    calidad = 0.7;
                }
                resolve(null);
            };
            img.src = dataURL;
        });
    }

    function caja(tipo) { return raiz.querySelector('[data-foto="' + tipo + '"]'); }

    function pintar() {
        TIPOS.forEach(function (t) {
            var c = caja(t[0]), foto = actuales[t[0]];
            var img = c.querySelector('img');
            c.classList.toggle('con-foto', !!foto);
            c.querySelector('.inf-foto-ver').hidden = !foto;
            c.querySelector('.inf-foto-vacia').hidden = !!foto;
            c.querySelector('[data-quitar-foto]').hidden = !foto;
            c.querySelector('[data-texto-camara]').textContent = foto ? 'Tomar otra' : 'Tomar foto';
            if (foto) img.src = foto; else img.removeAttribute('src');
        });
    }

    function elegir(input) {
        var tipo = input.closest('[data-foto]').dataset.foto;
        var archivo = input.files && input.files[0];
        input.value = '';
        if (!archivo) return;
        var mio = turno[tipo] = (turno[tipo] || 0) + 1;
        var c = caja(tipo);
        c.setAttribute('aria-busy', 'true');
        var tarea = window.MHRFotos.leer(archivo).then(function (f) {
            return f && reducir(f.dataURL).then(function (dataURL) {
                if (!dataURL) window.mhr.toast('⚠️ No se pudo preparar la foto. Intenta con otra.', 'warning');
                return dataURL;
            });
        }).then(function (dataURL) {
            if (turno[tipo] !== mio) return;
            c.removeAttribute('aria-busy');
            if (!dataURL) return;
            actuales[tipo] = dataURL;
            pintar();
            guardarBorrador();
        }, function () {
            if (turno[tipo] === mio) c.removeAttribute('aria-busy');
            window.mhr.toast('⚠️ No se pudo leer la foto. Intenta de nuevo.', 'warning');
        });
        leyendo = Promise.all([leyendo, tarea]);
    }

    function soltar(tipo) {
        turno[tipo] = (turno[tipo] || 0) + 1;
        delete actuales[tipo];
        caja(tipo).removeAttribute('aria-busy');
    }

    function iniciar(op) {
        raiz = op.raiz;
        uid = op.uid;
        raiz.innerHTML = TIPOS.map(function (t) {
            return '<div class="inf-foto" data-foto="' + t[0] + '" role="group" aria-label="' + t[1] + '">' +
                '<span class="inf-firma-titulo">' + t[1] + '</span>' +
                '<div class="inf-foto-marco"><span class="inf-foto-vacia">Sin foto</span>' +
                '<button type="button" class="inf-foto-ver" data-ver-foto aria-label="Ampliar: ' + t[1] + '" hidden><img alt=""></button></div>' +
                '<div class="inf-foto-botones">' +
                '<label class="inf-foto-boton es-camara"><input type="file" accept="image/*" capture="environment"><span data-texto-camara>Tomar foto</span></label>' +
                '<label class="inf-foto-boton"><input type="file" accept="image/*">Elegir foto</label>' +
                '<button type="button" class="inf-enlace" data-quitar-foto hidden>Quitar</button></div></div>';
        }).join('');
        raiz.addEventListener('change', function (e) { if (e.target.type === 'file') elegir(e.target); });
        raiz.addEventListener('click', function (e) {
            var b = e.target.closest('button');
            if (!b) return;
            var tipo = b.closest('[data-foto]').dataset.foto;
            if (b.hasAttribute('data-quitar-foto')) { soltar(tipo); pintar(); guardarBorrador(); }
            if (b.hasAttribute('data-ver-foto')) ampliar(actuales[tipo], b.getAttribute('aria-label').replace('Ampliar: ', ''));
        });
    }

    function recuperar() {
        return leer(llaveBorrador()).then(function (d) {
            if (!d) return;
            if (Date.now() - d.t > VIGENCIA) return quitar(llaveBorrador());
            TIPOS.forEach(function (t) {
                if (d.fotos[t[0]] && !actuales[t[0]] && !turno[t[0]]) actuales[t[0]] = d.fotos[t[0]];
            });
            pintar();
        }).catch(function () { });
    }

    function limpiar() {
        TIPOS.forEach(function (t) { soltar(t[0]); });
        pintar();
        guardarBorrador();
    }

    // Espera a que termine de leerse una foto recién tomada
    function tomar() { return leyendo.then(function () { return Object.assign({}, actuales); }); }

    // ── Envío ────────────────────────────────────────────────────────────────
    function apartar(id, fotos) {
        return Object.keys(fotos).length ? poner(prefijo() + id, { fotos: fotos }) : Promise.resolve();
    }
    function descartar(id) { return quitar(prefijo() + id).catch(function () { }); }

    async function pendientes() {
        try {
            var p = prefijo();
            var llaves = await operar('readonly', function (s) { return s.getAllKeys(); });
            return llaves.filter(function (k) { return k.indexOf(p) === 0; }).map(function (k) { return k.slice(p.length); });
        } catch (e) { return []; }
    }

    // Devuelve null si todo se envió, o el error que lo impidió
    async function subir(id, fotos) {
        var tipos = Object.keys(fotos);
        for (var i = 0; i < tipos.length; i++) {
            var r;
            try {
                r = await window.supabaseClient.from('infracciones_fotos').insert({ infraccion_id: id, tipo: tipos[i], imagen: fotos[tipos[i]] });
            } catch (e) { return e; }
            // 23505: ya había llegado en un intento anterior
            if (r.error && r.error.code !== '23505') return r.error;
        }
        return null;
    }

    var enviando = null;
    // `sinReporte`: ids cuyo reporte aún no llega a la base; sus fotos esperan
    function enviar(sinReporte) {
        if (enviando) return enviando;
        enviando = (async function () {
            var ids = await pendientes(), error = null;
            for (var i = 0; i < ids.length; i++) {
                if (sinReporte.indexOf(ids[i]) !== -1) continue;
                var d = await leer(prefijo() + ids[i]);
                if (!d) continue;
                var e = await subir(ids[i], d.fotos);
                if (e) error = e; else await quitar(prefijo() + ids[i]);
            }
            return error;
        })().catch(function (e) { return e; }).finally(function () { enviando = null; });
        return enviando;
    }

    function faltaTabla(e) { return !!e && (e.code === '42P01' || e.code === 'PGRST205'); }

    // ── Consulta ─────────────────────────────────────────────────────────────
    async function de(id) {
        var local = null;
        try { local = await leer(prefijo() + id); } catch (e) { }
        if (local) return local.fotos;
        var r = await window.supabaseClient.from('infracciones_fotos').select('tipo,imagen').eq('infraccion_id', id);
        if (faltaTabla(r.error)) return {};
        if (r.error) throw r.error;
        var fotos = {};
        (r.data || []).forEach(function (f) { fotos[f.tipo] = f.imagen; });
        return fotos;
    }

    function ampliar(src, titulo) {
        if (!src) return;
        var d = document.createElement('dialog');
        d.className = 'inf-visor';
        d.setAttribute('aria-label', titulo);
        d.innerHTML = '<button type="button" class="inf-cerrar" aria-label="Cerrar">✕</button><img>';
        var img = d.querySelector('img');
        img.src = src;
        img.alt = titulo;
        d.addEventListener('click', function () { d.close(); });
        d.addEventListener('close', function () { d.remove(); });
        document.body.appendChild(d);
        d.showModal();
    }

    window.MHRInfraccionFotos = {
        TIPOS: TIPOS, iniciar: iniciar, recuperar: recuperar, limpiar: limpiar, tomar: tomar,
        apartar: apartar, descartar: descartar, pendientes: pendientes, enviar: enviar, subir: subir,
        faltaTabla: faltaTabla, de: de, ampliar: ampliar
    };
})();
