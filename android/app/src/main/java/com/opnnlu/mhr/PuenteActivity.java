package com.opnnlu.mhr;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * Recibe lo que pide la página de administración:
 *   mhr://tableta/configurar?id&llave&nombre  da de alta esta tableta
 *   mhr://tableta/quitar?id                   la da de baja
 *   mhr://tableta/revisar                     vuelve a revisar los permisos
 * No se ve, salvo cuando hay que pedir un permiso.
 *
 * Cualquier página puede abrir estos enlaces. Por eso se validan los datos, el
 * destino del envío es fijo y la llave sólo sirve si un administrador la registró.
 */
public final class PuenteActivity extends Activity {
    private static final int PERMISOS = 1, AJUSTES = 2;
    private static final String FONDO = "android.permission.ACCESS_BACKGROUND_LOCATION";

    private int paso;
    private boolean alta;

    @Override
    protected void onCreate(Bundle guardado) {
        super.onCreate(guardado);
        if (guardado == null) atender();
        else {
            // Android cerró la app mientras estaba en los ajustes: sigue donde iba
            paso = guardado.getInt("paso");
            alta = guardado.getBoolean("alta");
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle b) {
        super.onSaveInstanceState(b);
        b.putInt("paso", paso);
        b.putBoolean("alta", alta);
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        atender();
    }

    private void atender() {
        Uri u = getIntent().getData();
        String accion = u == null || !u.isHierarchical() || !"tableta".equals(u.getHost()) ? "" : String.valueOf(u.getLastPathSegment());
        Tableta t = Tableta.de(this);
        paso = 0;
        alta = false;
        if (accion.equals("configurar") && valido(u)) {
            Tableta.guardar(this, u.getQueryParameter("id"), u.getQueryParameter("llave"), u.getQueryParameter("nombre").trim());
            alta = true;
            siguiente();
        } else if (accion.equals("revisar") && t != null) {
            siguiente();
        } else if (accion.equals("quitar") && t != null && t.id.equals(u.getQueryParameter("id"))) {
            Tableta.borrar(this);
            Toast.makeText(this, "Esta tableta ya no registra su ubicación.", Toast.LENGTH_LONG).show();
            finish();
        } else {
            finish();
        }
    }

    private static boolean valido(Uri u) {
        String id = u.getQueryParameter("id"), llave = u.getQueryParameter("llave"), nombre = u.getQueryParameter("nombre");
        if (id == null || llave == null || nombre == null) return false;
        try {
            return UUID.fromString(id).toString().equals(id) && llave.matches("[0-9a-f]{64}")
                    && !nombre.trim().isEmpty() && nombre.trim().length() <= 40;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    // ── Pasos ────────────────────────────────────────────────────────────────
    private boolean concedido(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }

    private boolean sinFondo() { return Build.VERSION.SDK_INT >= 29 && !concedido(FONDO); }

    private static boolean esHuawei() {
        String m = Build.MANUFACTURER.toLowerCase(Locale.ROOT);
        return m.contains("huawei") || m.contains("honor");
    }

    /** Cada paso que necesita a la persona sale de aquí y vuelve con siguiente(). */
    private void siguiente() {
        while (true) {
            switch (paso++) {
                case 0: {
                    List<String> faltan = new ArrayList<>();
                    if (!concedido(Manifest.permission.ACCESS_FINE_LOCATION)) {
                        // Android 12+ exige pedir ambas para poder elegir la precisa
                        faltan.add(Manifest.permission.ACCESS_FINE_LOCATION);
                        faltan.add(Manifest.permission.ACCESS_COARSE_LOCATION);
                    }
                    if (Build.VERSION.SDK_INT >= 33 && !concedido(Manifest.permission.POST_NOTIFICATIONS)) {
                        faltan.add(Manifest.permission.POST_NOTIFICATIONS);
                    }
                    if (faltan.isEmpty()) break;
                    requestPermissions(faltan.toArray(new String[0]), PERMISOS);
                    return;
                }
                case 1:
                    if (concedido(Manifest.permission.ACCESS_FINE_LOCATION)) break;
                    dialogo(concedido(Manifest.permission.ACCESS_COARSE_LOCATION) ? "Falta la ubicación precisa" : "Falta el permiso de ubicación",
                            "Sin él la tableta no registra su ruta. En los ajustes de la app entra a Permisos, Ubicación, "
                                    + "elige «Permitir todo el tiempo» y activa «Usar ubicación precisa».",
                            "Abrir ajustes", () -> { paso = 0; abrir(ajustesApp()); }, "Ahora no", this::finish);
                    return;
                case 2:
                    if (!sinFondo()) break;
                    dialogo("Un permiso más",
                            "Para que siga registrando después de reiniciarse, en la pantalla siguiente elige «Permitir todo el tiempo».",
                            "Continuar", () -> requestPermissions(new String[]{FONDO}, PERMISOS), null, null);
                    return;
                case 3:
                    if (!sinFondo()) break;
                    dialogo("Falta «Permitir todo el tiempo»",
                            "Registra mientras esté encendida, pero si se reinicia no volverá a empezar sola hasta que alguien abra MHR.",
                            "Abrir ajustes", () -> abrir(ajustesApp()), "Seguir así", this::siguiente);
                    return;
                case 4:
                    if (getSystemService(LocationManager.class).isProviderEnabled(LocationManager.GPS_PROVIDER)) break;
                    dialogo("La ubicación de la tableta está apagada", "Actívala para que se registre la ruta.",
                            "Activarla", () -> abrir(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)), "Ahora no", this::siguiente);
                    return;
                case 5:
                    if (getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())) break;
                    pedirBateria();
                    return;
                case 6:
                    if (!esHuawei()) break;
                    dialogo("Último paso en Huawei",
                            "Para que no se cierre sola: en la lista que se abre busca MHR, desactiva «Gestionar automáticamente» "
                                    + "y deja encendidas «Inicio automático», «Inicio secundario» y «Ejecutar en segundo plano».",
                            "Abrir la lista", this::abrirInicioHuawei, "Ya está", this::siguiente);
                    return;
                default:
                    terminar();
                    return;
            }
        }
    }

    private void terminar() {
        Tableta t = Tableta.de(this);
        boolean ok = t != null && concedido(Manifest.permission.ACCESS_FINE_LOCATION) && Tableta.arrancar(this);
        if (ok) Toast.makeText(this, (alta ? "Listo: «" + t.nombre + "»" : "Esta tableta") + " registra su ubicación.", Toast.LENGTH_LONG).show();
        finish();
    }

    @Override
    public void onRequestPermissionsResult(int codigo, String[] permisos, int[] resultados) {
        siguiente();
    }

    @Override
    protected void onActivityResult(int codigo, int resultado, Intent datos) {
        siguiente();
    }

    // ── Ayudas ───────────────────────────────────────────────────────────────
    private void dialogo(String titulo, String texto, String si, Runnable alSi, String no, Runnable alNo) {
        AlertDialog.Builder b = new AlertDialog.Builder(this).setTitle(titulo).setMessage(texto)
                .setPositiveButton(si, (d, x) -> alSi.run())
                .setCancelable(false);
        if (no != null) b.setNegativeButton(no, (d, x) -> alNo.run());
        b.show();
    }

    private Intent ajustesApp() {
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()));
    }

    private void abrir(Intent i) {
        try {
            startActivityForResult(i, AJUSTES);
        } catch (ActivityNotFoundException | SecurityException e) {
            siguiente();
        }
    }

    @SuppressLint("BatteryLife")
    private void pedirBateria() {
        abrir(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
    }

    /** La pantalla cambia de lugar según la versión; si no hay ninguna, los ajustes de la app. */
    private void abrirInicioHuawei() {
        String[][] pantallas = {
                {"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
                {"com.hihonor.systemmanager", "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
                {"com.huawei.systemmanager", "com.huawei.systemmanager.appcontrol.activity.StartupAppControlActivity"},
                {"com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity"},
        };
        for (String[] p : pantallas) {
            try {
                startActivityForResult(new Intent().setComponent(new ComponentName(p[0], p[1])), AJUSTES);
                return;
            } catch (ActivityNotFoundException | SecurityException e) {
                // la siguiente
            }
        }
        abrir(ajustesApp());
    }
}
