package com.opnnlu.mhr;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/** Envía lo que quedó en el teléfono al terminar sin señal, en cuanto haya internet. */
public final class EnvioPendiente extends JobService {
    private static final int ID = 1;

    static void programar(Context c) {
        c.getSystemService(JobScheduler.class).schedule(
                new JobInfo.Builder(ID, new ComponentName(c, EnvioPendiente.class))
                        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                        .setBackoffCriteria(60000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                        .setPersisted(true)
                        .build());
    }

    @Override
    public boolean onStartJob(JobParameters p) {
        new Thread(() -> {
            Envio.enviar(this);
            jobFinished(p, Almacen.de(this).hayPendientes());
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters p) { return true; }
}
