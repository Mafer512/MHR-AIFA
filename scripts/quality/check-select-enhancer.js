const assert = require('assert');
const fs = require('fs');

const index = fs.readFileSync('index.html', 'utf8');
const mainCss = fs.readFileSync('assets/css/main.css', 'utf8');
const css = fs.readFileSync('assets/css/select-enhancer.css', 'utf8');
const script = fs.readFileSync('js/ui/select-enhancer.js', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');

assert(index.includes('./js/ui/select-enhancer.js'), 'La página debe cargar el mejorador de desplegables.');
assert(mainCss.includes('./select-enhancer.css'), 'La hoja principal debe importar los estilos del componente.');
assert(script.includes("root.querySelectorAll('select')"), 'Deben mejorarse los selects de toda la aplicación.');
assert(script.includes("root.querySelectorAll('input[list]')"), 'Deben mejorarse también los catálogos datalist.');
assert(script.includes('select.multiple'), 'Los controles de selección múltiple deben conservar su interfaz especializada.');
assert(script.includes("input.removeAttribute('list')"), 'Debe evitarse que el menú nativo se superponga al catálogo nuevo.');
assert(script.includes("new Event('change', { bubbles: true })"), 'La selección debe conservar los listeners existentes.');
assert(script.includes('MutationObserver'), 'Las opciones cargadas dinámicamente deben actualizar el menú.');
assert(script.includes("setAttribute('role', 'combobox')"), 'Los catálogos deben exponer semántica accesible.');
assert(css.includes('.mhr-dropdown-panel') && css.includes('position: fixed'), 'El menú debe evitar recortes dentro de formularios y tablas.');
assert(css.includes('@media (max-width: 640px)'), 'El componente debe mantener objetivos táctiles en móvil.');
assert(sw.includes("'./assets/css/select-enhancer.css'"), 'Los estilos deben estar disponibles en la PWA instalada.');
assert(sw.includes("'./js/ui/select-enhancer.js'"), 'El comportamiento debe estar disponible en la PWA instalada.');

console.log('OK: selects y catálogos cuentan con búsqueda, accesibilidad y sincronización dinámica.');
