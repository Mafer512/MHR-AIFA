(function () {
    var comboList = document.getElementById('item-combo-list');
    var addBtn = document.getElementById('add-item-combo-btn');
    var selectedContainer = document.getElementById('item-selected-container');
    var stagingContainer = document.getElementById('item-staging-container');
    if (!comboList || !addBtn || !selectedContainer || !stagingContainer) return;

    comboList.style.display = 'none';
    addBtn.style.display = 'none';

    var COPIA_CATALOGO = 'mhr_catalogo_items_v1';
    var catalogTree = [];
    var itemMap = {};

    function esc(text) {
        return (text || '').toString().replace(/[&<>'"]/g, function (m) {
            return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[m];
        });
    }

    function getConditionOptionsHtml() {
        // Propias de este formato: antes se copiaban de la página y salían las de daño por fauna.
        return '<option value="">Seleccione condición</option>' + ['Satisfactorio', 'No Satisfactorio', 'N/A'].map(function (c) {
            return '<option value="' + c + '">' + c + '</option>';
        }).join('');
    }

    function getPriorityOptionsHtml() {
        var src = document.querySelector('.priority-select');
        return src ? src.innerHTML : '<option value="">Seleccione prioridad</option>';
    }

    function createComboRow(afterNode) {
        var row = document.createElement('div');
        row.className = 'item-combo-row';
        row.style.display = 'flex';
        row.style.gap = '8px';
        row.style.alignItems = 'center';
        row.style.padding = '8px 10px';
        row.style.border = '1px solid #d1dbe9';
        row.style.borderRadius = '10px';
        row.style.background = '#f8fbff';

        var select = document.createElement('select');
        select.style.flex = '1';
        select.style.maxWidth = '520px';
        select.style.padding = '8px';
        select.style.borderRadius = '8px';
        select.style.border = '1px solid #c8d8ee';
        select.style.background = '#fff';

        var placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = '-- Seleccionar item --';
        select.appendChild(placeholder);

        catalogTree.forEach(function (cat) {
            var group = document.createElement('optgroup');
            group.label = cat.nombre;
            cat.items.forEach(function (item) {
                var opt = document.createElement('option');
                opt.value = item.id;
                opt.textContent = item.nombre;
                group.appendChild(opt);
            });
            if (group.children.length > 0) select.appendChild(group);
        });

        var status = document.createElement('span');
        status.style.fontSize = '12px';
        status.style.color = '#64748b';
        status.textContent = 'Selecciona un item';

        row.appendChild(select);
        row.appendChild(status);

        select.addEventListener('change', function () {
            if (!select.value) return;
            activateItem(select.value, row);
        });

        if (afterNode && afterNode.parentNode === selectedContainer) selectedContainer.insertBefore(row, afterNode.nextSibling);
        else selectedContainer.appendChild(row);

        return row;
    }


    function ensureSingleComboRow(afterNode) {
        var rows = selectedContainer.querySelectorAll('.item-combo-row');
        if (rows.length > 0) {
            for (var i = 1; i < rows.length; i++) rows[i].remove();
            return rows[0];
        }
        return createComboRow(afterNode);
    }

    function openPrevPhotoModal(url, name) {
        var modal = document.getElementById('mhr-prev-photo-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'mhr-prev-photo-modal';
            modal.style.cssText = 'display:none;position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,0.88);align-items:center;justify-content:center;flex-direction:column;cursor:pointer;';
            modal.innerHTML =
                '<div style="position:relative;cursor:default;" onclick="event.stopPropagation()">' +
                '  <img id="mhr-prev-photo-img" src="" style="width:min(500px,92vw);height:min(500px,80vh);object-fit:contain;border-radius:10px;box-shadow:0 8px 40px rgba(0,0,0,0.6);display:block;background:#111;" alt="">' +
                '  <div id="mhr-prev-photo-name" style="color:#e5e7eb;text-align:center;margin-top:10px;font-size:13px;font-family:Arial,sans-serif;"></div>' +
                '  <button type="button" id="mhr-prev-photo-close" style="position:absolute;top:-14px;right:-14px;width:34px;height:34px;border-radius:50%;background:#ef4444;color:#fff;border:2px solid #fff;cursor:pointer;font-size:20px;line-height:1;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.4);">×</button>' +
                '</div>';
            document.body.appendChild(modal);
            document.getElementById('mhr-prev-photo-close').addEventListener('click', function () {
                modal.style.display = 'none';
            });
            modal.addEventListener('click', function () { modal.style.display = 'none'; });
            document.addEventListener('keydown', function (e) {
                if (e.key === 'Escape' && modal.style.display !== 'none') modal.style.display = 'none';
            });
        }
        document.getElementById('mhr-prev-photo-img').src = url;
        document.getElementById('mhr-prev-photo-img').alt = name || '';
        document.getElementById('mhr-prev-photo-name').textContent = name || '';
        modal.style.display = 'flex';
    }

    // Dos hallazgos del mismo ítem son tarjetas distintas: cada una con sus fotos.
    function nuevaClaveFotos(itemId) {
        var usadas = Array.prototype.map.call(selectedContainer.querySelectorAll('.dynamic-item-card'), function (c) {
            return c.dataset.fotosKey;
        });
        var clave = String(itemId), n = 1;
        while (usadas.indexOf(clave) !== -1) clave = itemId + '#' + (++n);
        window.itemPhotos = window.itemPhotos || {};
        window.itemPhotos[clave] = [];
        return clave;
    }

    function buildItemCard(item, prefill) {
        prefill = prefill || {};
        var followupStatus = prefill.followup_status || '';
        var followupObs = prefill.followup_observaciones || '';
        var previousPhotos = prefill.previousPhotos || [];
        if (!item) return;

        // HTML de miniaturas de fotos anteriores (o mensaje de fallback)
        var prevPhotosHtml;
        if (previousPhotos.length > 0) {
            prevPhotosHtml = '<div class="prev-photos-block" style="margin:8px 0;padding:8px 10px;background:#f3f4f6;border-radius:8px;border:1px dashed #d1d5db;">' +
                '<span style="font-size:12px;color:#6b7280;display:block;margin-bottom:6px;">📷 Fotos del reporte anterior (' + previousPhotos.length + '):</span>' +
                '<div style="display:flex;flex-wrap:wrap;gap:6px;">';
            previousPhotos.forEach(function (p) {
                prevPhotosHtml += '<img src="' + esc(p.url) + '" data-prev-url="' + esc(p.url) + '" data-prev-name="' + esc(p.name) + '" ' +
                    'class="prev-photo-thumb" ' +
                    'style="width:300px;height:300px;object-fit:cover;border-radius:6px;border:2px solid #d1d5db;cursor:pointer;transition:border-color 0.15s,transform 0.15s;" ' +
                    'title="' + esc(p.name) + ' — clic para ampliar">';
            });
            prevPhotosHtml += '</div></div>';
        } else {
            prevPhotosHtml = '<div style="margin:8px 0;padding:8px 10px;background:#f3f4f6;border-radius:8px;border:1px dashed #d1d5db;"><span style="font-size:13px;color:#6b7280;">📷 Las fotos se registraron en el reporte anterior.</span></div>';
        }

        var hallazgoOptions = '<option value="">Seleccione hallazgo</option>';
        var _seenHallazgos = {};
        (item.hallazgos || []).forEach(function (h) {
            var key = String(h.nombre || '').trim().toLowerCase();
            if (!key || _seenHallazgos[key]) return;
            _seenHallazgos[key] = true;
            hallazgoOptions += '<option value="' + esc(h.nombre) + '">' + esc(h.nombre) + '</option>';
        });
        hallazgoOptions += '<option value="Otro">Otro</option>';

        var isPrefilled = !!prefill.is_prefilled_from_previous;
        var card = document.createElement('div');
        card.className = 'item-card dynamic-item-card';
        card.dataset.itemCatalogId = item.id;
        card.dataset.fotosKey = nuevaClaveFotos(item.id);
        card.dataset.itemNombre = esc(item.categoria) + ' / ' + esc(item.nombre);
        if (isPrefilled) card.dataset.prefilled = '1';
        
        // Estilos mejorados para ítems heredados
        if (isPrefilled) {
          card.style.border = '2px solid #f59e0b';
          card.style.borderRadius = '10px';
          card.style.background = '#fffbeb';
          card.style.padding = '0';
          card.style.boxShadow = '0 2px 6px rgba(0,0,0,0.07)';
          card.style.overflow = 'hidden';
        } else {
          card.style.border = '1px solid #d1dbe9';
          card.style.borderRadius = '10px';
          card.style.background = '#ffffff';
          card.style.padding = '10px';
        }

        // ── For prefilled cards, build a collapsible summary row + hidden detail body ──
        if (isPrefilled) {
            var fechaDisplay = '';
            if (prefill.fecha_reporte) {
                // Format the date nicely: "08 jun 2026"
                var parts = prefill.fecha_reporte.toString().replace(/T.*$/, '').split(/[\/\-]/);
                var MESES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
                try {
                    // try YYYY-MM-DD or DD/MM/YYYY
                    var d, m, y;
                    if (parts[0].length === 4) { y = parts[0]; m = parseInt(parts[1],10)-1; d = parts[2]; }
                    else { d = parts[0]; m = parseInt(parts[1],10)-1; y = parts[2]; }
                    fechaDisplay = d + ' ' + MESES[m] + ' ' + y;
                } catch (e) { fechaDisplay = prefill.fecha_reporte; }
            }

            // Summary row (always visible, acts as toggle)
            var summaryEl = document.createElement('div');
            summaryEl.className = 'item-card-toggle';
            summaryEl.style.cssText = 'display:flex;align-items:center;gap:10px;padding:10px 12px;cursor:pointer;user-select:none;';
            summaryEl.innerHTML =
                '<span style="font-size:16px;transition:transform .2s;" class="pf-chevron">▶</span>' +
                '<div style="flex:1;min-width:0;">' +
                    '<div style="font-weight:600;font-size:13px;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' +
                        esc(item.categoria) + ' / ' + esc(item.nombre) +
                    '</div>' +
                    (fechaDisplay ? '<div style="font-size:11px;color:#92400e;margin-top:1px;">📅 Reporte: ' + esc(fechaDisplay) + '</div>' : '') +
                    (prefill.hallazgo ? '<div style="font-size:11px;color:#64748b;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">🔎 ' + esc(prefill.hallazgo) + '</div>' : '') +
                '</div>' +
                '<span style="font-size:11px;font-weight:600;padding:3px 8px;border-radius:99px;background:#fef3c7;color:#92400e;white-space:nowrap;flex-shrink:0;">⏳ Pendiente</span>';
            card.appendChild(summaryEl);

            // Detail body (starts hidden)
            var bodyEl = document.createElement('div');
            bodyEl.className = 'item-card-body';
            bodyEl.style.cssText = 'display:none;padding:12px;border-top:1px solid #fde68a;background:linear-gradient(135deg,#fffbeb,#fef3c7);';

            bodyEl.innerHTML =
                '<div style="background:#f59e0b;color:white;padding:5px 10px;border-radius:6px;font-size:12px;font-weight:600;margin-bottom:10px;display:inline-block;">📋 ÍTEM DE SEGUIMIENTO (Reporte Anterior)</div>' +
                '<div style="background:#fef3c7;border:1px solid #f59e0b;border-radius:6px;padding:6px 10px;margin-bottom:10px;font-size:12px;color:#92400e;">🔒 Datos de solo lectura. Solo puedes modificar el <strong>Estado de Seguimiento</strong>.</div>' +
                '<div style="margin-bottom:8px;"><div style="font-size:12px;color:#92400e;font-weight:600;margin-bottom:4px;">📍 Ubicación registrada</div><div style="display:flex;gap:6px;align-items:center;"><input type="text" name="dynamic_lugar" class="dynamic-lugar" readonly style="flex:1;background:#fef3c7;color:#374151;cursor:default;border:1px solid #f59e0b;padding:6px 8px;border-radius:6px;font-size:13px;"><button type="button" class="btn-compare-loc" style="padding:6px 12px;background:#0ea5e9;color:white;border:none;border-radius:6px;cursor:pointer;font-size:13px;white-space:nowrap;font-weight:500;flex-shrink:0;">🗺️ Comparar</button></div></div>' +
                '<label>Hallazgo: <select class="dynamic-hallazgo" disabled style="background:#f3f4f6;color:#6b7280;">' + hallazgoOptions + '</select></label><br>' +
                '<input type="text" class="dynamic-hallazgo-otro" placeholder="Especifique otro hallazgo" style="display:none; width:100%; margin:6px 0;" disabled>' +
                '<label>Condición: <select class="condicion-select dynamic-condicion" disabled style="background:#f3f4f6;color:#6b7280;">' + getConditionOptionsHtml() + '</select></label><br>' +
                prevPhotosHtml +
                '<label>Observaciones:<br><textarea class="dynamic-observaciones" rows="3" disabled style="background:#f3f4f6;color:#6b7280;resize:none;">' + esc(prefill.observaciones || '') + '</textarea></label><br>' +
                '<div style="background:#f3f4f6;padding:10px;border-radius:8px;border-left:4px solid #f59e0b;margin:10px 0;">' +
                    '<div style="font-weight:600;color:#92400e;margin-bottom:8px;">✅ ESTADO DE SEGUIMIENTO</div>' +
                    '<label style="display:block;margin-bottom:8px;">¿Cuál es el estado de este ítem?<br>' +
                        '<select class="dynamic-followup-status" style="width:100%;padding:8px;margin-top:4px;border:2px solid #f59e0b;border-radius:6px;background:white;" required>' +
                            '<option value="" disabled selected>Seleccione estado</option>' +
                            '<option value="Atendido satisfactoriamente"' + (followupStatus === 'Atendido satisfactoriamente' ? ' selected' : '') + '>✓ Atendido satisfactoriamente</option>' +
                            '<option value="Sigue activo"' + (followupStatus === 'Sigue activo' ? ' selected' : '') + '>◆ Sigue activo / Pendiente</option>' +
                        '</select>' +
                    '</label>' +
                    '<label style="display:block;">Observaciones de seguimiento:<br><textarea class="dynamic-followup-observaciones" rows="2" style="width:100%;padding:6px;margin-top:4px;border:1px solid #d1d5db;border-radius:6px;">' + esc(followupObs) + '</textarea></label>' +
                '</div>' +
                '<input type="hidden" class="dynamic-historial-json" value="' + esc(prefill.historial_json || '') + '">' +
                '<label>Prioridad: <select class="priority-select dynamic-prioridad" disabled style="background:#f3f4f6;color:#6b7280;">' + getPriorityOptionsHtml() + '</select></label><br>' +
                '<label>Código de Seguimiento: <input type="text" class="dynamic-codigo" value="' + esc(prefill.codigo || '') + '" readonly style="background:#f3f4f6;color:#6b7280;"></label>' +
                '<div class="dynamic-photo-upload-area" style="margin:12px 0 4px;border:2px solid #dc2626;border-radius:10px;padding:10px;background:#fff5f5;">' +
                    '<div style="font-size:13px;font-weight:600;color:#dc2626;margin-bottom:4px;">📷 Nueva Evidencia de Seguimiento <span style="font-weight:700;color:#dc2626;">* (requerida)</span></div>' +
                    '<div style="font-size:12px;color:#7c3aed;background:#f5f3ff;border:1px solid #c4b5fd;border-radius:6px;padding:5px 8px;margin-bottom:8px;">ℹ️ Para dar continuidad al reporte debes adjuntar al menos una foto nueva de este ítem.</div>' +
                    '<div style="display:flex;gap:10px;">' +
                        '<label style="flex:1;text-align:center;border:2px dashed #3b82f6;color:#1d4ed8;border-radius:8px;padding:8px 10px;cursor:pointer;font-size:15px;">📁 Archivo<input type="file" class="dynamic-evidencias dynamic-evidencias-file" multiple accept="image/*" style="display:none;"></label>' +
                        '<label style="flex:1;text-align:center;border:2px dashed #10b981;color:#065f46;border-radius:8px;padding:8px 10px;cursor:pointer;font-size:15px;">📸 Foto<input type="file" class="dynamic-evidencias dynamic-evidencias-camera" accept="image/*" capture="environment" style="display:none;"></label>' +
                    '</div>' +
                    '<div class="dynamic-photo-previews" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;"></div>' +
                '</div>';

            card.appendChild(bodyEl);

            // Toggle expand/collapse on summary click
            summaryEl.addEventListener('click', function () {
                var isOpen = bodyEl.style.display !== 'none';
                bodyEl.style.display = isOpen ? 'none' : 'block';
                summaryEl.querySelector('.pf-chevron').style.transform = isOpen ? '' : 'rotate(90deg)';
            });

            // Wire up internal elements after appending
            var hallSel = bodyEl.querySelector('.dynamic-hallazgo');
            var hallOther = bodyEl.querySelector('.dynamic-hallazgo-otro');
            if (hallSel) hallSel.addEventListener('change', function () {
                hallOther.style.display = hallSel.value === 'Otro' ? 'block' : 'none';
                if (hallSel.value !== 'Otro') hallOther.value = '';
            });

            var compareBtn = bodyEl.querySelector('.btn-compare-loc');
            var lugarInput = bodyEl.querySelector('.dynamic-lugar');
            if (compareBtn && lugarInput) {
                compareBtn.addEventListener('click', function () {
                    if (window.openMapComparison) window.openMapComparison(lugarInput.value);
                });
            }

            // Set prefill values in the hidden body
            if (lugarInput && prefill.lugar) lugarInput.value = prefill.lugar;
            if (hallSel && prefill.hallazgo) {
                var hasOpt = Array.prototype.slice.call(hallSel.options || []).some(function (o) { return o.value === prefill.hallazgo; });
                if (hasOpt) hallSel.value = prefill.hallazgo;
                else { hallSel.value = 'Otro'; hallOther.style.display = 'block'; hallOther.value = prefill.hallazgo; }
            }
            var condSel = bodyEl.querySelector('.dynamic-condicion');
            if (condSel && prefill.condicion) condSel.value = prefill.condicion;
            var prioSel = bodyEl.querySelector('.dynamic-prioridad');
            if (prioSel && prefill.prioridad) prioSel.value = prefill.prioridad;

            // Bind photo inputs
            bindDynamicPhotoInputs(card, card.dataset.fotosKey);

            // Bind prev photo thumbnails
            if (previousPhotos.length > 0) {
                var thumbs = card.querySelectorAll('.prev-photo-thumb');
                Array.prototype.forEach.call(thumbs, function (thumb) {
                    thumb.addEventListener('mouseenter', function () { thumb.style.borderColor = '#0ea5e9'; thumb.style.transform = 'scale(1.08)'; });
                    thumb.addEventListener('mouseleave', function () { thumb.style.borderColor = '#d1d5db'; thumb.style.transform = ''; });
                    thumb.addEventListener('click', function () {
                        openPrevPhotoModal(thumb.getAttribute('data-prev-url'), thumb.getAttribute('data-prev-name'));
                    });
                });
            }

            return card;
        }

        // ── Non-prefilled card (original logic) ──
        card.innerHTML =
            '<button type="button" class="btn btn-ghost item-card-toggle" style="margin-bottom:8px;">▼ ' + esc(item.categoria) + ' / ' + esc(item.nombre) + '</button>' +
            '<div class="item-card-body">' +
            '  <label>Lugar: <input type="text" name="dynamic_lugar" class="dynamic-lugar" placeholder="Toca para elegir en el mapa"></label><br>' +
            '  <label>Hallazgo: <select class="dynamic-hallazgo">' + hallazgoOptions + '</select></label><br>' +
            '  <input type="text" class="dynamic-hallazgo-otro" placeholder="Especifique otro hallazgo" style="display:none; width:100%; margin:6px 0;">' +
            '  <label>Condición: <select class="condicion-select dynamic-condicion">' + getConditionOptionsHtml() + '</select></label><br>' +
            '  <div class="dynamic-photo-upload-area" style="margin:10px 0;">' +
            '    <div style="font-size:13px;color:#374151;margin-bottom:4px;">📷 Evidencia Fotográfica <span style="color:#6b7280;">(opcional)</span></div>' +
            '    <div style="display:flex;gap:10px;">' +
            '      <label style="flex:1;text-align:center;border:2px dashed #3b82f6;color:#1d4ed8;border-radius:8px;padding:8px 10px;cursor:pointer;font-size:15px;">📁 Archivo<input type="file" class="dynamic-evidencias dynamic-evidencias-file" multiple accept="image/*" style="display:none;"></label>' +
            '      <label style="flex:1;text-align:center;border:2px dashed #10b981;color:#065f46;border-radius:8px;padding:8px 10px;cursor:pointer;font-size:15px;">📸 Foto<input type="file" class="dynamic-evidencias dynamic-evidencias-camera" accept="image/*" capture="environment" style="display:none;"></label>' +
            '    </div>' +
            '    <div class="dynamic-photo-previews" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;"></div>' +
            '  </div>' +
            '  <label>Observaciones:<br><textarea class="dynamic-observaciones" rows="3"></textarea></label><br>' +
            '  <input type="hidden" class="dynamic-historial-json" value="">' +
            '  <label>Prioridad: <select class="priority-select dynamic-prioridad">' + getPriorityOptionsHtml() + '</select></label><br>' +
            '  <label>Código de Seguimiento: <input type="text" class="dynamic-codigo"></label>' +
            '</div>' +
            '<button type="button" class="btn btn-ghost dynamic-remove" style="margin-top:8px;">🗑️ Eliminar item</button>' +
            '<div class="item-card-actions" style="margin-top:8px;"><button type="button" class="btn btn-ghost dynamic-add-next">➕ Agregar Item</button></div>';

        var toggle = card.querySelector('.item-card-toggle');
        var body = card.querySelector('.item-card-body');
        toggle.addEventListener('click', function () {
            var collapse = body.style.display !== 'none';
            body.style.display = collapse ? 'none' : 'block';
            toggle.textContent = (collapse ? '▶ ' : '▼ ') + item.categoria + ' / ' + item.nombre;
        });

        var hallSel = card.querySelector('.dynamic-hallazgo');
        var hallOther = card.querySelector('.dynamic-hallazgo-otro');
        hallSel.addEventListener('change', function () {
            hallOther.style.display = hallSel.value === 'Otro' ? 'block' : 'none';
            if (hallSel.value !== 'Otro') hallOther.value = '';
        });

        bindDynamicLugarInput(card.querySelector('.dynamic-lugar'));
        bindDynamicPhotoInputs(card, card.dataset.fotosKey);

        var removeBtn = card.querySelector('.dynamic-remove');
        if (removeBtn) {
            removeBtn.addEventListener('click', function () {
                if (!window.confirm('¿Deseas eliminar este ITEM de la lista actual?')) return;
                card.remove();
                delete window.itemPhotos[card.dataset.fotosKey];
                ensureSingleComboRow();
            });
        }

        var addNextBtn = card.querySelector('.dynamic-add-next');
        if (addNextBtn) {
            addNextBtn.addEventListener('click', function () {
                var actionsEl = card.querySelector('.item-card-actions');
                if (actionsEl) actionsEl.remove();
                ensureSingleComboRow(card);
            });
        }

        if (window.MHRCapturaRapida) window.MHRCapturaRapida.mejorar(card);
        return card;
    }

    function activateItem(itemId, comboRow) {
        var item = itemMap[itemId];
        if (!item) return;
        var card = buildItemCard(item, {});
        comboRow.replaceWith(card);
    }


    function bindDynamicLugarInput(input) {
        if (!input) return;
        input.readOnly = true;
        input.style.cursor = 'pointer';
        input.style.pointerEvents = 'auto';
        input.addEventListener('click', function (e) {
            e.preventDefault();
            if (window.openMapPicker) window.openMapPicker(input);
        });
    }

    function renderDynamicPhotoPreviews(card, itemId) {
        var previewsDiv = card.querySelector('.dynamic-photo-previews');
        if (!previewsDiv) return;
        var photos = (window.itemPhotos && window.itemPhotos[itemId]) || [];
        previewsDiv.innerHTML = '';
        photos.forEach(function (photo, idx) {
            var wrap = document.createElement('div');
            wrap.style.position = 'relative';
            var img = document.createElement('img');
            img.src = photo.dataURL;
            img.style.width = '84px'; img.style.height = '84px'; img.style.objectFit = 'cover'; img.style.borderRadius = '8px'; img.style.border = '1px solid #cbd5e1';
            var rm = document.createElement('button');
            rm.type = 'button'; rm.textContent = '×';
            rm.style.position='absolute'; rm.style.top='-6px'; rm.style.right='-6px'; rm.style.width='22px'; rm.style.height='22px'; rm.style.borderRadius='999px'; rm.style.border='none'; rm.style.background='#ef4444'; rm.style.color='#fff'; rm.style.cursor='pointer';
            rm.addEventListener('click', function () {
                if (!window.itemPhotos || !window.itemPhotos[itemId]) return;
                window.itemPhotos[itemId].splice(idx, 1);
                renderDynamicPhotoPreviews(card, itemId);
            });
            wrap.appendChild(img); wrap.appendChild(rm);
            previewsDiv.appendChild(wrap);
        });
    }

    function bindDynamicPhotoInputs(card, itemId) {
        window.itemPhotos = window.itemPhotos || {};
        window.itemPhotos[itemId] = window.itemPhotos[itemId] || [];
        var inputs = card.querySelectorAll('.dynamic-evidencias');
        Array.prototype.forEach.call(inputs, function (input) {
            input.addEventListener('change', function () {
                var files = Array.prototype.slice.call(input.files || []);
                if (!files.length) return;
                Promise.all(files.map(window.MHRFotos.leer)).then(function (fotos) {
                    fotos.forEach(function (foto) { if (foto) window.itemPhotos[itemId].push(foto); });
                    renderDynamicPhotoPreviews(card, itemId);
                    input.value = '';
                });
            });
        });
    }


    function waitForSupabaseClient(maxWaitMs) {
        maxWaitMs = typeof maxWaitMs === 'number' ? maxWaitMs : 5000;
        return new Promise(function (resolve) {
            if (window.supabaseClient) { resolve(window.supabaseClient); return; }
            var elapsed = 0;
            var step = 100;
            var timer = setInterval(function () {
                elapsed += step;
                if (window.supabaseClient) {
                    clearInterval(timer);
                    resolve(window.supabaseClient);
                    return;
                }
                if (elapsed >= maxWaitMs) {
                    clearInterval(timer);
                    resolve(null);
                }
            }, step);
        });
    }
    async function loadLastReportForPista(pista) {
        var client = await waitForSupabaseClient(7000);
        if (!client || !window.MHRReportService || !pista) return;
        selectedContainer.innerHTML = '';
        var resp = await window.MHRReportService.getLatestReportByPista(client, pista);
        
        if (resp.error || !resp.data) {
            ensureSingleComboRow();
            return;
        }
        
        var items = Array.isArray(resp.data.report_inspection_items) ? resp.data.report_inspection_items : [];
        
        // Si hay ítems del reporte anterior, mostrar mensaje informativo
        if (items.length > 0) {
            var infoBox = document.createElement('div');
            infoBox.style.cssText = 'background:#e0f2fe; border:2px solid #0284c7; color:#0c4a6e; padding:12px 15px; border-radius:8px; margin-bottom:12px; font-size:14px;';
            infoBox.innerHTML = '📋 Se encontraron ' + items.length + ' ítem(s) pendiente(s) del último reporte de esta pista.<br><strong>Revisa el estado de cada uno y marca si ya fueron atendidos.</strong>';
            selectedContainer.appendChild(infoBox);
        }
        
        // Cargar cada ítem del reporte anterior
        var reportFecha = resp.data.fecha_local || resp.data.fecha_utc || '';
        items.forEach(function (it, idx) {
            var catalogId = it.item_catalogo_id || it.item_catalog_id;
            if (!catalogId || !itemMap[catalogId]) return;
            var prefill = {
                lugar: it.lugar || '',
                hallazgo: it.hallazgo || '',
                condicion: it.condicion || '',
                observaciones: it.observaciones || '',
                prioridad: it.prioridad || '',
                codigo: it.codigo_seguimiento || '',
                followup_status: '',
                followup_observaciones: '',
                fecha_reporte: reportFecha
            };
            prefill.is_prefilled_from_previous = true;
            prefill.historial_json = it.observaciones ? JSON.stringify([{ tipo: 'observacion_previa', texto: it.observaciones }]) : '[]';
            // Fotos: usar URLs firmadas desde report_inspection_item_photos
            var itPhotos = Array.isArray(it.report_inspection_item_photos) ? it.report_inspection_item_photos : [];
            var fromStorage = itPhotos
                .filter(function (p) { return !!p.public_url; })
                .map(function (p) { return { url: p.public_url, name: p.original_filename || 'Foto' }; });
            prefill.previousPhotos = fromStorage;
            var card = buildItemCard(itemMap[catalogId], prefill);
            selectedContainer.appendChild(card);
            
            // No mostrar acciones en ítems del medio, solo en el último
            var actions = card.querySelector('.item-card-actions');
            if (idx < items.length - 1) {
                if (actions) actions.remove();
            }
        });
        
        // Siempre agregar un combo para agregar nuevos ítems al final
        ensureSingleComboRow();
    }

    async function loadCatalogTree() {
        var client = await waitForSupabaseClient(7000);
        if (!client) return false;
        var res = await client
            .from('catalogo_items_inspeccion')
            .select('id, clave, nombre, orden, activo, parent_id, tipo, nivel')
            .eq('activo', true)
            .order('orden', { ascending: true })
            .order('nombre', { ascending: true });
        
        var data = res.data;

        // Sin respuesta se usa la última copia real guardada en el dispositivo.
        // Nunca datos de ejemplo: se capturaban ítems que no existen en el catálogo.
        if (res.error || !data || !data.length) {
            console.warn('Error al cargar catalogo_items_inspeccion:', res.error);
            try { data = JSON.parse(localStorage.getItem(COPIA_CATALOGO) || '[]'); } catch (e) { data = []; }
            if (!data.length) return false;
        } else {
            try { localStorage.setItem(COPIA_CATALOGO, JSON.stringify(data)); } catch (e) { }
        }

        var byId = {};
        var childrenByParent = {};
        data.forEach(function (r) {
            byId[r.id] = r;
            var k = r.parent_id || '__root__';
            childrenByParent[k] = childrenByParent[k] || [];
            childrenByParent[k].push(r);
        });

        function getDescendantsByType(parentId, type) {
            var out = [];
            var stack = (childrenByParent[parentId] || []).slice();
            while (stack.length) {
                var n = stack.shift();
                if (n.tipo === type) out.push(n);
                var kids = childrenByParent[n.id] || [];
                for (var i = 0; i < kids.length; i++) stack.push(kids[i]);
            }
            out.sort(function (a, b) {
                var ao = Number(a.orden || 0), bo = Number(b.orden || 0);
                if (ao !== bo) return ao - bo;
                return (a.nombre || '').localeCompare(b.nombre || '');
            });
            return out;
        }

        function getItemChildren(itemId) {
            return (childrenByParent[itemId] || []).filter(function (n) { return n.tipo === 'ITEM'; });
        }

        function buildItemPathName(itemNode) {
            var parts = [itemNode.nombre || ''];
            var cursor = itemNode;
            while (cursor && cursor.parent_id && byId[cursor.parent_id] && byId[cursor.parent_id].tipo !== 'CATEGORIA') {
                cursor = byId[cursor.parent_id];
                parts.unshift(cursor.nombre || '');
            }
            return parts.join(' / ');
        }

        var categorias = data.filter(function (r) { return r.tipo === 'CATEGORIA'; });
        catalogTree = categorias.map(function (cat) {
            var items = getDescendantsByType(cat.id, 'ITEM').filter(function (it) {
                return getItemChildren(it.id).length === 0;
            }).map(function (it) {
                var hallazgos = getDescendantsByType(it.id, 'HALLAZGO');
                var obj = { id: it.id, nombre: buildItemPathName(it), categoria: cat.nombre, hallazgos: hallazgos, nivel: it.nivel };
                itemMap[it.id] = obj;
                return obj;
            });
            return { id: cat.id, nombre: cat.nombre, items: items };
        }).filter(function (c) { return c.items.length > 0; });
        return catalogTree.length > 0;
    }
    function removeLegacyChecklist() {
        var legacyIds = [
            'tipo_area_movimiento', 'tipo_franjas', 'tipo_iluminacion', 'tipo_marcas', 'tipo_ayudas',
            'tipo_obstaculos', 'tipo_combustibles', 'tipo_construccion', 'tipo_ssei', 'tipo_vehiculos',
            'tipo_fauna', 'tipo_proteccion'
        ];

        legacyIds.forEach(function (id) {
            var chk = document.getElementById(id);
            var lbl = document.querySelector('label[for="' + id + '"]');
            var doneBtn = document.getElementById('done_' + id);
            var updateBtn = document.getElementById('update_' + id);
            var dupBtn = document.getElementById('dup_' + id);
            var clearBtn = document.getElementById('clear_' + id);
            var det = document.getElementById('details_' + id);
            var br = det && det.previousElementSibling && det.previousElementSibling.tagName === 'BR' ? det.previousElementSibling : null;
            [chk, lbl, doneBtn, updateBtn, dupBtn, clearBtn, br, det].forEach(function (node) {
                if (!node) return;
                node.remove();
            });
        });

        if (stagingContainer) stagingContainer.remove();
    }

    removeLegacyChecklist();
    function avisoCatalogo() {
        selectedContainer.innerHTML = '<div style="padding:12px;border:1px solid #fecaca;color:#991b1b;background:#fef2f2;border-radius:8px;">' +
            'No se pudo cargar la lista de ítems de inspección. Revisa tu conexión. ' +
            '<button type="button" class="btn btn-ghost" style="margin-top:8px;">Reintentar</button></div>';
        selectedContainer.querySelector('button').addEventListener('click', iniciarCatalogo);
    }

    function iniciarCatalogo() {
        return loadCatalogTree().then(function (ok) {
            if (!ok) { avisoCatalogo(); return; }
            selectedContainer.innerHTML = '';
            ensureSingleComboRow();
            window.dispatchEvent(new Event('mhr:items-listos'));
        }).catch(avisoCatalogo);
    }

    // ── Borrador automático (js/ui/borrador.js) ──
    var CAMPOS = ['lugar', 'hallazgo', 'hallazgo-otro', 'condicion', 'observaciones', 'prioridad', 'codigo'];

    function leerItems() {
        return Array.prototype.map.call(selectedContainer.querySelectorAll('.dynamic-item-card:not([data-prefilled])'), function (card) {
            var campos = {};
            CAMPOS.forEach(function (c) {
                var el = card.querySelector('.dynamic-' + c);
                if (el && el.value) campos[c] = el.value;
            });
            var lugar = card.querySelector('.dynamic-lugar');
            return {
                itemId: card.dataset.itemCatalogId,
                campos: campos,
                mapImage: lugar.dataset.mapImage || '',
                mapsUrl: lugar.dataset.mapsUrl || '',
                fotos: (window.itemPhotos[card.dataset.fotosKey] || []).slice(),
                plegada: card.querySelector('.item-card-body').style.display === 'none',
                previo: card.dataset.previo ? JSON.parse(card.dataset.previo) : null
            };
        });
    }

    function restaurarItems(items) {
        var puestos = 0;
        items.forEach(function (guardado) {
            var item = itemMap[guardado.itemId];
            if (!item) return;
            var card = buildItemCard(item, {});
            var acciones = card.querySelector('.item-card-actions');
            if (acciones) acciones.remove();
            var combo = selectedContainer.querySelector('.item-combo-row');
            selectedContainer.insertBefore(card, combo);
            CAMPOS.forEach(function (c) {
                var el = card.querySelector('.dynamic-' + c);
                if (!el || !guardado.campos[c]) return;
                el.value = guardado.campos[c];
                // Una opción que ya no está en el catálogo no debe perderse en silencio.
                if (el.tagName === 'SELECT' && el.value !== guardado.campos[c]) {
                    el.add(new Option(guardado.campos[c], guardado.campos[c]));
                    el.value = guardado.campos[c];
                }
                el.dispatchEvent(new Event('change', { bubbles: true }));
            });
            var lugar = card.querySelector('.dynamic-lugar');
            if (guardado.mapImage) lugar.dataset.mapImage = guardado.mapImage;
            if (guardado.mapsUrl) lugar.dataset.mapsUrl = guardado.mapsUrl;
            window.itemPhotos[card.dataset.fotosKey] = guardado.fotos.slice();
            renderDynamicPhotoPreviews(card, card.dataset.fotosKey);
            if (guardado.previo) window.MHRReporteAnterior.decorar(card, guardado.previo);
            if (guardado.plegada) card.querySelector('.item-card-toggle').click();
            puestos++;
        });
        return puestos;
    }

    window.mhr = window.mhr || {};
    window.mhr.itemsBorrador = {
        leer: leerItems,
        restaurar: restaurarItems,
        catalogo: function (id) { return itemMap[id] || null; },
        activar: activateItem,
        asegurarSelector: function () { ensureSingleComboRow(); }
    };
    window.mhr.resetItemSelector = function () {
        selectedContainer.innerHTML = '';
        ensureSingleComboRow();
    };

    // El catálogo sólo es legible con sesión: se carga al entrar, no al abrir.
    // Los ítems del último reporte de la pista ya no se cargan automáticamente;
    // se consultan desde el Historial.
    if (window.currentUser) iniciarCatalogo();
    window.addEventListener('mhr:sesion', iniciarCatalogo);
})();
