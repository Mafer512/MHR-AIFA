package com.opnnlu.mhr;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

/**
 * Datos con que un administrador dio de alta esta tableta.
 * Sin ellos la app sólo abre el sitio y no registra nada.
 */
final class Tableta {
    final String id, llave, nombre;

    private Tableta(String id, String llave, String nombre) {
        this.id = id;
        this.llave = llave;
        this.nombre = nombre;
    }

    private static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences("tableta", Context.MODE_PRIVATE);
    }

    /** @return la tableta, o null si no está dada de alta */
    static Tableta de(Context c) {
        SharedPreferences p = prefs(c);
        String id = p.getString("id", null), llave = p.getString("llave", null);
        return id == null || llave == null ? null : new Tableta(id, llave, p.getString("nombre", ""));
    }

    static void guardar(Context c, String id, String llave, String nombre) {
        Tableta antes = de(c);
        // Otra alta: lo pendiente de la anterior ya no se podría enviar
        if (antes != null && !antes.id.equals(id)) Almacen.de(c).vaciar();
        prefs(c).edit().putString("id", id).putString("llave", llave).putString("nombre", nombre).commit();
        Vigia.programar(c);
    }

    /** Deja de registrar y olvida todo: un administrador la quitó. */
    static void borrar(Context c) {
        prefs(c).edit().clear().commit();
        Almacen.de(c).vaciar();
        Vigia.cancelar(c);
        c.stopService(new Intent(c, RecorridoService.class));
    }

    /** Arranca el registro, si se puede desde donde se llama. */
    static boolean arrancar(Context c) {
        if (de(c) == null) return false;
        try {
            c.startForegroundService(new Intent(c, RecorridoService.class));
            return true;
        } catch (IllegalStateException | SecurityException e) {
            // Android 12+ no deja arrancarlo desde atrás en algunos casos
            return false;
        }
    }
}
