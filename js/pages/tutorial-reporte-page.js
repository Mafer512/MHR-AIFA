/* ============================================================================
 * Tutorial del primer reporte de revisión. El cursor, la tarjeta y el bloqueo
 * del envío están en js/ui/tutorial-guiado.js.
 * ==========================================================================*/
(function () {
    'use strict';

    var form = document.getElementById('report-form');
    var boton = document.getElementById('tutorial-reporte-btn');
    var T = window.MHRTutorial;
    if (!form || !boton || !T) return;

    var $ = T.$, visible = T.visible, dormir = T.dormir, angosta = T.angosta;
    var apuntar = T.apuntar, tocar = T.tocar, poner = T.poner, escribir = T.escribir;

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

    async function elegirItem() {
        var frecuente = $('.cr-frecuentes .cr-boton');
        if (frecuente) await tocar(function () { return frecuente; });
        else {
            var lista = document.querySelector('.item-combo-row select');
            await apuntar($('.item-combo-row'));
            var primero = T.activo() && lista && Array.prototype.filter.call(lista.options, function (o) { return o.value; })[0];
            if (!primero) return;
            lista.value = primero.value;
            lista.dispatchEvent(new Event('change', { bubbles: true }));
        }
        await dormir(300);
    }

    function vacio() {
        return !document.querySelector('#item-selected-container .dynamic-item-card') &&
            !form.querySelector('input[name="tipo_inspeccion"]:checked, input[name="turno"]:checked, input[name="pista"]:checked') &&
            ['report-afac-name', 'report-area-rep', 'report-area-rep-name', 'report-notas-generales'].every(function (id) {
                return !document.getElementById(id).value.trim();
            });
    }

    var tutorial = T.crear({
        form: form, boton: boton, pasos: PASOS, vacio: vacio,
        enCurso: 'mhr_tutorial_en_curso', visto: 'mhr_tutorial_reporte_v1',
        titulo: 'Cómo llenar un reporte',
        oferta: '¿Es tu primer reporte aquí?',
        fin: {
            titulo: 'Ya sabes llenar un reporte',
            texto: 'Borro la práctica y dejo el formulario limpio. Si quieres repasarlo, toca <b>Ver tutorial</b> al inicio.',
            boton: 'Empezar mi reporte'
        },
        impide: function () {
            if (!vacio()) return 'Ya tienes datos en el formulario. Genera ese reporte o límpialo para ver el tutorial.';
            return document.querySelector('.item-combo-row') ? '' : 'Espera a que cargue la lista de ítems y vuelve a intentarlo.';
        },
        limpiar: function () {
            document.getElementById('clear-all-btn').click();
            if (firmasAbiertas()) window.toggleFirmas();
        }
    });
    window.addEventListener('mhr:borrador-listo', function () { tutorial.recuperar(); tutorial.ofrecer(); });
})();
