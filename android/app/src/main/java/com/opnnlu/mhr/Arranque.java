package com.opnnlu.mhr;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Al encender la tableta, o al actualizar la app, el registro sigue solo. */
public final class Arranque extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        String a = String.valueOf(i.getAction());
        if (!a.equals(Intent.ACTION_BOOT_COMPLETED) && !a.equals(Intent.ACTION_MY_PACKAGE_REPLACED)
                && !a.equals("android.intent.action.QUICKBOOT_POWERON")) return;
        if (Tableta.de(c) == null) return;
        Vigia.programar(c);
        if (!Tableta.arrancar(c)) RecorridoService.avisarDetenido(c);
    }
}
