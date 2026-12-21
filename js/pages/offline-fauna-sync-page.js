/* Cola offline para el formulario de Control de Fauna. */
(function () {
    var KEY_ANTERIOR = 'mhr-offline-fauna-draft-v1'; // versión previa: un solo reporte
    var COLA = 'cola-fauna';
    var enCurso = null;
    var preguntaHecha = false;

    function serialize() {
        var form = document.getElementById('fauna-form');
        if (!form) return null;
        var values = {};
        Array.prototype.forEach.call(form.querySelectorAll('input,textarea,select'), function (el) {
            if (el.type === 'file' || (!el.name && !el.id)) return;
            var key = el.name || el.id;
            if (el.type === 'checkbox' || el.type === 'radio') {
                values[key] = values[key] || [];
                if (el.checked) values[key].push(el.value);
            } else values[key] = el.value;
        });
        var photos = {};
        Object.keys(window.faunaItemPhotos || {}).forEach(function (k) {
            photos[k] = (window.faunaItemPhotos[k] || []).map(function (p) {
                return { dataURL: p.dataURL, name: p.name || 'fauna.jpg' };
            });
        });
        var activeTab = document.querySelector('.fauna-tab-content.active');
        return {
            values: values,
            photos: photos,
            rescate: (window.faunaRescateFotos || []).slice(),
            activeTab: activeTab ? activeTab.getAttribute('data-fauna-tab-content') : null,
            savedAt: Date.now()
        };
    }

    function restore(draft) {
        var form = document.getElementById('fauna-form');
        if (!form || !draft || !draft.values) return;

        // Restaurar la pestaña activa: determina qué reporte se vuelve a enviar
        // (Impacto, Rescate o la notificación oficial AFAC).
        if (draft.activeTab) {
            var tabBtn = document.querySelector('.fauna-tab[data-fauna-tab="' + draft.activeTab + '"]');
            if (tabBtn) tabBtn.click();
        }
        Object.keys(draft.values).forEach(function (key) {
            var selector = '[name="' + CSS.escape(key) + '"],#' + CSS.escape(key);
            Array.prototype.forEach.call(form.querySelectorAll(selector), function (el) {
                if (el.type === 'checkbox' || el.type === 'radio') {
                    el.checked = (draft.values[key] || []).indexOf(el.value) !== -1;
                } else el.value = draft.values[key];
                el.dispatchEvent(new Event('change', { bubbles: true }));
            });
        });
        Object.keys(window.faunaItemPhotos || {}).forEach(function (k) {
            window.faunaItemPhotos[k] = (draft.photos && draft.photos[k]) || [];
        });
        window.faunaRescateFotos = draft.rescate || [];
        form.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function leerCola() {
        return window.MHRBorrador.leer(COLA).then(function (cola) {
            cola = cola || [];
            var previo = null;
            try { previo = JSON.parse(localStorage.getItem(KEY_ANTERIOR) || 'null'); } catch (_) { }
            if (!previo) return cola;
            cola.push(previo);
            return window.MHRBorrador.poner(COLA, cola).then(function () {
                localStorage.removeItem(KEY_ANTERIOR);
                return cola;
            });
        });
    }

    function aviso(texto) {
        var banner = document.getElementById('offline-banner');
        if (!banner) return;
        banner.textContent = texto;
        banner.className = 'pending';
        banner.style.display = 'block';
    }

    window.saveFaunaFormOffline = function () {
        var draft = serialize();
        if (!draft) return Promise.resolve();
        return leerCola().then(function (cola) {
            return window.MHRBorrador.poner(COLA, cola.concat(draft));
        }).then(function () {
            aviso('📥 Sin conexión — reporte de fauna guardado en el dispositivo');
            alert('Reporte de fauna guardado en el dispositivo.\nSe enviará al recuperar Internet, con la aplicación abierta.');
            // Ya está a salvo: se limpia para poder capturar otro.
            var limpiar = document.getElementById('clear-all-btn');
            if (limpiar) limpiar.click();
        }).catch(function (e) {
            alert('No se pudo guardar el reporte de fauna en el dispositivo: ' + (e && e.message));
        });
    };

    // Envía el primero de la cola con el mismo formulario; al confirmarse que se
    // guardó (window.MHRFaunaCola.guardado) se quita y sigue el próximo.
    function retry() {
        if (!navigator.onLine || !window.currentUser || enCurso || preguntaHecha) return;
        leerCola().then(function (cola) {
            if (!cola.length || enCurso || preguntaHecha) return;
            preguntaHecha = true;
            if (!window.confirm('Hay ' + cola.length + ' reporte(s) de fauna hechos sin conexión.\n\n¿Enviarlos ahora? ' +
                'Se usará el formulario de fauna: lo que tengas ahí sin enviar se reemplaza.')) return;
            enviar(cola[0]);
        }).catch(function (e) { console.warn('[Fauna sin conexión]', e); });
    }

    function enviar(draft) {
        var form = document.getElementById('fauna-form');
        if (!form || !window.MHRFaunaSubmitPage) return;
        enCurso = draft;
        form.reset();
        // reset() termina de limpiar pista, fotos y firmas en el siguiente ciclo.
        setTimeout(function () {
            restore(draft);
            var listas = {};
            Array.prototype.forEach.call(form.querySelectorAll('select[name]'), function (el) {
                if (draft.values[el.name]) listas[el.name] = draft.values[el.name];
            });
            window.MHRBorrador.recuperarListas(listas).then(function () {
                setTimeout(function () {
                    window._mhrFaunaRetrying = true;
                    form.requestSubmit();
                }, 600);
            });
        }, 300);
    }

    window.MHRFaunaCola = {
        // Fecha real de captura del reporte que se está reenviando.
        fecha: function () { return enCurso ? new Date(enCurso.savedAt || Date.now()) : new Date(); },
        guardado: function () {
            if (!enCurso) return;
            var enviado = enCurso;
            enCurso = null;
            leerCola().then(function (cola) {
                cola = cola.filter(function (d) { return d.savedAt !== enviado.savedAt; });
                return window.MHRBorrador.poner(COLA, cola).then(function () {
                    if (cola.length) setTimeout(function () { enviar(cola[0]); }, 2500);
                    else {
                        var banner = document.getElementById('offline-banner');
                        if (banner) banner.style.display = 'none';
                    }
                });
            });
        }
    };

    window.addEventListener('online', function () { preguntaHecha = false; enCurso = null; setTimeout(retry, 1500); });
    // Guardar exige sesión y catálogos: se intenta al entrar, no al abrir.
    window.addEventListener('mhr:sesion', function () { setTimeout(retry, 5000); });
})();
