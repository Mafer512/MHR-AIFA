package com.opnnlu.mhr;

import java.util.ArrayDeque;
import java.util.Locale;

/**
 * Limpia las lecturas del GPS y decide cuáles se guardan.
 *
 * Es el mismo cálculo que js/services/recorrido-geo.js (crearFiltro y registrar),
 * para que un recorrido salga igual desde la app o desde el navegador. Ahí están
 * explicados los pasos; scripts/quality/comparar-filtro-android.js comprueba que
 * ambos den lo mismo. No usa nada de Android para poder probarlo aparte.
 */
final class Trazador {
    static final double PRECISION_MAXIMA = 40;
    private static final double QUIETO_MS = 0.8;
    private static final long LATIDO_MS = 20000;
    private static final long HUECO_MS = 60000;
    private static final double KY = 110701;

    /** Distancia registrada, en metros. */
    double metros;

    // Filtro: posición y velocidad en metros respecto al origen
    private boolean iniciado;
    private double lat0, lng0, kx;
    private double x, y, vx, vy, p00, p01, p11;
    private long t;
    private Double rumbo;
    private int rechazos, calmas;
    private double[] ancla;
    private final ArrayDeque<double[]> previas = new ArrayDeque<>();

    // Último punto guardado
    private boolean hayUltimo, uQuieta;
    private long uT;
    private double uLat, uLng;
    private Double uRumbo;

    private static double metrosLng(double lat) {
        double f = lat * Math.PI / 180;
        return 111412.84 * Math.cos(f) - 93.5 * Math.cos(3 * f);
    }

    /**
     * @param velocidad m/s, o null si el equipo no la da
     * @param haciaDonde grados desde el norte, o null
     * @return el punto a guardar como [ms, lat, lng, m/s, rumbo, precisión], o null
     */
    String agregar(long ms, double lat, double lng, double precision, Double velocidad, Double haciaDonde) {
        if (!(precision > 0) || precision > PRECISION_MAXIMA) return null;
        double dt = (ms - t) / 1000.0;
        if (!iniciado || dt > 20) {
            iniciar(ms, lat, lng, precision);
            return registrar(ms, precision, velocidad, velocidad != null && velocidad < QUIETO_MS);
        }
        if (dt <= 0) return null;

        double q = 4;
        double ax = x + vx * dt, ay = y + vy * dt;
        double a00 = p00 + 2 * dt * p01 + dt * dt * p11 + q * Math.pow(dt, 4) / 4;
        double a01 = p01 + dt * p11 + q * Math.pow(dt, 3) / 2;
        double a11 = p11 + q * dt * dt;

        double s = a00 + Math.pow(precision / 1.5, 2);
        double ex = (lng - lng0) * kx - ax, ey = (lat - lat0) * KY - ay;
        if ((ex * ex + ey * ey) / s > 25) {
            if (++rechazos < 4) return null;
            iniciar(ms, lat, lng, precision);
            return registrar(ms, precision, velocidad, false);
        }
        rechazos = 0;
        double k0 = a00 / s, k1 = a01 / s;
        x = ax + k0 * ex; y = ay + k0 * ey;
        vx += k1 * ex; vy += k1 * ey;
        p00 = (1 - k0) * a00; p01 = (1 - k0) * a01; p11 = a11 - k1 * a01;

        if (velocidad != null && (haciaDonde != null || velocidad < 0.5)) {
            double g = haciaDonde == null ? 0 : haciaDonde * Math.PI / 180;
            double wx = velocidad < 0.5 ? 0 : velocidad * Math.sin(g);
            double wy = velocidad < 0.5 ? 0 : velocidad * Math.cos(g);
            double sv = p11 + 0.36;
            double h0 = p01 / sv, h1 = p11 / sv;
            double fx = wx - vx, fy = wy - vy;
            x += h0 * fx; y += h0 * fy; vx += h1 * fx; vy += h1 * fy;
            p00 -= h0 * p01; p01 = (1 - h1) * p01; p11 = (1 - h1) * p11;
        }
        t = ms;

        previas.add(new double[]{t, x, y});
        while (previas.size() > 1 && t - previas.peek()[0] > 8000) previas.poll();
        double[] v0 = previas.peek();
        double rapidez = velocidad != null ? velocidad
                : t > v0[0] ? Math.hypot(x - v0[1], y - v0[2]) / Math.max(4, (t - v0[0]) / 1000) : 0;
        calmas = rapidez < QUIETO_MS ? calmas + 1 : 0;
        if (ancla != null) {
            double lejos = Math.hypot(x - ancla[0], y - ancla[1]);
            if (lejos > Math.max(10, precision) || (rapidez > 1.5 && lejos > 2)) ancla = null;
        } else if (calmas >= 3) {
            ancla = new double[]{x, y};
        }
        return registrar(ms, precision, velocidad, ancla != null);
    }

    private void iniciar(long ms, double lat, double lng, double precision) {
        iniciado = true;
        lat0 = lat; lng0 = lng; kx = metrosLng(lat);
        x = y = vx = vy = 0;
        p00 = Math.pow(precision / 1.5, 2); p01 = 0; p11 = 100;
        t = ms; rechazos = 0; calmas = 0; ancla = null; previas.clear();
    }

    private String registrar(long ms, double precision, Double medida, boolean detenida) {
        double px = ancla != null ? ancla[0] : x, py = ancla != null ? ancla[1] : y;
        double v = detenida ? 0 : medida != null ? medida : Math.hypot(vx, vy);
        if (!detenida && Math.hypot(vx, vy) > 1.5) rumbo = (Math.atan2(vx, vy) * 180 / Math.PI + 360) % 360;
        double lat = lat0 + py / KY, lng = lng0 + px / kx;

        boolean quieta = v < QUIETO_MS;
        double avance = hayUltimo ? distancia(uLat, uLng, lat, lng) : 0;
        double vuelta = hayUltimo && uRumbo != null && rumbo != null ? Math.abs((rumbo - uRumbo + 540) % 360 - 180) : 0;
        boolean toca = !hayUltimo || quieta != uQuieta || ms - uT >= LATIDO_MS
                || (!quieta && ((avance >= 8 && ms - uT >= 2000) || (avance >= 3 && vuelta >= 12)));
        if (!toca || (hayUltimo && ms <= uT)) return null;
        if (hayUltimo && ms - uT <= HUECO_MS) metros += avance;
        hayUltimo = true;
        uT = ms; uLat = lat; uLng = lng; uRumbo = rumbo; uQuieta = quieta;
        return String.format(Locale.ROOT, "[%d,%.6f,%.6f,%.1f,%s,%d]",
                ms, lat, lng, v, rumbo == null ? "null" : String.valueOf(Math.round(rumbo)), Math.round(precision));
    }

    private static double distancia(double lat1, double lng1, double lat2, double lng2) {
        return Math.hypot((lng1 - lng2) * metrosLng((lat1 + lat2) / 2), (lat1 - lat2) * KY);
    }
}
