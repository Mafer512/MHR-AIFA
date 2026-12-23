package com.opnnlu.mhr;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;

import java.util.ArrayDeque;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Registra la ubicación de la tableta mientras esté encendida, también con la
 * pantalla apagada. Nadie lo inicia ni lo termina: Movimiento corta los recorridos.
 *
 * Es un servicio en primer plano: Android obliga a mostrar una notificación fija
 * y el ícono de ubicación. Se deja discreta, sin datos del recorrido.
 * Cada punto se guarda en la tableta y se envía; sin señal, se acumula.
 */
public final class RecorridoService extends Service implements LocationListener {
    private static final long TIC_MS = 5000, ESTADO_MS = 60_000, REINTENTO_MS = 15_000, SIN_GPS_MS = 15_000;
    private static final int NOTA = 1, NOTA_AVISO = 2;
    private static final String CANAL = "registro", CANAL_AVISO = "avisos";

    // Los campos siguientes se usan sólo desde `hilo`; la red va aparte.
    private HandlerThread trabajador;
    private Handler hilo;
    private final ExecutorService red = Executors.newSingleThreadExecutor();
    private PowerManager.WakeLock despierto;
    private LocationManager gps;
    private Almacen almacen;

    private boolean corriendo, escuchando;
    private final Movimiento movimiento = new Movimiento();
    private final ArrayDeque<Location> previas = new ArrayDeque<>();
    private Almacen.Recorrido r;
    private Trazador trazador;
    private Location lectura;
    private long ultimoBueno, ultimoEnvio, siguienteEnvio, ultimaEscucha;
    private boolean enviando;
    private String avisoPrevio = "";

    @Override
    public void onCreate() {
        // En la versión de prueba no hay que esperar 10 minutos para ver un recorrido terminar
        if (BuildConfig.DEBUG) Movimiento.PAUSA_MS = 2 * 60_000;
        almacen = Almacen.de(this);
        gps = getSystemService(LocationManager.class);
        // Huawei cierra las apps que mantienen la tableta despierta, salvo con este nombre
        String marca = Build.MANUFACTURER.toLowerCase(Locale.ROOT);
        String nombre = marca.contains("huawei") || marca.contains("honor") ? "LocationManagerService" : "mhr:registro";
        despierto = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, nombre);
        despierto.setReferenceCounted(false);
        trabajador = new HandlerThread("registro");
        trabajador.start();
        hilo = new Handler(trabajador.getLooper());
        canales(this);
    }

    private static void canales(Context c) {
        NotificationManager m = c.getSystemService(NotificationManager.class);
        m.createNotificationChannel(new NotificationChannel(CANAL, "Registro de ubicación", NotificationManager.IMPORTANCE_LOW));
        m.createNotificationChannel(new NotificationChannel(CANAL_AVISO, "Avisos del registro", NotificationManager.IMPORTANCE_HIGH));
    }

    @Override
    public IBinder onBind(Intent i) { return null; }

    @Override
    public int onStartCommand(Intent i, int marcas, int id) {
        if (Tableta.de(this) == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        try {
            Notification n = nota(problema());
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTA, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(NOTA, n);
        } catch (SecurityException | IllegalStateException e) {
            // Sin permiso de ubicación, o Android no deja arrancarlo desde atrás
            avisarDetenido(this);
            stopSelf();
            return START_NOT_STICKY;
        }
        getSystemService(NotificationManager.class).cancel(NOTA_AVISO);
        hilo.post(this::arrancar);
        return START_STICKY;
    }

    private void arrancar() {
        if (!corriendo) {
            corriendo = true;
            Almacen.Recorrido abierto = almacen.activo();
            if (abierto != null) {
                long ultimo = Math.max(abierto.ultimo, abierto.inicio);
                if (System.currentTimeMillis() - ultimo >= Movimiento.PAUSA_MS) {
                    // Se apagó en camino y pasó un buen rato: termina en su último punto
                    Log.i("MHR", "Termina el recorrido que quedó abierto: " + abierto.id);
                    almacen.cerrar(abierto, ultimo);
                } else {
                    Log.i("MHR", "Sigue el recorrido en curso: " + abierto.id);
                    r = abierto;
                    trazador = new Trazador();
                    trazador.metros = r.metros;
                    movimiento.reanudar(ultimo);
                }
            }
            hilo.post(tic);
        }
        escuchar();
    }

    /** Pide el GPS. Si faltaba el permiso, se vuelve a intentar cada minuto. */
    private void escuchar() {
        ultimaEscucha = System.currentTimeMillis();
        if (escuchando) return;
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
                || !gps.getAllProviders().contains(LocationManager.GPS_PROVIDER)) return;
        gps.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000, 0, this, trabajador.getLooper());
        escuchando = true;
    }

    @Override
    public void onLocationChanged(Location l) {
        if (!l.hasAccuracy()) return;
        long ahora = System.currentTimeMillis();
        // Algunos equipos entregan una hora de GPS equivocada
        if (Math.abs(l.getTime() - ahora) >= 60000) l.setTime(ahora);
        long t = l.getTime();
        lectura = l;
        if (l.getAccuracy() <= Trazador.PRECISION_MAXIMA) ultimoBueno = ahora;

        Double velocidad = l.hasSpeed() ? (double) l.getSpeed() : null;
        boolean empieza = movimiento.leer(t, l.getLatitude(), l.getLongitude(), l.getAccuracy(), velocidad);
        if (r == null && !empieza) {
            previas.add(l);
            while (!previas.isEmpty() && t - previas.peek().getTime() > Movimiento.PREVIO_MS) previas.poll();
            return;
        }
        if (r == null) {
            long inicio = previas.isEmpty() ? t : Math.min(t, previas.peek().getTime());
            String id = UUID.randomUUID().toString();
            almacen.abrir(id, inicio);
            r = almacen.activo();
            Log.i("MHR", "Empieza un recorrido: " + id);
            trazador = new Trazador();
            for (Location p : previas) guardar(p);
            previas.clear();
            siguienteEnvio = 0;
        }
        guardar(l);
    }

    private void guardar(Location l) {
        // Un rumbo dudoso desvía la ruta más de lo que ayuda
        boolean rumbo = l.hasBearing() && !(l.hasBearingAccuracy() && l.getBearingAccuracyDegrees() > 20);
        String punto = trazador.agregar(l.getTime(), l.getLatitude(), l.getLongitude(), l.getAccuracy(),
                l.hasSpeed() ? (double) l.getSpeed() : null, rumbo ? (double) l.getBearing() : null);
        if (punto != null) almacen.agregar(r.id, punto, l.getTime(), trazador.metros);
    }

    // Obligatorios antes de Android 11
    @Override public void onProviderEnabled(String p) { }
    @Override public void onProviderDisabled(String p) { }
    @Override public void onStatusChanged(String p, int estado, Bundle extras) { }

    private final Runnable tic = new Runnable() {
        @Override
        public void run() {
            long ahora = System.currentTimeMillis();
            // Se renueva en cada vuelta: si algo falla, no queda despierta para siempre
            despierto.acquire(10 * 60_000);
            if (ahora - ultimaEscucha >= 60_000) escuchar();
            long fin = movimiento.vencido(ahora);
            if (r != null && fin > 0) {
                Log.i("MHR", "Termina el recorrido, detenida desde hace " + (ahora - fin) / 1000 + " s: " + r.id);
                almacen.cerrar(r, Math.min(ahora, fin));
                r = null;
                trazador = null;
                siguienteEnvio = 0;
            }
            boolean pendiente = r != null || almacen.hayPendientes();
            if (!enviando && ahora >= siguienteEnvio && ahora - ultimoEnvio >= (pendiente ? TIC_MS : ESTADO_MS)) enviar();
            pintar();
            if (corriendo) hilo.postDelayed(this, TIC_MS);
        }
    };

    private void enviar() {
        Tableta tableta = Tableta.de(this);
        if (tableta == null) {
            detener();
            return;
        }
        enviando = true;
        String estado = estado();
        red.execute(() -> {
            Envio.Resultado res = Envio.enviar(this, tableta, estado);
            hilo.post(() -> {
                enviando = false;
                ultimoEnvio = System.currentTimeMillis();
                if (res == Envio.Resultado.SIN_ENVIAR) siguienteEnvio = ultimoEnvio + REINTENTO_MS;
                if (res == Envio.Resultado.BAJA) {
                    Tableta.borrar(this);
                    detener();
                }
            });
        });
    }

    private String estadoGps() {
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) return "sin_permiso";
        if (!gps.isProviderEnabled(LocationManager.GPS_PROVIDER)) return "apagado";
        long ahora = System.currentTimeMillis();
        if (ahora - ultimoBueno <= SIN_GPS_MS) return "bien";
        if (lectura != null && ahora - lectura.getTime() <= SIN_GPS_MS) return "debil";
        return "sin_senal";
    }

    private String estado() {
        StringBuilder b = new StringBuilder("{\"t\":").append(System.currentTimeMillis());
        Location l = lectura;
        if (l != null && System.currentTimeMillis() - l.getTime() < 120_000) {
            b.append(String.format(Locale.ROOT, ",\"lat\":%.6f,\"lng\":%.6f,\"prec\":%d",
                    l.getLatitude(), l.getLongitude(), Math.round(l.getAccuracy())));
        }
        Intent bat = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (bat != null) {
            int nivel = bat.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), escala = bat.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
            int carga = bat.getIntExtra(BatteryManager.EXTRA_STATUS, 0);
            if (nivel >= 0 && escala > 0) b.append(",\"bateria\":").append(Math.round(100f * nivel / escala));
            b.append(",\"cargando\":").append(carga == BatteryManager.BATTERY_STATUS_CHARGING || carga == BatteryManager.BATTERY_STATUS_FULL);
        }
        return b.append(",\"gps\":\"").append(estadoGps()).append("\",\"version\":\"")
                .append(BuildConfig.VERSION_NAME).append("\"}").toString();
    }

    private void detener() {
        corriendo = false;
        hilo.removeCallbacks(tic);
        gps.removeUpdates(this);
        escuchando = false;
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
    /** Lo que impide registrar, o "" si nada. */
    private String problema() {
        String g = estadoGps();
        if (g.equals("sin_permiso")) return "Falta el permiso de ubicación. Toca para revisarlo.";
        if (g.equals("apagado")) return "La ubicación está apagada. Toca para activarla.";
        return "";
    }

    private void pintar() {
        String p = problema();
        if (p.equals(avisoPrevio)) return;
        avisoPrevio = p;
        getSystemService(NotificationManager.class).notify(NOTA, nota(p));
    }

    private Notification nota(String problema) {
        Notification.Builder b = new Notification.Builder(this, CANAL)
                .setSmallIcon(R.drawable.ic_recorrido)
                .setColor(getColor(R.color.marino))
                .setContentTitle(problema.isEmpty() ? "Registro de ubicación activo" : "El registro de ubicación está detenido")
                .setContentText(problema.isEmpty() ? "Esta tableta registra su ruta para el control de recorridos." : problema)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setCategory(Notification.CATEGORY_SERVICE)
                .setContentIntent(problema.isEmpty()
                        ? PendingIntent.getActivity(this, 0, abrirApp(this), PendingIntent.FLAG_IMMUTABLE)
                        : revisar(this));
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
    }

    /** No se pudo arrancar desde atrás: un toque lo arranca desde el frente. */
    static void avisarDetenido(Context c) {
        canales(c);
        c.getSystemService(NotificationManager.class).notify(NOTA_AVISO, new Notification.Builder(c, CANAL_AVISO)
                .setSmallIcon(R.drawable.ic_recorrido)
                .setColor(c.getColor(R.color.marino))
                .setContentTitle("El registro de ubicación se detuvo")
                .setContentText("Toca para reactivarlo.")
                .setOngoing(true)
                .setContentIntent(revisar(c))
                .build());
    }

    /** Igual que tocar el ícono: si la app ya está abierta, vuelve a donde estaba. */
    static Intent abrirApp(Context c) {
        return new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                .setClass(c, Inicio.class)
                .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
    }

    private static PendingIntent revisar(Context c) {
        return PendingIntent.getActivity(c, 1,
                new Intent(Intent.ACTION_VIEW, Uri.parse("mhr://tableta/revisar"), c, PuenteActivity.class)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_IMMUTABLE);
    }
}
