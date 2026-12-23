package com.opnnlu.mhr;

/**
 * Decide cuándo empieza y cuándo termina un recorrido de la tableta.
 *
 * Empieza cuando la tableta va a más de 9 km/h durante tres lecturas seguidas.
 * Si el equipo no da velocidad, cuando se alejó 150 m de donde estaba (tres
 * lecturas seguidas, para que un salto del GPS no cuente). Caminar con ella no
 * basta. Termina
 * cuando lleva 10 minutos sin moverse; el fin queda en el momento en que se
 * detuvo, no 10 minutos después. No usa nada de Android para poder probarlo aparte.
 */
final class Movimiento {
    /** No es final sólo para que la versión de prueba lo acorte (RecorridoService). */
    static long PAUSA_MS = 10 * 60_000;
    /** Al empezar se incluye lo registrado justo antes, para no perder la salida. */
    static final long PREVIO_MS = 30_000;
    /** Después de detenerse se conserva un poco, para ver dónde quedó. */
    static final long LLEGADA_MS = 30_000;

    private static final double PRECISION = 25;       // m; lecturas peores no deciden nada
    private static final double ARRANQUE_MS = 2.5;    // 9 km/h
    private static final double ANDANDO_MS = 1.5;
    private static final double LEJOS_M = 150;
    private static final double KY = 110701;

    boolean enRuta;
    /** Última vez que se movió, en ms. */
    long ultimoMovimiento;

    private int rapidas, lejanas;
    private double[] ancla;     // {lat, lng}: dónde está detenida

    /** @return true si con esta lectura empieza un recorrido */
    boolean leer(long t, double lat, double lng, double precision, Double velocidad) {
        if (!(precision > 0) || precision > PRECISION) return false;
        boolean rapida = velocidad != null && velocidad >= ARRANQUE_MS;
        if (!enRuta) {
            rapidas = rapida ? rapidas + 1 : 0;
            if (ancla == null) ancla = new double[]{lat, lng};
            boolean lejos = metros(ancla, lat, lng) > LEJOS_M;
            if (lejos && velocidad != null && !rapida) {
                // Se alejó pero el GPS dice que va despacio: fue un salto (p. ej. la
                // posición vieja con que arranca) o la llevan caminando. No es salida.
                ancla = new double[]{lat, lng};
                lejos = false;
            }
            // Tres lecturas seguidas: un salto del GPS no cuenta
            lejanas = lejos ? lejanas + 1 : 0;
            if (rapidas >= 3 || lejanas >= 3) {
                enRuta = true;
                ultimoMovimiento = t;
                ancla = new double[]{lat, lng};
                return true;
            }
            return false;
        }
        if (ancla == null) ancla = new double[]{lat, lng};
        if ((velocidad != null && velocidad >= ANDANDO_MS) || metros(ancla, lat, lng) > Math.max(40, 2 * precision)) {
            ultimoMovimiento = Math.max(ultimoMovimiento, t);
            ancla = new double[]{lat, lng};
        }
        return false;
    }

    /** Sigue un recorrido que ya estaba en curso (p. ej. tras reiniciar la tableta). */
    void reanudar(long ultimo) {
        enRuta = true;
        ultimoMovimiento = ultimo;
        ancla = null;
        rapidas = lejanas = 0;
    }

    /** @return el fin del recorrido si ya lleva 10 minutos sin moverse, o 0 */
    long vencido(long ahora) {
        if (!enRuta || ahora - ultimoMovimiento < PAUSA_MS) return 0;
        enRuta = false;
        rapidas = lejanas = 0;
        ancla = null;
        return ultimoMovimiento + LLEGADA_MS;
    }

    private static double metros(double[] a, double lat, double lng) {
        if (a == null) return 0;
        double kx = 111412.84 * Math.cos(lat * Math.PI / 180);
        return Math.hypot((a[1] - lng) * kx, (a[0] - lat) * KY);
    }
}
