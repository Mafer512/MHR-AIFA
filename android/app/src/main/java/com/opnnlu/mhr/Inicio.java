package com.opnnlu.mhr;

import android.net.Uri;
import android.os.Bundle;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/**
 * Abre el sitio a pantalla completa. En una tableta dada de alta le dice a la
 * página cuál es, para que avise quién inició sesión en ella, y se asegura de que
 * el registro esté activo.
 */
public final class Inicio extends LauncherActivity {

    @Override
    protected void onCreate(Bundle guardado) {
        super.onCreate(guardado);
        if (Tableta.de(this) != null) {
            Vigia.programar(this);
            Tableta.arrancar(this);
        }
    }

    @Override
    protected Uri getLaunchingUrl() {
        Uri u = super.getLaunchingUrl();
        Tableta t = Tableta.de(this);
        return t == null ? u : u.buildUpon().appendQueryParameter("tableta", t.id).build();
    }
}
