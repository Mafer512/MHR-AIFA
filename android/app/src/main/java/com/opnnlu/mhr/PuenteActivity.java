package com.opnnlu.mhr;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Recibe lo que pide la página: mhr://recorrido/iniciar y mhr://recorrido/finalizar.
 * No se ve, salvo cuando hay que pedir un permiso o confirmar algo.
 *
 * Cualquier página puede abrir estos enlaces. Por eso se validan los datos, el
 * destino del envío es fijo y terminar exige conocer el id del recorrido.
 */
public final class PuenteActivity extends Activity {

    @Override
    protected void onCreate(Bundle guardado) {
        super.onCreate(guardado);
        if (guardado == null) atender();
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        atender();
    }

    private void atender() {
        Uri u = getIntent().getData();
        String accion = u == null || !u.isHierarchical() ? null : u.getLastPathSegment();
        Almacen.Recorrido actual = Almacen.de(this).activo();
        if ("iniciar".equals(accion) && valido(u)) {
            pedirPermisos();
        } else if ("reanudar".equals(accion) && actual != null) {
            pedirPermisos();
        } else if ("finalizar".equals(accion) && actual != null && actual.id.equals(u.getQueryParameter("id"))) {
            finalizar();
        } else if ("preguntar".equals(accion) && actual != null) {
            new AlertDialog.Builder(this)
                    .setTitle("¿Finalizar el recorrido?")
                    .setMessage("Se dejará de registrar tu ubicación.")
                    .setPositiveButton("Finalizar", (d, b) -> finalizar())
                    .setNegativeButton("Seguir registrando", (d, b) -> finish())
                    .setOnCancelListener(d -> finish())
                    .show();
        } else {
            finish();
        }
    }

    private static boolean valido(Uri u) {
        String id = u.getQueryParameter("id"), llave = u.getQueryParameter("llave"), camioneta = u.getQueryParameter("camioneta");
        if (id == null || llave == null || camioneta == null) return false;
        try {
            long inicio = Long.parseLong(String.valueOf(u.getQueryParameter("inicio")));
            return UUID.fromString(id).toString().equals(id) && llave.matches("[0-9a-f]{64}")
                    && !camioneta.isEmpty() && camioneta.length() <= 40
                    && Math.abs(System.currentTimeMillis() - inicio) < RecorridoService.MAXIMO_MS;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    // ── Permisos ─────────────────────────────────────────────────────────────
    private boolean concedido(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }

    private void pedirPermisos() {
        List<String> faltan = new ArrayList<>();
        if (!concedido(Manifest.permission.ACCESS_FINE_LOCATION)) {
            // Android 12+ exige pedir ambas para poder elegir la precisa
            faltan.add(Manifest.permission.ACCESS_FINE_LOCATION);
            faltan.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        }
        if (Build.VERSION.SDK_INT >= 33 && !concedido(Manifest.permission.POST_NOTIFICATIONS)) {
            faltan.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (faltan.isEmpty()) comenzar();
        else requestPermissions(faltan.toArray(new String[0]), 1);
    }

    @Override
    public void onRequestPermissionsResult(int codigo, String[] permisos, int[] resultados) {
        if (permisos.length == 0) {     // la pregunta se interrumpió
            finish();
            return;
        }
        if (concedido(Manifest.permission.ACCESS_FINE_LOCATION)) {
            comenzar();
            return;
        }
        boolean aproximada = concedido(Manifest.permission.ACCESS_COARSE_LOCATION);
        new AlertDialog.Builder(this)
                .setTitle(aproximada ? "Falta la ubicación precisa" : "Falta el permiso de ubicación")
                .setMessage("No se está registrando el recorrido. En los ajustes de la app entra a Permisos, Ubicación, "
                        + "permítela mientras la app está en uso y activa la ubicación precisa. Después vuelve a MHR y toca Reactivar.")
                .setPositiveButton("Abrir ajustes", (d, b) -> {
                    startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
                    finish();
                })
                .setNegativeButton("Ahora no", (d, b) -> finish())
                .setOnCancelListener(d -> finish())
                .show();
    }

    private void comenzar() {
        Uri u = getIntent().getData();
        if ("iniciar".equals(u.getLastPathSegment())) {
            Almacen.de(this).abrir(u.getQueryParameter("id"), u.getQueryParameter("llave"),
                    u.getQueryParameter("camioneta"), Long.parseLong(u.getQueryParameter("inicio")));
        }
        startForegroundService(new Intent(this, RecorridoService.class));

        if (!getSystemService(LocationManager.class).isProviderEnabled(LocationManager.GPS_PROVIDER)) {
            new AlertDialog.Builder(this)
                    .setTitle("La ubicación del teléfono está apagada")
                    .setMessage("Actívala para que se registre el recorrido.")
                    .setPositiveButton("Activarla", (d, b) -> {
                        startActivity(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
                        finish();
                    })
                    .setOnCancelListener(d -> finish())
                    .show();
            return;
        }
        pedirBateria();
        finish();
    }

    /** Varias marcas cierran las apps para ahorrar batería; se pide una sola vez. */
    @SuppressLint("BatteryLife")
    private void pedirBateria() {
        SharedPreferences p = getSharedPreferences("mhr", MODE_PRIVATE);
        if (p.getBoolean("bateria", false)
                || getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())) return;
        p.edit().putBoolean("bateria", true).apply();
        try {
            startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
        } catch (ActivityNotFoundException e) {
            // Algunos equipos no tienen esa pantalla
        }
    }

    private void finalizar() {
        startService(new Intent(this, RecorridoService.class).setAction(RecorridoService.FINALIZAR));
        finish();
    }
}
