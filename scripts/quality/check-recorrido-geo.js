// Comprueba el filtro GPS y el cálculo de pista revisada con un recorrido
// simulado cuya posición real se conoce.
const G = require('../../js/services/recorrido-geo.js');

let semilla = 7;
const azar = () => { semilla = (semilla * 16807) % 2147483647; return semilla / 2147483647; };
const normal = () => Math.sqrt(-2 * Math.log(azar())) * Math.cos(2 * Math.PI * azar());
const falla = (m) => { console.error('❌ Recorridos: ' + m); process.exit(1); };

const ejes = G.prepararEjes([
    { nombre: '04C - 22C', lat1: 19.728561, lng1: -99.023102, lat2: 19.755127, lng2: -98.990631, revisar: true },
    { nombre: '04L - 22R', lat1: 19.734081, lng1: -99.039696, lat2: 19.760651, lng2: -99.007225, revisar: true }
]);
const [a, b] = [{ lat: 19.728561, lng: -99.023102 }, { lat: 19.755127, lng: -98.990631 }];
const largo = G.distancia(a, b);
if (Math.abs(largo - 4500) > 15) falla('la pista debería medir 4500 m y da ' + largo.toFixed(0));

// 60 s detenida, 2 km a 50 km/h, 120 s detenida, 2.5 km más. Error de GPS con
// deriva lenta (como el real) y un salto de 300 m cada 97 lecturas.
for (const conVelocidad of [true, false]) {
    const filtro = G.crearFiltro();
    const cob = G.coberturaVacia(ejes);
    let s = 0, ex = 0, ey = 0, crudo = 0, filtrado = 0, n = 0, previo = null, km = 0, deriva = 0;
    for (let t = 0; t < 520; t++) {
        const quieta = t < 60 || (s >= 2000 && t < 60 + 144 + 120);
        if (!quieta) s = Math.min(largo, s + 13.9);
        const parada = quieta || s >= largo;
        const f = s / largo;
        const real = { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f };
        ex = ex * 0.95 + normal() * 1.2; ey = ey * 0.95 + normal() * 1.2;
        const salto = t % 97 === 96 ? 300 : 0;
        const medida = {
            t: 1e12 + t * 1000, precision: 8,
            lat: real.lat + (ey + salto) / 110701, lng: real.lng + ex / 104818,
            velocidad: conVelocidad ? Math.max(0, (parada ? 0 : 13.9) + normal() * 0.3) : null,
            rumbo: conVelocidad && !parada ? G.rumboEntre(a, b) + normal() * 3 : null
        };
        const p = filtro.agregar(medida);
        if (salto && p) falla('no descartó un salto de 300 m');
        if (!p) continue;
        crudo += G.distancia(real, medida) ** 2; filtrado += G.distancia(real, p) ** 2; n++;
        if (previo) { G.marcar(cob, ejes, previo, p); km += G.distancia(previo, p); if (parada) deriva += G.distancia(previo, p); }
        previo = p;
    }
    const e1 = Math.sqrt(crudo / n), e2 = Math.sqrt(filtrado / n);
    if (e2 > e1 * 1.05 || e2 > 6) falla(`el filtro no mejora: ${e1.toFixed(1)} → ${e2.toFixed(1)} m`);
    if (deriva > 60) falla('detenida acumuló ' + deriva.toFixed(0) + ' m');
    if (Math.abs(km - largo) > 90) falla(`distancia ${km.toFixed(0)} m, debía ser ${largo.toFixed(0)}`);
    if (G.porcentaje(cob['04C - 22C']) !== 100) falla('pista completa y marcó ' + G.porcentaje(cob['04C - 22C']) + '%');
    if (G.porcentaje(cob['04L - 22R']) !== 0) falla('marcó una pista que no se recorrió');
    if (process.argv.includes('-v')) console.log({ conVelocidad, crudo: e1, filtrado: e2, deriva, km });
}
if (G.pistaDe({ lat: 19.7405, lng: -99.0145 }, ejes)) falla('una calle de rodaje se tomó como pista');
console.log('✅ Recorridos: filtro GPS, distancia y pista revisada correctos');
