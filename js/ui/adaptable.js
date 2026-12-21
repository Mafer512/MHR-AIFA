/* ============================================================================
 * Ayudas de interfaz compartidas por los formularios y los historiales:
 *  - MHRFotos:     lee fotos corrigiendo tamaño y giro antes de adjuntarlas.
 *  - MHRFormGuard: avisa de datos importantes sin llenar antes de generar.
 *  - mhr.toast:    avisos breves que no interrumpen.
 *  - Tablas .mhr-tabla-tarjetas: en celular cada fila se lee como tarjeta.
 *  - "Limpiar formulario": se coloca al pie del formulario visible.
 * ==========================================================================*/
(function () {
    'use strict';

    // ── Fotos ────────────────────────────────────────────────────────────────
    // Una foto de celular pesa varios MB y varias juntas agotan la memoria al
    // armar el PDF. 1600 px basta para verse y para imprimirse.
    var LADO_MAXIMO = 1600;

    function leerArchivo(file) {
        return new Promise(function (resolve) {
            var reader = new FileReader();
            reader.onload = function () { resolve(String(reader.result || '')); };
            reader.onerror = function () { resolve(''); };
            reader.readAsDataURL(file);
        });
    }

    function leerFoto(file) {
        return leerArchivo(file).then(function (original) {
            if (!original) {
                window.mhr.toast('⚠️ No se pudo leer ' + (file.name || 'la foto'), 'warning');
                return null;
            }
            return new Promise(function (resolve) {
                var img = new Image();
                img.onload = function () {
                    try {
                        var escala = Math.min(1, LADO_MAXIMO / Math.max(img.naturalWidth, img.naturalHeight));
                        var canvas = document.createElement('canvas');
                        canvas.width = Math.max(1, Math.round(img.naturalWidth * escala));
                        canvas.height = Math.max(1, Math.round(img.naturalHeight * escala));
                        var ctx = canvas.getContext('2d');
                        ctx.fillStyle = '#fff';
                        ctx.fillRect(0, 0, canvas.width, canvas.height);
                        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                        var nombre = (file.name || 'foto').replace(/\.[^.]+$/, '') + '.jpg';
                        resolve({ name: nombre, dataURL: canvas.toDataURL('image/jpeg', 0.85) });
                    } catch (e) {
                        resolve({ name: file.name || 'foto.jpg', dataURL: original });
                    }
                };
                img.onerror = function () {
                    // Formato que este navegador no abre (p. ej. HEIC): tampoco
                    // saldría en el PDF ni lo acepta el almacenamiento.
                    window.mhr.toast('⚠️ ' + (file.name || 'La foto') + ' tiene un formato no compatible. Usa JPG o PNG.', 'warning');
                    resolve(null);
                };
                img.src = original;
            });
        });
    }

    function fotosHtmlPdf(fotos) {
        if (!fotos || !fotos.length) return '';
        var html = '<div style="margin-top:14px;">' +
            '<div style="color:#0b66c3;font-size:13px;font-weight:700;margin-bottom:8px;border-bottom:1.5px solid #0b66c3;padding-bottom:4px;">Evidencia fotográfica (' + fotos.length + ')</div>' +
            '<table style="width:100%;border-collapse:collapse;table-layout:fixed;"><tbody>';
        for (var i = 0; i < fotos.length; i += 2) {
            html += '<tr style="page-break-inside:avoid;">';
            for (var j = i; j < i + 2; j++) {
                html += '<td style="width:50%;padding:4px;text-align:center;vertical-align:middle;">' +
                    (fotos[j] ? '<img src="' + fotos[j].dataURL + '" style="max-width:100%;max-height:190px;border:1px solid #d1dbe9;border-radius:4px;">' : '') +
                    '</td>';
            }
            html += '</tr>';
        }
        return html + '</tbody></table></div>';
    }

    window.MHRFotos = { leer: leerFoto, htmlPdf: fotosHtmlPdf };

    // ── Avisos breves ────────────────────────────────────────────────────────
    window.mhr = window.mhr || {};
    window.mhr.toast = function (texto, tipo) {
        var caja = document.getElementById('mhr-toasts');
        if (!caja) {
            caja = document.createElement('div');
            caja.id = 'mhr-toasts';
            caja.setAttribute('role', 'status');
            caja.setAttribute('aria-live', 'polite');
            document.body.appendChild(caja);
        }
        var aviso = document.createElement('div');
        aviso.className = 'mhr-toast mhr-toast-' + (tipo || 'info');
        aviso.textContent = texto;
        caja.appendChild(aviso);
        setTimeout(function () { aviso.remove(); }, tipo === 'warning' ? 9000 : 5000);
    };

    // ── Datos sin llenar ─────────────────────────────────────────────────────
    function vacio(form, selector) {
        var campos = Array.prototype.slice.call(form.querySelectorAll(selector));
        if (!campos.length) return false;
        if (campos[0].type === 'radio') return !campos.some(function (c) { return c.checked; });
        return !String(campos[0].value || '').trim();
    }

    /** Devuelve true si se puede continuar. `campos`: [[nombre, selector], …] */
    function confirmarFaltantes(form, campos) {
        var faltan = campos.filter(function (c) { return vacio(form, c[1]); });
        if (!faltan.length) return true;
        var seguir = window.confirm('Faltan datos por llenar:\n\n• ' +
            faltan.map(function (c) { return c[0]; }).join('\n• ') +
            '\n\n¿Generar el reporte de todos modos?');
        if (!seguir) {
            var campo = form.querySelector(faltan[0][1]);
            var destino = campo.closest('.pista-options, .mhr-select') || campo;
            destino.scrollIntoView({ behavior: 'smooth', block: 'center' });
            destino.classList.add('mhr-falta');
            setTimeout(function () { destino.classList.remove('mhr-falta'); }, 3500);
        }
        return seguir;
    }

    window.MHRFormGuard = { confirmar: confirmarFaltantes };

    // ── Tablas como tarjetas ─────────────────────────────────────────────────
    function etiquetarTabla(tabla) {
        var titulos = Array.prototype.map.call(tabla.querySelectorAll('thead th'), function (th) {
            return th.textContent.trim();
        });
        Array.prototype.forEach.call(tabla.querySelectorAll('tbody tr'), function (fila) {
            Array.prototype.forEach.call(fila.children, function (celda, i) {
                if (celda.colSpan > 1) return;
                celda.setAttribute('data-titulo', titulos[i] || '');
            });
        });
    }

    // ── Colocación de "Limpiar formulario" ───────────────────────────────────
    function colocarLimpiar() {
        var btn = document.getElementById('clear-all-btn');
        var seccion = document.querySelector('.content-section.active');
        var form = seccion && seccion.querySelector('#report-form, #fauna-form');
        var enviar = form && form.querySelector('input[type="submit"]');
        if (btn && enviar && enviar.nextElementSibling !== btn) enviar.insertAdjacentElement('afterend', btn);
    }

    function init() {
        Array.prototype.forEach.call(document.querySelectorAll('.mhr-tabla-tarjetas'), function (tabla) {
            var cuerpo = tabla.tBodies[0];
            etiquetarTabla(tabla);
            if (cuerpo) new MutationObserver(function () { etiquetarTabla(tabla); }).observe(cuerpo, { childList: true });
        });

        Array.prototype.forEach.call(document.querySelectorAll('.sidebar-tab[data-tab]'), function (tab) {
            tab.addEventListener('click', function () { setTimeout(colocarLimpiar, 0); });
        });

        // Las casillas de las formas AFAC llevan el nombre en un <span>: se
        // asocia al campo para lectores de pantalla.
        Array.prototype.forEach.call(document.querySelectorAll('.afac-cell, .afac-inline-field'), function (celda) {
            var nombre = celda.querySelector(':scope > .afac-label');
            var campo = celda.querySelector('input:not([type="radio"]):not([type="checkbox"]), textarea');
            if (nombre && campo && !campo.getAttribute('aria-label')) {
                campo.setAttribute('aria-label', nombre.textContent.replace(/\s+/g, ' ').trim());
            }
        });

        // La pestaña de fauna elegida se trae a la vista (en celular no caben todas).
        Array.prototype.forEach.call(document.querySelectorAll('.fauna-tab'), function (tab) {
            tab.addEventListener('click', function () {
                var barra = tab.parentElement;
                barra.scrollTo({ left: tab.offsetLeft - (barra.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth' });
            });
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
