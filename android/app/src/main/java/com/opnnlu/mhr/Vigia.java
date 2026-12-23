package com.opnnlu.mhr;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/**
 * Cada 15 minutos revisa que el registro siga activo y, si el sistema lo cerró,
 * lo vuelve a arrancar. Sobrevive a los reinicios.
 */
public final class Vigia extends JobService {
    private static final int ID = 2;
    /** La versión 1.0 usaba este número para otra tarea, que ya no existe. */
    private static final int ANTERIOR = 1;

    static void programar(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        js.cancel(ANTERIOR);
        if (js.getPendingJob(ID) != null) return;
        js.schedule(new JobInfo.Builder(ID, new ComponentName(c, Vigia.class))
                .setPeriodic(15 * 60_000)
                .setPersisted(true)
                .build());
    }

    static void cancelar(Context c) {
        c.getSystemService(JobScheduler.class).cancel(ID);
    }

    @Override
    public boolean onStartJob(JobParameters p) {
        if (Tableta.de(this) == null) cancelar(this);
        else if (!Tableta.arrancar(this)) RecorridoService.avisarDetenido(this);
        return false;
    }

    @Override
    public boolean onStopJob(JobParameters p) { return false; }
}
