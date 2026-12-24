/* ============================================================================
 * Permisos de vistas por usuario.
 *
 * Se guardan en user_roles.permissions (jsonb), con dos listas:
 *
 *   {
 *     "allowed_sections":  ["revision", "historial"],   // qué puede VER
 *     "secciones_edicion": ["revision"]                 // dónde puede EDITAR
 *   }
 *
 * `allowed_sections` ya existía; `secciones_edicion` se añade para separar
 * "consultar" de "capturar". Ambas listas usan las mismas claves que los
 * botones del menú lateral (data-tab), de modo que ocultar una vista es
 * simplemente no incluir su clave.
 *
 * Compatibilidad: si un usuario no tiene listas configuradas, conserva el
 * acceso que tenía por su rol. Nadie pierde permisos al desplegar esto.
 * ==========================================================================*/
(function () {
    'use strict';

    // Catálogo de vistas. `key` coincide con data-tab del menú y con el id de
    // la sección (<key>-section). Es la única fuente de verdad, compartida por
    // la aplicación y el panel de administración.
    var VISTAS = [
        {
            grupo: 'Seguridad Operacional', key: 'revision', label: 'Formato de Revisión', editable: true,
            icono: 'fa-clipboard-check', desc: 'Capturar la revisión del área de movimiento'
        },
        {
            grupo: 'Seguridad Operacional', key: 'historial', label: 'Historial SO', editable: true,
            icono: 'fa-clock-rotate-left', desc: 'Consultar reportes; con captura puede editarlos y eliminarlos'
        },
        {
            grupo: 'Seguridad Operacional', key: 'estadistica', label: 'Estadística SO', editable: false,
            icono: 'fa-chart-column', desc: 'Gráficas e indicadores de seguridad operacional'
        },
        {
            // Datos personales: nadie la tiene sin que se le otorgue (privada)
            grupo: 'Seguridad Operacional', key: 'infracciones', label: 'Infracciones', editable: true, privada: true,
            icono: 'fa-triangle-exclamation', desc: 'Reportes de infracción (Anexo 3) y seguimiento por persona; con captura puede levantarlos'
        },
        {
            grupo: 'Control de Fauna', key: 'fauna', label: 'Captura de Fauna', editable: true,
            icono: 'fa-dove', desc: 'Impactos, rescates y notificaciones AFAC'
        },
        {
            grupo: 'Control de Fauna', key: 'historial-fauna', label: 'Historial de Fauna', editable: false,
            icono: 'fa-clock-rotate-left', desc: 'Consultar los reportes de fauna registrados'
        },
        {
            grupo: 'Control de Fauna', key: 'estadistica-aifa', label: 'Estadística AIFA', editable: false,
            icono: 'fa-chart-pie', desc: 'Impactos y fauna rescatada o reubicada registrados por AIFA'
        },
        {
            grupo: 'Control de Fauna', key: 'estadistica-afac', label: 'Estadística AFAC', editable: false,
            icono: 'fa-chart-line', desc: 'Notificaciones oficiales AFAC de impacto y avistamiento'
        },
        {
            grupo: 'Administración', key: 'admin-usuarios', label: 'Administración', editable: false,
            icono: 'fa-user-gear', desc: 'Usuarios, organigrama, permisos y correo'
        }
    ];

    // Perfiles rápidos para asignar permisos de un clic
    var PERFILES = [
        {
            id: 'consulta', nombre: 'Solo consulta', icono: 'fa-eye', color: 'primary',
            desc: 'Ve todo, no captura nada',
            ver: ['revision', 'historial', 'estadistica', 'fauna', 'historial-fauna', 'estadistica-aifa', 'estadistica-afac'],
            editar: []
        },
        {
            id: 'so', nombre: 'Capturista SO', icono: 'fa-clipboard-check', color: 'success',
            desc: 'Captura revisiones del área de movimiento',
            ver: ['revision', 'historial', 'estadistica'],
            editar: ['revision']
        },
        {
            id: 'fauna', nombre: 'Capturista Fauna', icono: 'fa-dove', color: 'success',
            desc: 'Captura reportes de control de fauna',
            ver: ['fauna', 'historial-fauna', 'estadistica-aifa', 'estadistica-afac'],
            editar: ['fauna']
        },
        {
            id: 'completo', nombre: 'Captura todo', icono: 'fa-star', color: 'warning',
            desc: 'Captura en ambos módulos',
            ver: ['revision', 'historial', 'estadistica', 'fauna', 'historial-fauna', 'estadistica-aifa', 'estadistica-afac'],
            editar: ['revision', 'fauna']
        },
        {
            id: 'ninguno', nombre: 'Sin acceso', icono: 'fa-ban', color: 'secondary',
            desc: 'Quita todas las vistas',
            ver: [], editar: []
        }
    ];

    // Roles con acceso completo: no dependen de las listas.
    var ROLES_TOTALES = ['admin', 'superuser', 'superadmin'];

    // Roles que históricamente podían capturar reportes. Se usan como valor por
    // omisión cuando el usuario aún no tiene `secciones_edicion` configurado.
    var ROLES_EDITORES = [
        'admin', 'editor', 'inspector', 'superuser', 'superadmin',
        'control_fauna', 'servicio_medico', 'colab_editor'
    ];

    function comoObjeto(valor) {
        if (!valor) return {};
        if (typeof valor === 'object') return valor;
        try { return JSON.parse(valor) || {}; } catch (e) { return {}; }
    }

    function comoLista(valor) {
        if (!Array.isArray(valor)) return null;
        return valor.map(function (v) { return String(v || '').trim(); }).filter(Boolean);
    }

    function todasLasClaves() {
        return VISTAS.map(function (v) { return v.key; });
    }

    // Compatibilidad con permisos guardados antes de separar ambos tableros.
    // Quien podía ver "estadistica-fauna" conserva acceso a AIFA y AFAC.
    function expandirClavesLegadas(lista) {
        if (!Array.isArray(lista) || lista.indexOf('estadistica-fauna') === -1) return lista;
        var result = lista.filter(function (key) { return key !== 'estadistica-fauna'; });
        ['estadistica-aifa', 'estadistica-afac'].forEach(function (key) {
            if (result.indexOf(key) === -1) result.push(key);
        });
        return result;
    }

    /**
     * Traduce los permisos guardados a algo directamente utilizable.
     * @returns {{total:boolean, ver:string[], editar:string[]}}
     */
    function normalizar(permissions, role) {
        var rol = String(role || '').toLowerCase();
        var perms = comoObjeto(permissions);

        if (ROLES_TOTALES.indexOf(rol) !== -1) {
            return { total: true, ver: todasLasClaves(), editar: todasLasClaves() };
        }

        var ver = comoLista(perms.allowed_sections);
        if (ver === null) {
            // Sin configurar: conserva lo que veía antes (todo menos administración
            // y las vistas privadas, que se otorgan una por una).
            ver = VISTAS.filter(function (v) { return v.key !== 'admin-usuarios' && !v.privada; })
                .map(function (v) { return v.key; });
        } else {
            ver = expandirClavesLegadas(ver);
        }

        var editar = comoLista(perms.secciones_edicion);
        if (editar === null) {
            // Sin configurar: se respeta la capacidad de captura de su rol.
            editar = ROLES_EDITORES.indexOf(rol) !== -1 ? ver.slice() : [];
        } else {
            editar = expandirClavesLegadas(editar);
        }

        // Sólo tiene sentido editar algo que se puede ver.
        editar = editar.filter(function (k) { return ver.indexOf(k) !== -1; });

        return { total: false, ver: ver, editar: editar };
    }

    function puedeVer(p, key) {
        return !!(p && (p.total || p.ver.indexOf(key) !== -1));
    }

    function puedeEditar(p, key) {
        return !!(p && (p.total || p.editar.indexOf(key) !== -1));
    }

    /** Lee de la base los permisos de un usuario y los normaliza. */
    async function cargarDeUsuario(client, userId, role) {
        if (!client || !userId) return normalizar(null, role);
        try {
            var r = await client.from('user_roles')
                .select('permissions, role')
                .eq('user_id', userId)
                .maybeSingle();
            if (r.error || !r.data) return normalizar(null, role);
            return normalizar(r.data.permissions, role || r.data.role);
        } catch (e) {
            console.warn('No se pudieron leer los permisos de vistas:', e);
            return normalizar(null, role);
        }
    }

    /** Construye el objeto a guardar en user_roles.permissions. */
    function construir(permissionsPrevias, ver, editar) {
        var perms = Object.assign({}, comoObjeto(permissionsPrevias));
        var claves = todasLasClaves();
        var listaVer = (ver || []).filter(function (k) { return claves.indexOf(k) !== -1; });
        var listaEditar = (editar || []).filter(function (k) {
            return claves.indexOf(k) !== -1 && listaVer.indexOf(k) !== -1;
        });
        perms.allowed_sections = listaVer;
        perms.secciones_edicion = listaEditar;
        return perms;
    }

    window.MHRPermissions = {
        VISTAS: VISTAS,
        PERFILES: PERFILES,
        ROLES_TOTALES: ROLES_TOTALES,
        ROLES_EDITORES: ROLES_EDITORES,
        todasLasClaves: todasLasClaves,
        normalizar: normalizar,
        puedeVer: puedeVer,
        puedeEditar: puedeEditar,
        cargarDeUsuario: cargarDeUsuario,
        construir: construir
    };
})();
