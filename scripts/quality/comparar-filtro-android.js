// Comprueba que la app de Android guarde los mismos puntos que la página.
//   JAVA_HOME=/ruta/jdk-17 node scripts/quality/comparar-filtro-android.js
// No forma parte de `npm run check` porque necesita Java.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const G = require('../../js/services/recorrido-geo.js');

const raiz = path.resolve(__dirname, '../..');
const java = (n) => (process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', n) : n);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mhr-filtro-'));

let semilla = 11;
const azar = () => { semilla = (semilla * 16807) % 2147483647; return semilla / 2147483647; };
const normal = () => Math.sqrt(-2 * Math.log(azar())) * Math.cos(2 * Math.PI * azar());

// Vueltas, paradas, saltos, mala precisión, lecturas repetidas y huecos de señal
function lecturas(conVelocidad) {
    const lista = [];
    let t = 1790000000000, x = 0, y = 0, v = 0, r = 49;
    for (let i = 0; i < 6000; i++) {
        t += azar() < 0.004 ? 15000 + azar() * 90000 : azar() < 0.01 ? 0 : 900 + azar() * 200;
        const fase = i % 400;
        v = fase < 90 ? 0 : Math.min(25, v + 1.2);
        if (fase > 200 && fase < 230) r = (r + 6) % 360;
        x += v * Math.sin(r * Math.PI / 180); y += v * Math.cos(r * Math.PI / 180);
        const salto = azar() < 0.01 ? 400 : 0;
        lista.push({
            t: Math.round(t), precision: +(azar() < 0.03 ? 45 : 3 + azar() * 12).toFixed(1),
            lat: 19.728561 + (y + normal() * 2 + salto) / 110701, lng: -99.023102 + (x + normal() * 2) / 104818,
            velocidad: conVelocidad ? Math.max(0, v + normal() * 0.3) : null,
            rumbo: conVelocidad && v > 0 ? (r + normal() * 3 + 360) % 360 : null
        });
    }
    return lista;
}

let falla = false;
try {
    fs.writeFileSync(path.join(tmp, 'Prueba.java'), `package com.opnnlu.mhr;
import java.nio.file.*;
public class Prueba {
    static Double num(String s) { return s.equals("null") ? null : Double.valueOf(s); }
    public static void main(String[] a) throws Exception {
        Trazador z = new Trazador();
        StringBuilder b = new StringBuilder();
        for (String l : Files.readAllLines(Paths.get(a[0]))) {
            String[] c = l.split(" ");
            String p = z.agregar(Long.parseLong(c[0]), num(c[1]), num(c[2]), num(c[3]), num(c[4]), num(c[5]));
            if (p != null) b.append(p).append('\\n');
        }
        System.out.print(b.append(z.metros));
    }
}`);
    execFileSync(java('javac'), ['-encoding', 'UTF-8', '-d', tmp, path.join(tmp, 'Prueba.java'),
        path.join(raiz, 'android/app/src/main/java/com/opnnlu/mhr/Trazador.java')], { stdio: 'inherit' });

    for (const conVelocidad of [true, false]) {
        const datos = lecturas(conVelocidad);
        const filtro = G.crearFiltro();
        const r = { ultimo: null, metros: 0 };
        const esperado = datos.map((l) => { const p = filtro.agregar(l); return p && G.registrar(r, p); }).filter(Boolean);

        const entrada = path.join(tmp, 'lecturas.txt');
        fs.writeFileSync(entrada, datos.map((l) => [l.t, l.lat, l.lng, l.precision, l.velocidad, l.rumbo].join(' ')
            .replace(/ (?= |$)/g, ' null')).join('\n'));
        const salida = execFileSync(java('java'), ['-cp', tmp, 'com.opnnlu.mhr.Prueba', entrada], { encoding: 'utf8' }).trim().split('\n');
        const metros = +salida.pop();
        const obtenido = salida.map((l) => JSON.parse(l));

        // Se tolera la última cifra: Java y JavaScript redondean distinto los empates
        const tolerancia = [0, 1.01e-6, 1.01e-6, 0.101, 1.01, 1.01];
        const distinto = obtenido.findIndex((p, i) => !esperado[i] || p.some((n, j) => (n === null) !== (esperado[i][j] === null) ||
            Math.abs(n - esperado[i][j]) > tolerancia[j]));
        const bien = obtenido.length === esperado.length && distinto < 0 && Math.abs(metros - r.metros) < 0.01;
        console.log((bien ? '✅' : '❌') + ` ${conVelocidad ? 'Con' : 'Sin'} velocidad del GPS: ${datos.length} lecturas, ` +
            `${esperado.length} puntos en la página y ${obtenido.length} en Android, ${(metros / 1000).toFixed(2)} km`);
        if (!bien) { falla = true; console.log('Primera diferencia:', distinto, esperado[distinto], obtenido[distinto], r.metros, metros); }
    }
} finally {
    fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(falla ? 1 : 0);
