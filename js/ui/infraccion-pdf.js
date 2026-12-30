/* ============================================================================
 * PDF del reporte de infracción (Anexo 3), igual al formato en papel.
 * Se arma en el equipo con jsPDF y se descarga: no se sube a ningún lado.
 * Las fotos, si hay, van en una segunda hoja.
 * Lo usa js/pages/infracciones-page.js.
 * ==========================================================================*/
(function () {
    'use strict';

    var logo = null;
    function cargarLogo() {
        if (logo) return Promise.resolve(logo);
        return new Promise(function (resolve) {
            var img = new Image();
            img.onload = function () {
                var c = document.createElement('canvas');
                c.width = img.naturalWidth; c.height = img.naturalHeight;
                c.getContext('2d').drawImage(img, 0, 0);
                try { logo = { src: c.toDataURL('image/png'), w: img.naturalWidth, h: img.naturalHeight }; } catch (e) { logo = null; }
                resolve(logo);
            };
            img.onerror = function () { resolve(null); };
            img.src = './logo.png';
        });
    }

    function dos(n) { return String(n).padStart(2, '0'); }
    function fechaCorta(iso) { if (!iso) return ''; var p = String(iso).slice(0, 10).split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
    function fechaHora(ts) {
        var d = ts ? new Date(ts) : new Date();
        return dos(d.getDate()) + '/' + dos(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + dos(d.getHours()) + ':' + dos(d.getMinutes());
    }

    async function descargar(r, cat) {
        var jsPDF = window.jspdf && window.jspdf.jsPDF;
        if (!jsPDF) throw new Error('Falta la herramienta de PDF. Recarga la página con conexión.');
        var img = await cargarLogo();
        var doc = new jsPDF({ unit: 'mm', format: 'letter', orientation: 'portrait' });
        var X = 14, W = 187.9, y = 10;
        var F = cat.formato;
        var marcados = {};
        (r.conceptos || []).forEach(function (n) { marcados[n] = true; });

        doc.setDrawColor(40); doc.setLineWidth(0.3); doc.setTextColor(20);

        // Folio
        doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5);
        doc.text('Folio: ' + (r.folio || 'pendiente de asignar'), X + W, y + 2, { align: 'right' });
        y += 4;

        // Encabezado
        var hEnc = 22, wLogo = 62;
        doc.rect(X, y, W, hEnc);
        doc.line(X + wLogo, y, X + wLogo, y + hEnc);
        if (img) {
            var alto = hEnc - 3, ancho = alto * img.w / img.h;
            if (ancho > wLogo - 4) { ancho = wLogo - 4; alto = ancho * img.h / img.w; }
            doc.addImage(img.src, 'PNG', X + (wLogo - ancho) / 2, y + (hEnc - alto) / 2, ancho, alto);
        }
        var cx = X + wLogo + (W - wLogo) / 2;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
        doc.text('Aeropuerto Internacional', cx, y + 7, { align: 'center' });
        doc.text('"FELIPE ÁNGELES"', cx, y + 12, { align: 'center' });
        doc.line(X + wLogo, y + 14.5, X + W, y + 14.5);
        doc.text('GERENCIA DE SEGURIDAD OPERACIONAL', cx, y + 19.2, { align: 'center' });
        y += hEnc + 5;

        doc.setFont('helvetica', 'bold'); doc.setFontSize(9);
        doc.text('ANEXO 3', X + W / 2, y, { align: 'center' });
        y += 4;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.6);
        var leyenda = doc.splitTextToSize(F.leyenda, W);
        doc.text(leyenda, X, y, { maxWidth: W, align: 'justify', lineHeightFactor: 1.25 });
        y += leyenda.length * 3.35 + 4;

        // Datos
        function campo(etiqueta, valor, x, ancho, yy) {
            doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
            doc.text(etiqueta, x, yy);
            var w = doc.getTextWidth(etiqueta) + 1.5;
            doc.setLineWidth(0.2);
            doc.line(x + w, yy + 0.8, x + ancho, yy + 0.8);
            doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5);
            var lineas = doc.splitTextToSize(String(valor || ''), ancho - w - 1);
            doc.text(lineas[0] || '', x + w + 1, yy - 0.3);
            return lineas;
        }
        campo('Fecha:', fechaCorta(r.fecha), X, 50, y);
        campo('Hora:', String(r.hora || '').slice(0, 5), X + 54, 38, y);
        campo('No. TIA:', r.tia || 'Sin TIA', X + 96, W - 96, y);
        y += 6.5;
        campo('Nombre del Infractor:', r.infractor, X, W, y); y += 6.5;
        campo('Nombre de la empresa o dependencia:', r.empresa, X, W, y); y += 6.5;
        campo('Lugar de la infracción:', r.lugar, X, W, y); y += 6.5;
        var resto = campo('Infracción:', r.infraccion || '', X, W, y);
        if (resto.length > 1) {
            y += 5.5;
            doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5);
            var siguiente = doc.splitTextToSize(resto.slice(1).join(' '), W - 2);
            doc.setLineWidth(0.2); doc.line(X, y + 0.8, X + W, y + 0.8);
            doc.text(siguiente[0], X + 1, y - 0.3);
        }
        y += 6;

        // Conceptos de sanción, en dos columnas como el formato
        var gap = 4, wCol = (W - gap) / 2, wMarca = 15, wTexto = wCol - wMarca;
        var tam = 6.8, interl = 2.75, relleno = 1.0;
        function tabla(x, desde, hasta) {
            var yy = y;
            doc.setLineWidth(0.25);
            doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
            doc.rect(x, yy, wTexto, 8); doc.rect(x + wTexto, yy, wMarca, 8);
            doc.text('Concepto de sanción', x + wTexto / 2, yy + 5, { align: 'center' });
            doc.setFontSize(6.6);
            doc.text(['Marque', 'con una X'], x + wTexto + wMarca / 2, yy + 3.3, { align: 'center', lineHeightFactor: 1.1 });
            yy += 8;
            cat.conceptos.slice(desde - 1, hasta).forEach(function (c) {
                doc.setFont('helvetica', 'normal'); doc.setFontSize(tam);
                var lineas = doc.splitTextToSize(c[0] + '.- ' + c[1], wTexto - 2.4);
                var h = lineas.length * interl + relleno * 2;
                doc.rect(x, yy, wTexto, h); doc.rect(x + wTexto, yy, wMarca, h);
                doc.text(lineas, x + 1.2, yy + relleno + 2.1, { lineHeightFactor: 1.15 });
                if (marcados[c[0]]) {
                    doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
                    doc.text('X', x + wTexto + wMarca / 2, yy + h / 2 + 1.6, { align: 'center' });
                }
                yy += h;
            });
            return yy;
        }
        var fin = Math.max(tabla(X, 1, 17), tabla(X + wCol + gap, 18, 34));
        y = fin + 4;

        // Firmas
        var hFirma = 17;
        function firma(x, imagen, linea1, linea2, texto) {
            if (imagen) {
                try { doc.addImage(imagen, 'PNG', x + 8, y, wCol - 16, hFirma); } catch (e) { }
            } else if (texto) {
                doc.setFont('helvetica', 'italic'); doc.setFontSize(8);
                doc.text(doc.splitTextToSize(texto, wCol - 10), x + wCol / 2, y + hFirma / 2, { align: 'center' });
            }
            doc.setLineWidth(0.3);
            doc.line(x + 2, y + hFirma + 1, x + wCol - 2, y + hFirma + 1);
            doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
            doc.text(linea1, x + wCol / 2, y + hFirma + 4.6, { align: 'center' });
            doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
            doc.text(doc.splitTextToSize(linea2 || '', wCol - 4)[0] || '', x + wCol / 2, y + hFirma + 8.4, { align: 'center' });
        }
        firma(X, r.firma_oficial, 'Nombre y firma del Oficial de Operación', r.oficial);
        var quien = r.firmante === 'superior' ? 'Firmó su superior jerárquico: ' + (r.superior || '')
            : (r.firmante === 'nadie' ? 'Se negó a firmar' : r.infractor);
        firma(X + wCol + gap, r.firma_infractor, 'Firma del infractor / Superior jerárquico', quien,
            r.firmante === 'nadie' ? 'Se negó a firmar. Pendiente la firma de su superior jerárquico.' : '');
        y += hFirma + 13;

        doc.setFontSize(8.6);
        doc.setFont('helvetica', 'bold');
        doc.text('Nota:', X, y);
        var wNota = doc.getTextWidth('Nota: ');
        doc.setFont('helvetica', 'normal');
        var nota = doc.splitTextToSize(F.nota, W - wNota);
        doc.text(nota, X + wNota, y, { lineHeightFactor: 1.2 });
        y += nota.length * 3.7 + 3;

        // Pie del formato
        var c1 = 52, c2 = 88, c3 = W - c1 - c2, hPie = 13;
        doc.setLineWidth(0.25);
        doc.rect(X, y, c1, hPie); doc.rect(X + c1, y, c2, hPie); doc.rect(X + c1 + c2, y, c3, hPie);
        doc.line(X, y + 7.5, X + c1 + c2, y + 7.5);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.4);
        doc.text('Enmienda 20', X + c1 / 2, y + 4.6, { align: 'center' });
        doc.text('Fecha de aplicación: ' + F.aplicacion, X + c1 / 2, y + 11, { align: 'center' });
        doc.setFontSize(6.6);
        doc.text(doc.splitTextToSize(F.capitulo, c2 - 4), X + c1 + c2 / 2, y + 3, { align: 'center', lineHeightFactor: 1.1 });
        doc.setFontSize(7.4);
        doc.text(F.pagina, X + c1 + c2 / 2, y + 11, { align: 'center' });
        doc.text('Primera publicación', X + c1 + c2 + c3 / 2, y + 5, { align: 'center' });
        doc.text('Fecha ' + F.publicacion, X + c1 + c2 + c3 / 2, y + 9.5, { align: 'center' });
        y += hPie + 4;

        doc.setFontSize(6.6); doc.setTextColor(110);
        var pie = (r.folio ? 'Folio ' + r.folio : 'Folio pendiente de asignar') + ' · Capturado en MHR el ' + fechaHora(r.creado_en) +
            (r.firmado_en && r.firmante === 'superior' ? ' · Firma del superior: ' + fechaHora(r.firmado_en) : '') +
            ' · Formato ' + (r.formato || F.nombre);
        doc.text(doc.splitTextToSize(pie, W)[0], X, y);

        // Fotos en su propia hoja: el formato queda idéntico al de papel
        var fotos = (cat.fotos || []).filter(function (f) { return f.imagen; });
        if (fotos.length) {
            doc.addPage();
            doc.setTextColor(20);
            doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
            doc.text('Anexo fotográfico', X, 16);
            doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
            doc.text('Folio: ' + (r.folio || 'pendiente de asignar'), X + W, 16, { align: 'right' });
            doc.text(doc.splitTextToSize(r.infractor + ' · ' + (r.tia ? 'TIA ' + r.tia : 'Sin TIA') + ' · ' + fechaCorta(r.fecha), W)[0], X, 22);
            var yf = 32;
            fotos.forEach(function (f) {
                var p = doc.getImageProperties(f.imagen);
                var k = Math.min(W / p.width, 104 / p.height);
                doc.setFont('helvetica', 'bold'); doc.setFontSize(9);
                doc.text(f.titulo, X, yf);
                doc.addImage(f.imagen, 'JPEG', X + (W - p.width * k) / 2, yf + 3, p.width * k, p.height * k);
                yf += 118;
            });
            doc.setPage(1);
        }

        if (r.anulada_en) {
            doc.setTextColor(200, 30, 30);
            doc.setFont('helvetica', 'bold'); doc.setFontSize(64);
            doc.saveGraphicsState();
            if (doc.GState) doc.setGState(new doc.GState({ opacity: 0.18 }));
            doc.text('ANULADO', 108, 160, { align: 'center', angle: 35 });
            doc.restoreGraphicsState();
            doc.setFontSize(8);
            doc.text('ANULADO el ' + fechaHora(r.anulada_en) + '. Motivo: ' + (r.motivo_anulacion || ''), X, 8.5);
        }

        doc.save((r.folio || 'infraccion-sin-folio') + '.pdf');
    }

    window.MHRInfraccionPdf = { descargar: descargar };
})();
