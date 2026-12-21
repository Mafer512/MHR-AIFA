package com.opnnlu.mhr;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Registra el recorrido mientras dura, también con la pantalla apagada.
 *
 * Es un servicio en primer plano: Android obliga a mostrar una notificación fija,
 * así que quien conduce siempre ve que se está registrando y puede finalizarlo.
 * Cada punto se guarda en el teléfono y se envía cada 5 s; sin señal, se acumula.
 */
public final class RecorridoService extends Service implements LocationListener {
    static final String FINALIZAR = "finalizar";
    /** Por si alguien olvida finalizar. Igual que MAXIMO_MS en recorrido-nativo.js. */
    static final long MAXIMO_MS = 14L * 3600 * 1000;

    private static final long TIC_MS = 5000, REINTENTO_MS = 15000, SIN_GPS_MS = 15000;
    private static final int NOTA = 1, NOTA_AVISO = 2;
    private static final String CANAL = "recorrido", CANAL_AVISO = "avisos";

    // Los campos siguientes se usan sólo desde `hilo`; la red va aparte.
    private HandlerThread trabajador;
    private Handler hilo;
    private final ExecutorService red = Executors.newSingleThreadExecutor();
    private PowerManager.WakeLock despierto;
    private LocationManager gps;
    private Almacen almacen;

    private Almacen.Recorrido r;
    private Trazador trazador;
    private boolean enviando;
    private long siguienteEnvio, ultimoBueno;
    private int precision;
    private Envio.Resultado envio = Envio.Resultado.LISTO;
    private String textoPrevio;

    @Override
    public void onCreate() {
        almacen = Almacen.de(this);
        gps = getSystemService(LocationManager.class);
        despierto = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mhr:recorrido");
        despierto.setReferenceCounted(false);
        trabajador = new HandlerThread("recorrido");
        trabajador.start();
        hilo = new Handler(trabajador.getLooper());
        NotificationManager m = getSystemService(NotificationManager.class);
        m.createNotificationChannel(new NotificationChannel(CANAL, "Recorrido en curso", NotificationManager.IMPORTANCE_LOW));
        m.createNotificationChannel(new NotificationChannel(CANAL_AVISO, "Avisos del recorrido", NotificationManager.IMPORTANCE_HIGH));
    }

    @Override
    public IBinder onBind(Intent i) { return null; }

    @Override
    public int onStartCommand(Intent i, int marcas, int id) {
        if (i != null && FINALIZAR.equals(i.getAction())) {
            hilo.post(() -> terminar(System.currentTimeMillis()));
            return START_NOT_STICKY;
        }
        Almacen.Recorrido actual = almacen.activo();
        try {
            Notification n = nota(actual, "Buscando GPS…");
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTA, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(NOTA, n);
        } catch (SecurityException | IllegalStateException e) {
            // Android 12+ no deja reiniciarlo solo si la app no está a la vista
            if (actual != null) avisarInterrupcion();
            stopSelf();
            return START_NOT_STICKY;
        }
        if (actual == null) {
            hilo.post(this::detener);
            return START_NOT_STICKY;
        }
        // Sin intent, el sistema lo reinició tras cerrarlo por falta de memoria. En
        // algunas versiones arranca pero sin ubicación: el aviso se quita al recibirla.
        if (i == null) avisarInterrupcion();
        hilo.post(() -> arrancar(actual));
        return START_STICKY;
    }

    private void arrancar(Almacen.Recorrido actual) {
        if (r != null && r.id.equals(actual.id)) return;
        r = actual;
        trazador = new Trazador();
        trazador.metros = r.metros;
        ultimoBueno = 0;
        textoPrevio = null;
        despierto.acquire(MAXIMO_MS);
        gps.removeUpdates(this);
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                && gps.getAllProviders().contains(LocationManager.GPS_PROVIDER)) {
            gps.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000, 0, this, trabajador.getLooper());
        }
        hilo.removeCallbacks(tic);
        hilo.postDelayed(tic, TIC_MS);
    }

    @Override
    public void onLocationChanged(Location l) {
        if (r == null || !l.hasAccuracy()) return;
        long ahora = System.currentTimeMillis();
        // Algunos equipos entregan una hora de GPS equivocada
        long t = Math.abs(l.getTime() - ahora) < 60000 ? l.getTime() : ahora;
        precision = Math.round(l.getAccuracy());
        if (l.getAccuracy() <= Trazador.PRECISION_MAXIMA) {
            if (ultimoBueno == 0) getSystemService(NotificationManager.class).cancel(NOTA_AVISO);
            ultimoBueno = ahora;
        }
        // Un rumbo dudoso desvía la ruta más de lo que ayuda
        boolean rumbo = l.hasBearing() && !(l.hasBearingAccuracy() && l.getBearingAccuracyDegrees() > 20);
        String punto = trazador.agregar(t, l.getLatitude(), l.getLongitude(), l.getAccuracy(),
                l.hasSpeed() ? (double) l.getSpeed() : null, rumbo ? (double) l.getBearing() : null);
        if (punto == null) return;
        almacen.agregar(r.id, punto, t, trazador.metros);
    }

    // Obligatorios antes de Android 11
    @Override public void onProviderEnabled(String p) { }
    @Override public void onProviderDisabled(String p) { }
    @Override public void onStatusChanged(String p, int estado, Bundle extras) { }

    private final Runnable tic = new Runnable() {
        @Override
        public void run() {
            if (r == null) return;
            if (System.currentTimeMillis() - r.inicio > MAXIMO_MS) {
                terminar(0);    // en su último punto
                return;
            }
            enviar();
            pintar();
            hilo.postDelayed(this, TIC_MS);
        }
    };

    private void enviar() {
        if (enviando || System.currentTimeMillis() < siguienteEnvio) return;
        enviando = true;
        String id = r.id;
        red.execute(() -> {
            Envio.Resultado res = Envio.enviar(this);
            hilo.post(() -> {
                enviando = false;
                envio = res;
                if (res != Envio.Resultado.LISTO) siguienteEnvio = System.currentTimeMillis() + REINTENTO_MS;
                if (res == Envio.Resultado.TERMINADO_FUERA && r != null && r.id.equals(id)) {
                    almacen.quitar(id);     // ya está cerrado en la base
                    detener();
                }
            });
        });
    }

    private void terminar(long fin) {
        Almacen.Recorrido actual = almacen.activo();
        if (actual != null) almacen.cerrar(actual, fin);
        r = null;
        gps.removeUpdates(this);
        if (!almacen.hayPendientes()) {
            detener();
            return;
        }
        EnvioPendiente.programar(this);     // por si el envío siguiente falla
        red.execute(() -> {
            Envio.enviar(this);
            // Puede haber empezado otro recorrido mientras se enviaba
            hilo.post(() -> { if (almacen.activo() == null) detener(); });
        });
    }

    private void detener() {
        r = null;
        gps.removeUpdates(this);
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        gps.removeUpdates(this);
        despierto.release();
        trabajador.quit();
        red.shutdown();
    }

    // ── Notificaciones ───────────────────────────────────────────────────────
    private void pintar() {
        String senal;
        if (!gps.isProviderEnabled(LocationManager.GPS_PROVIDER)) senal = "Activa la ubicación del teléfono";
        else if (ultimoBueno == 0) senal = "Buscando GPS…";
        else if (System.currentTimeMillis() - ultimoBueno > SIN_GPS_MS) senal = "Sin señal GPS";
        else senal = "GPS ±" + precision + " m";
        String texto = String.format(Locale.ROOT, "%.1f km · %s", trazador.metros / 1000, senal);
        if (envio == Envio.Resultado.SIN_ENVIAR) texto += " · Sin internet, guardado en el teléfono";
        if (envio == Envio.Resultado.SIN_REGISTRAR) texto += " · Abre MHR para enviarlo";
        if (texto.equals(textoPrevio)) return;
        textoPrevio = texto;
        getSystemService(NotificationManager.class).notify(NOTA, nota(r, texto));
    }

    private Notification nota(Almacen.Recorrido de, String texto) {
        Notification.Builder b = new Notification.Builder(this, CANAL)
                .setSmallIcon(R.drawable.ic_recorrido)
                .setColor(getColor(R.color.verde))
                .setContentTitle(de == null ? "Recorrido" : "Recorrido en curso · " + de.camioneta)
                .setContentText(texto)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_SERVICE)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(PendingIntent.getActivity(this, 0, abrirApp(), PendingIntent.FLAG_IMMUTABLE))
                .addAction(new Notification.Action.Builder(null, "Finalizar", puente("preguntar")).build());
        if (de != null) b.setWhen(de.inicio).setShowWhen(true).setUsesChronometer(true);
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
    }

    private void avisarInterrupcion() {
        EnvioPendiente.programar(this);
        getSystemService(NotificationManager.class).notify(NOTA_AVISO, new Notification.Builder(this, CANAL_AVISO)
                .setSmallIcon(R.drawable.ic_recorrido)
                .setColor(getColor(R.color.verde))
                .setContentTitle("Tu recorrido se interrumpió")
                .setContentText("Toca para seguir registrando.")
                .setAutoCancel(true)
                .setContentIntent(puente("reanudar"))
                .build());
    }

    /** Igual que tocar el ícono: si la app ya está abierta, vuelve a donde estaba. */
    private Intent abrirApp() {
        return new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                .setClass(this, LauncherActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
    }

    private PendingIntent puente(String accion) {
        return PendingIntent.getActivity(this, 0,
                new Intent(Intent.ACTION_VIEW, Uri.parse("mhr://recorrido/" + accion), this, PuenteActivity.class)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_IMMUTABLE);
    }
}
