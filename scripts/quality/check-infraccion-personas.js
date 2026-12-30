'use strict';
const assert = require('assert');
const P = require('../../js/ui/infraccion-personas.js');
let n = 0;
const r = (tia, infractor, x = {}) => ({ id: ++n, tia, infractor, empresa: 'Empresa', fecha: '2026-12-2' + (n % 9), hora: '10:00', conceptos: [21], ...x });

// Cero por letra O y nombre incompleto: una sola persona, con los datos buenos
let g = P.agrupar([r('OAB1C2D03', 'Ana Ruiz'), r('OAB1C2D03', 'Ana Ruiz'), r('0AB1C2D03', 'Ana Ruiz Soto Díaz')]);
assert.strictEqual(g.length, 1);
assert.deepStrictEqual([g[0].tia, g[0].nombre, g[0].reportes.length], ['0AB1C2D03', 'Ana Ruiz Soto Díaz', 3]);

// No se juntan solas: TIA confundible con otro nombre, ni mismo nombre con otra TIA
assert.strictEqual(P.agrupar([r('OAB1C2D03', 'Ana Ruiz'), r('0AB1C2D03', 'Luis Mora')]).length, 2);
g = P.agrupar([r('AAAA1111', 'Ana Ruiz'), r('BBBB2222', 'Ana Ruiz Soto')]);
assert.strictEqual(g.length, 2);
assert.strictEqual(P.parecida(g[0], g), g[1]);
// Sin TIA se suma por nombre exacto
assert.strictEqual(P.agrupar([r(null, 'ana  ruíz'), r('AAAA1111', 'Ana Ruiz')]).length, 1);

// Mientras se escribe
g = P.agrupar([r('0AB1C2D03', 'Ana Ruiz Soto'), r('11112222', 'Luis Mora Paz')]);
const quien = (t, m) => P.buscar(g, t, m).map(x => x.g.nombre + (x.segura ? '!' : ''));
assert.deepStrictEqual(quien('', 'ana r'), ['Ana Ruiz Soto']);
assert.deepStrictEqual(quien('', 'Soto Ana'), ['Ana Ruiz Soto!']);
assert.deepStrictEqual(quien('', 'Ana Ruis Soto'), ['Ana Ruiz Soto!']);
assert.deepStrictEqual(quien('OAB', ''), ['Ana Ruiz Soto']);
assert.deepStrictEqual(quien('0AB1C2D3', ''), ['Ana Ruiz Soto']);
assert.deepStrictEqual(quien('', 'an'), []);
assert.deepStrictEqual(quien('99998888', 'Carla Vega'), []);
assert.strictEqual(P.exacta(g, 'OAB1C2D03', 'Ana Ruiz'), g[0]);
assert.strictEqual(P.exacta(g, 'OAB1C2D03', 'Luis Mora'), null);
console.log('OK: las infracciones de una misma persona se reconocen aunque cambien la O y el 0 o falten apellidos.');
