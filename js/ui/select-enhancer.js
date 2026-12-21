(function () {
    'use strict';

    var SEARCH_THRESHOLD = 8;
    var selectControllers = new WeakMap();
    var catalogControllers = new WeakMap();
    var active = null;
    var repositionFrame = 0;

    var panel = document.createElement('div');
    panel.className = 'mhr-dropdown-panel';
    panel.setAttribute('aria-hidden', 'true');
    panel.innerHTML =
        '<div class="mhr-dropdown-head">' +
            '<div class="mhr-dropdown-search-wrap">' +
                '<span class="mhr-dropdown-search-icon" aria-hidden="true">⌕</span>' +
                '<input class="mhr-dropdown-search" type="search" autocomplete="off" spellcheck="false" aria-label="Buscar opción">' +
                '<button class="mhr-dropdown-clear" type="button" aria-label="Limpiar búsqueda">×</button>' +
            '</div>' +
            '<div class="mhr-dropdown-caption"><span>Selecciona una opción</span><span class="mhr-dropdown-count"></span></div>' +
        '</div>' +
        '<div class="mhr-dropdown-list" role="listbox"></div>';

    var head = panel.querySelector('.mhr-dropdown-head');
    var search = panel.querySelector('.mhr-dropdown-search');
    var clearSearch = panel.querySelector('.mhr-dropdown-clear');
    var caption = panel.querySelector('.mhr-dropdown-caption');
    var count = panel.querySelector('.mhr-dropdown-count');
    var list = panel.querySelector('.mhr-dropdown-list');
    list.id = 'mhr-dropdown-listbox';

    function normalize(value) {
        var text = String(value == null ? '' : value).toLowerCase();
        try { text = text.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { }
        return text.trim();
    }

    function optionParts(label) {
        var match = String(label || '').match(/^\s*([A-Za-z0-9]{1,5})\s*[-–]\s*(.+)$/);
        return match ? { code: match[1].toUpperCase(), name: match[2].trim() } : { code: '', name: String(label || '').trim() };
    }

    function selectItems(select) {
        return Array.prototype.map.call(select.options || [], function (option, index) {
            return {
                value: option.value,
                label: (option.textContent || option.label || option.value || '').trim(),
                disabled: !!option.disabled,
                selected: index === select.selectedIndex,
                source: option
            };
        }).filter(function (item) {
            return item.label && !(item.disabled && !item.value && /^\s*-{1,2}/.test(item.label));
        });
    }

    function catalogItems(datalist, value) {
        var selected = normalize(value);
        var seen = Object.create(null);
        return Array.prototype.map.call((datalist && datalist.options) || [], function (option) {
            var optionValue = option.value || option.textContent || '';
            var label = (option.label || optionValue || '').trim();
            var key = normalize(optionValue);
            if (!label || seen[key]) return null;
            seen[key] = true;
            return {
                value: optionValue,
                label: label,
                disabled: !!option.disabled,
                selected: selected !== '' && selected === key,
                source: option
            };
        }).filter(Boolean);
    }

    function transferLayoutStyles(control, wrapper) {
        ['width', 'maxWidth', 'minWidth', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'display', 'flex', 'alignSelf', 'verticalAlign'].forEach(function (prop) {
            if (control.style[prop]) {
                wrapper.style[prop] = control.style[prop];
                control.style[prop] = '';
            }
        });
    }

    function selectedLabel(select) {
        var option = select.options && select.options[select.selectedIndex];
        return option ? (option.textContent || option.label || option.value || '').trim() : '';
    }

    function refreshSelect(controller) {
        var select = controller.control;
        var label = selectedLabel(select);
        var hasValue = !!String(select.value || '').trim();
        controller.value.textContent = label || select.getAttribute('data-placeholder') || 'Seleccionar…';
        controller.value.classList.toggle('is-placeholder', !hasValue);
        controller.wrapper.classList.toggle('is-disabled', !!select.disabled);
        controller.trigger.disabled = !!select.disabled;
        controller.trigger.setAttribute('aria-disabled', select.disabled ? 'true' : 'false');
        controller.trigger.title = label || 'Seleccionar opción';
    }

    function enhanceSelect(select) {
        if (!select || selectControllers.has(select) || select.multiple || Number(select.size || 0) > 1 || select.matches('[data-native-select], .filter-multi-select')) return;

        var wrapper = document.createElement('div');
        wrapper.className = 'mhr-select';
        transferLayoutStyles(select, wrapper);
        select.parentNode.insertBefore(wrapper, select);
        wrapper.appendChild(select);
        select.classList.add('mhr-select-native');
        select.setAttribute('data-mhr-enhanced', 'select');
        select.setAttribute('tabindex', '-1');

        var trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'mhr-select-trigger';
        trigger.setAttribute('role', 'combobox');
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.setAttribute('aria-controls', list.id);
        trigger.innerHTML = '<span class="mhr-select-value"></span><span class="mhr-select-chevron" aria-hidden="true">⌄</span>';
        wrapper.appendChild(trigger);

        var controller = {
            type: 'select',
            control: select,
            wrapper: wrapper,
            trigger: trigger,
            value: trigger.querySelector('.mhr-select-value'),
            getItems: function () { return selectItems(select); },
            getQuery: function () { return ''; },
            setQuery: function () { },
            selectItem: function (item) {
                if (!item || item.disabled) return;
                closePanel(true);
                select.value = item.value;
                refreshSelect(controller);
                select.dispatchEvent(new Event('input', { bubbles: true }));
                select.dispatchEvent(new Event('change', { bubbles: true }));
                trigger.focus();
            }
        };
        selectControllers.set(select, controller);
        refreshSelect(controller);

        trigger.addEventListener('click', function () {
            refreshSelect(controller);
            if (!select.disabled) togglePanel(controller);
        });
        trigger.addEventListener('keydown', function (event) {
            if (select.disabled || active === controller) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                openPanel(controller, '');
                moveHighlight(event.key === 'ArrowDown' ? 1 : -1);
            }
        });
        select.addEventListener('change', function () { refreshSelect(controller); });
        select.addEventListener('input', function () { refreshSelect(controller); });
        select.addEventListener('focus', function () { trigger.focus(); });
    }

    function enhanceCatalog(input) {
        if (!input || catalogControllers.has(input) || input.matches('[data-native-datalist]')) return;
        var listId = input.getAttribute('list');
        var datalist = listId && document.getElementById(listId);
        if (!datalist) return;

        var wrapper = document.createElement('div');
        wrapper.className = 'mhr-catalog';
        transferLayoutStyles(input, wrapper);
        input.parentNode.insertBefore(wrapper, input);
        wrapper.appendChild(input);
        input.classList.add('mhr-catalog-native');
        input.setAttribute('data-mhr-enhanced', 'datalist');
        input.setAttribute('data-mhr-datalist', listId);
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-haspopup', 'listbox');
        input.setAttribute('aria-controls', list.id);
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('list');

        var toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'mhr-catalog-toggle';
        toggle.setAttribute('aria-label', 'Mostrar catálogo');
        toggle.setAttribute('aria-haspopup', 'listbox');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.innerHTML = '<span aria-hidden="true">⌄</span>';
        wrapper.appendChild(toggle);

        var controller = {
            type: 'catalog',
            control: input,
            datalist: datalist,
            wrapper: wrapper,
            trigger: input,
            toggle: toggle,
            getItems: function () { return catalogItems(datalist, input.value); },
            getQuery: function () { return input.value || ''; },
            setQuery: function (value) { input.value = value; },
            selectItem: function (item) {
                if (!item || item.disabled) return;
                input.value = item.value;
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.dispatchEvent(new Event('change', { bubbles: true }));
                closePanel(false);
                input.focus();
            }
        };
        catalogControllers.set(input, controller);

        input.addEventListener('focus', function () {
            if (!input.disabled && !input.readOnly) openPanel(controller, '');
        });
        input.addEventListener('input', function () {
            if (!input.disabled && !input.readOnly) openPanel(controller, input.value);
        });
        toggle.addEventListener('click', function () {
            if (input.disabled || input.readOnly) return;
            if (active === controller) closePanel(true);
            else {
                input.focus();
                openPanel(controller, '');
            }
        });
    }

    function enhanceWithin(root) {
        if (!root || root.nodeType !== 1) return;
        if (root.matches && root.matches('select')) enhanceSelect(root);
        if (root.matches && root.matches('input[list]')) enhanceCatalog(root);
        if (!root.querySelectorAll) return;
        root.querySelectorAll('select').forEach(enhanceSelect);
        root.querySelectorAll('input[list]').forEach(enhanceCatalog);
    }

    function filterItems(items, query) {
        var needle = normalize(query);
        if (!needle) return items.slice();
        return items.filter(function (item) {
            return normalize(item.label + ' ' + item.value).indexOf(needle) !== -1;
        });
    }

    function renderOptionContent(button, item) {
        var parts = optionParts(item.label);
        if (parts.code) {
            var code = document.createElement('span');
            code.className = 'mhr-option-code';
            code.textContent = parts.code;
            button.appendChild(code);
        }
        var name = document.createElement('span');
        name.className = 'mhr-option-name';
        name.textContent = parts.name;
        button.appendChild(name);
        var check = document.createElement('span');
        check.className = 'mhr-option-check';
        check.setAttribute('aria-hidden', 'true');
        check.textContent = item.selected ? '✓' : '';
        button.appendChild(check);
    }

    function render(query) {
        if (!active) return;
        var all = active.getItems();
        active.filtered = filterItems(all, query);
        active.query = query || '';
        list.innerHTML = '';

        count.textContent = active.filtered.length + (active.filtered.length === 1 ? ' opción' : ' opciones');
        clearSearch.classList.toggle('is-visible', !!String(query || '').trim());

        if (!active.filtered.length) {
            var empty = document.createElement('div');
            empty.className = 'mhr-dropdown-empty';
            empty.textContent = 'No hay coincidencias. Puedes seguir escribiendo un valor nuevo.';
            list.appendChild(empty);
            active.highlightIndex = -1;
            return;
        }

        var selectedIndex = active.filtered.findIndex(function (item) { return item.selected && !item.disabled; });
        active.highlightIndex = selectedIndex >= 0 ? selectedIndex : active.filtered.findIndex(function (item) { return !item.disabled; });

        active.filtered.forEach(function (item, index) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'mhr-dropdown-option';
            button.id = 'mhr-dropdown-option-' + index;
            button.setAttribute('role', 'option');
            button.setAttribute('aria-selected', item.selected ? 'true' : 'false');
            button.dataset.index = String(index);
            button.disabled = item.disabled;
            if (item.selected) button.classList.add('is-selected');
            if (index === active.highlightIndex) button.classList.add('is-highlighted');
            renderOptionContent(button, item);
            list.appendChild(button);
        });
        syncActiveDescendant();
    }

    function syncActiveDescendant() {
        if (!active) return;
        list.querySelectorAll('.mhr-dropdown-option').forEach(function (button, index) {
            button.classList.toggle('is-highlighted', index === active.highlightIndex);
        });
        var id = active.highlightIndex >= 0 ? 'mhr-dropdown-option-' + active.highlightIndex : '';
        var keyboardTarget = search.offsetParent !== null ? search : active.trigger;
        if (id) keyboardTarget.setAttribute('aria-activedescendant', id);
        else keyboardTarget.removeAttribute('aria-activedescendant');
        var current = id && document.getElementById(id);
        if (current) current.scrollIntoView({ block: 'nearest' });
    }

    function moveHighlight(delta, edge) {
        if (!active || !active.filtered || !active.filtered.length) return;
        var length = active.filtered.length;
        var next = active.highlightIndex;
        if (edge === 'start') next = 0;
        else if (edge === 'end') next = length - 1;
        else next = (next + delta + length) % length;
        var attempts = 0;
        while (active.filtered[next] && active.filtered[next].disabled && attempts < length) {
            next = edge === 'start' ? next + 1 : edge === 'end' ? next - 1 : (next + delta + length) % length;
            attempts += 1;
        }
        if (next >= 0 && next < length && !active.filtered[next].disabled) active.highlightIndex = next;
        syncActiveDescendant();
    }

    function positionPanel() {
        if (!active) return;
        var anchor = active.type === 'catalog' ? active.wrapper : active.trigger;
        var rect = anchor.getBoundingClientRect();
        var viewportWidth = document.documentElement.clientWidth;
        var viewportHeight = document.documentElement.clientHeight;
        var margin = 10;
        var preferred = active.type === 'catalog' ? 390 : (active.getItems().length >= SEARCH_THRESHOLD ? 330 : rect.width);
        var width = Math.min(Math.max(rect.width, preferred), viewportWidth - margin * 2, 470);
        var left = Math.max(margin, Math.min(rect.left, viewportWidth - width - margin));
        var spaceBelow = viewportHeight - rect.bottom - margin;
        var spaceAbove = rect.top - margin;
        var available = Math.max(150, Math.min(410, Math.max(spaceBelow, spaceAbove) - 8));
        var openAbove = spaceBelow < 230 && spaceAbove > spaceBelow;

        panel.style.width = Math.round(width) + 'px';
        panel.style.left = Math.round(left) + 'px';
        panel.style.top = openAbove ? 'auto' : Math.round(rect.bottom + 6) + 'px';
        panel.style.bottom = openAbove ? Math.round(viewportHeight - rect.top + 6) + 'px' : 'auto';
        list.style.maxHeight = Math.max(100, available - head.offsetHeight) + 'px';
    }

    function openPanel(controller, initialQuery) {
        if (!controller || controller.control.disabled || controller.control.readOnly) return;
        if (active && active !== controller) closePanel(false);
        active = controller;
        controller.wrapper.classList.add('is-open');
        controller.trigger.setAttribute('aria-expanded', 'true');
        if (controller.toggle) controller.toggle.setAttribute('aria-expanded', 'true');
        panel.classList.add('is-open');
        panel.setAttribute('aria-hidden', 'false');

        var total = controller.getItems().length;
        var searchable = total >= SEARCH_THRESHOLD;
        head.style.display = controller.type === 'select' && searchable ? '' : 'none';
        search.value = controller.type === 'select' && searchable ? (initialQuery || '') : '';
        caption.style.display = '';
        render(controller.type === 'catalog' ? (initialQuery || '') : search.value);
        positionPanel();

        // Con el dedo no se enfoca el buscador: el teclado taparía la lista.
        if (controller.type === 'select' && searchable && !window.matchMedia('(pointer: coarse)').matches) {
            setTimeout(function () { if (active === controller) search.focus(); }, 0);
        }
    }

    function closePanel(returnFocus) {
        if (!active) return;
        var previous = active;
        previous.wrapper.classList.remove('is-open');
        previous.trigger.setAttribute('aria-expanded', 'false');
        previous.trigger.removeAttribute('aria-activedescendant');
        if (previous.toggle) previous.toggle.setAttribute('aria-expanded', 'false');
        active = null;
        panel.classList.remove('is-open');
        panel.setAttribute('aria-hidden', 'true');
        search.removeAttribute('aria-activedescendant');
        if (returnFocus && previous.type === 'select') previous.trigger.focus();
    }

    function togglePanel(controller) {
        if (active === controller) closePanel(true);
        else openPanel(controller, '');
    }

    search.addEventListener('input', function () { render(search.value); });
    clearSearch.addEventListener('click', function () {
        search.value = '';
        if (active && active.type === 'catalog') active.setQuery('');
        render('');
        search.focus();
    });

    // Se elige al completar el toque, no al apoyar el dedo: así se puede deslizar
    // la lista sin elegir nada y el toque no "atraviesa" hacia lo que hay debajo.
    list.addEventListener('mousedown', function (event) { event.preventDefault(); });
    list.addEventListener('click', function (event) {
        var option = event.target.closest('.mhr-dropdown-option');
        if (!option || !active) return;
        var item = active.filtered[Number(option.dataset.index)];
        active.selectItem(item);
    });

    document.addEventListener('keydown', function (event) {
        if (!active) return;
        if (event.key === 'Tab') {
            closePanel(false);
        } else if (event.key === 'Escape') {
            event.preventDefault();
            closePanel(true);
        } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            moveHighlight(1);
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            moveHighlight(-1);
        } else if (event.key === 'Home' && event.target !== search) {
            event.preventDefault();
            moveHighlight(0, 'start');
        } else if (event.key === 'End' && event.target !== search) {
            event.preventDefault();
            moveHighlight(0, 'end');
        } else if (event.key === 'Enter' && active.highlightIndex >= 0) {
            event.preventDefault();
            active.selectItem(active.filtered[active.highlightIndex]);
        }
    });

    document.addEventListener('pointerdown', function (event) {
        if (!active || panel.contains(event.target) || active.wrapper.contains(event.target)) return;
        closePanel(false);
    }, true);

    function schedulePosition() {
        if (!active || repositionFrame) return;
        repositionFrame = requestAnimationFrame(function () {
            repositionFrame = 0;
            positionPanel();
        });
    }
    window.addEventListener('resize', schedulePosition);
    document.addEventListener('scroll', function (event) {
        if (active && !panel.contains(event.target)) schedulePosition();
    }, true);

    function refreshAll(refreshOpenPanel) {
        document.querySelectorAll('select[data-mhr-enhanced="select"]').forEach(function (select) {
            var controller = selectControllers.get(select);
            if (controller) refreshSelect(controller);
        });
        if (refreshOpenPanel && active) render(active.type === 'catalog' ? active.control.value : search.value);
    }

    function init() {
        document.body.appendChild(panel);
        enhanceWithin(document.body);

        var observer = new MutationObserver(function (mutations) {
            var shouldRefresh = false;
            mutations.forEach(function (mutation) {
                if (mutation.type === 'childList') {
                    Array.prototype.forEach.call(mutation.addedNodes || [], enhanceWithin);
                    if (mutation.target.closest && mutation.target.closest('select, datalist')) shouldRefresh = true;
                } else if (mutation.type === 'attributes') {
                    if (mutation.target.matches && mutation.target.matches('select')) shouldRefresh = true;
                    if (mutation.attributeName === 'list' && mutation.target.matches('input[list]')) enhanceCatalog(mutation.target);
                }
            });
            if (shouldRefresh) refreshAll(true);
        });
        observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'list'] });

        document.addEventListener('change', function (event) {
            if (event.target && event.target.matches('select[data-mhr-enhanced="select"]')) {
                var controller = selectControllers.get(event.target);
                if (controller) refreshSelect(controller);
            }
        });
        document.addEventListener('reset', function () { setTimeout(refreshAll, 0); }, true);
        document.addEventListener('click', function () { setTimeout(refreshAll, 0); });
        window.setInterval(function () {
            if (!document.hidden) refreshAll(false);
        }, 1000);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.MHRSelectEnhancer = {
        refresh: refreshAll,
        enhance: enhanceWithin,
        normalize: normalize,
        optionParts: optionParts
    };
})();
