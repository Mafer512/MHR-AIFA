/* ============================================================================
 * Tutorial del reporte de infracción (Anexo 3). El cursor, la tarjeta y el
 * bloqueo del envío están en js/ui/tutorial-guiado.js.
 *
 * La persona del ejemplo es inventada y sólo existe durante la práctica: no se
 * usan ni se muestran datos de personas reales.
 * ==========================================================================*/
(function () {
    'use strict';

    var form = document.getElementById('inf-form');
    var boton = document.getElementById('tutorial-infracciones-btn');
    var T = window.MHRTutorial, I = window.MHRInfracciones;
    if (!form || !boton || !T || !I) return;

    var $ = T.$;
    function caja(id) { return function () { var el = $('#' + id); return el && el.closest('.inf-campo'); }; }
    function buscarConcepto(texto) {
        var el = document.getElementById('inf-buscar-concepto');
        el.value = texto;
        el.dispatchEvent(new Event('input', { bubbles: true }));
    }

    var PASOS = [
        {
            ver: '#inf-form .inf-rejilla', titulo: 'Fecha, hora y TIA',
            texto: 'La fecha y la hora ya están puestas; cámbialas si la infracción fue antes. Escribe el <b>número de TIA</b> tal como viene en la credencial. Si no la tiene, déjalo vacío.'
        },
        {
            ver: function () { return $('#inf-sugerencias') || caja('inf-infractor')(); }, titulo: 'Escribe el nombre',
            texto: 'Si la persona ya tiene infracciones, aparece aquí con su TIA, su empresa y cuántos reportes lleva. También la encuentra si escribes la TIA.',
            accion: function () { return T.escribir('#inf-infractor', 'Persona Ej'); }
        },
        {
            ver: function () { return $('#inf-antecedentes') || $('#inf-sugerencias') || caja('inf-infractor')(); }, titulo: 'Elige a la persona',
            texto: 'Al tocarla se llenan su nombre, su TIA y su empresa, y sus reportes se cuentan juntos. Si no es ella, toca <b>No, es otra persona</b>.',
            accion: function () { return T.tocar(function () { return $('.inf-sugerida'); }); }
        },
        {
            ver: caja('inf-lugar'), titulo: 'Lugar',
            texto: 'Di en qué parte ocurrió, con el detalle suficiente para ubicarla.',
            accion: function () { return T.escribir('#inf-lugar', 'Plataforma de carga, posición 5'); }
        },
        {
            ver: caja('inf-infraccion'), titulo: 'Qué pasó',
            texto: 'Describe la infracción y anota el vehículo o la matrícula.',
            accion: function () { return T.escribir('#inf-infraccion', 'Ejemplo: circulaba a exceso de velocidad'); }
        },
        {
            ver: function () { return $(T.angosta() ? '#inf-fotos [data-foto="tia"]' : '#inf-fotos'); }, titulo: 'Fotografías',
            texto: 'Toma la foto de la <b>TIA</b> y la de la <b>unidad infractora</b>. Revisa que se lean los números. Son opcionales y salen en la segunda hoja del PDF.'
        },
        {
            ver: function () { return $('.inf-concepto.marcado') || $('.inf-conceptos-cab'); }, titulo: 'Concepto de sanción',
            texto: 'Busca por palabra y marca uno o más de los 34 conceptos del formato. Aquí busqué "velocidad".',
            accion: async function () {
                await T.escribir('#inf-buscar-concepto', 'velocidad');
                if (!T.activo()) return;
                buscarConcepto('velocidad');
                await T.tocar(function () { return $('.inf-concepto'); });
            }
        },
        {
            ver: '#inf-form .inf-opciones', titulo: '¿Quién firma?',
            texto: 'Lo normal es <b>El infractor</b>. Si se niega, firma su superior jerárquico, ahí mismo o después; el concepto 1 se marca solo.'
        },
        {
            ver: function () { return $(T.angosta() ? '#inf-firma-oficial-caja' : '.inf-firmas'); }, titulo: 'Firmas',
            texto: 'Tu nombre ya está puesto. Cada quien firma con el dedo en su recuadro; <b>Borrar firma</b> la quita para repetirla.'
        },
        {
            ver: caja('inf-observaciones'), titulo: 'Observaciones internas',
            texto: 'Son para el equipo: <b>no aparecen</b> en el formato ni en el PDF.'
        },
        {
            ver: '#inf-guardar', titulo: 'Guarda el reporte',
            texto: 'Si falta algo, te dice qué. Al guardar recibe su folio y ya no se puede modificar. Sin internet queda en la tableta y se envía solo al volver la conexión. En esta práctica no se guarda nada.'
        },
        {
            ver: '.inf-pestanas', titulo: 'Consulta y seguimiento',
            texto: 'En <b>Reportes</b> los buscas y descargas el PDF. En <b>Seguimiento</b> ves cuántas infracciones lleva cada persona.'
        }
    ];

    var tutorial = T.crear({
        form: form, boton: boton, pasos: PASOS, vacio: I.vacio,
        enCurso: 'mhr_tutorial_infracciones_en_curso', visto: 'mhr_tutorial_infracciones_v1',
        titulo: 'Cómo levantar una infracción',
        oferta: '¿Es tu primera infracción aquí?',
        fin: {
            titulo: 'Ya sabes levantar una infracción',
            texto: 'Borro la práctica y dejo el formato limpio. Si quieres repasarlo, toca <b>Ver tutorial</b> al inicio.',
            boton: 'Empezar mi reporte'
        },
        impide: function () { return I.vacio() ? '' : 'Ya tienes datos en el formato. Guárdalo o límpialo para ver el tutorial.'; },
        alEmpezar: function () { I.practica(true); },
        limpiar: function () { I.practica(false); I.limpiar(); }
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-inf-vista]'), function (b) { b.addEventListener('click', T.quitarOferta); });

    window.MHRTutorialInfracciones = tutorial;
})();
