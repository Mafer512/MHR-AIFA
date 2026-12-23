package com.opnnlu.mhr;

import android.content.Context;
import android.util.Log;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Manda a la base el estado de la tableta y lo que guardó. Repetir un envío no
 * duplica nada, así que sin señal simplemente se reintenta.
 */
final class Envio {
    enum Resultado { LISTO, SIN_ENVIAR, BAJA }

    private static final int LOTE = 500;

    private Envio() { }

    /** BAJA: un administrador quitó la tableta. */
    static synchronized Resultado enviar(Context contexto, Tableta tableta, String estado) {
        Almacen almacen = Almacen.de(contexto);
        try {
            // Al menos una vez, aunque no haya puntos: así se sabe que sigue encendida
            for (int vuelta = 0; vuelta < 20; vuelta++) {
                List<String> partes = new ArrayList<>();
                List<Runnable> alConfirmar = new ArrayList<>();
                int cupo = LOTE;
                for (Almacen.Recorrido r : almacen.todos()) {
                    if (cupo == 0) break;
                    Almacen.Lote lote = almacen.lote(r.id, cupo);
                    boolean cierra = r.fin > 0 && lote.completo;
                    if (lote.puntos.isEmpty() && !cierra) continue;
                    cupo -= lote.puntos.size();
                    partes.add("{\"id\":" + JSONObject.quote(r.id) + ",\"inicio\":" + r.inicio
                            + ",\"fin\":" + (cierra ? String.valueOf(r.fin) : "null")
                            + ",\"puntos\":[" + String.join(",", lote.puntos) + "]}");
                    alConfirmar.add(cierra ? () -> almacen.quitar(r.id) : () -> almacen.enviado(r.id, lote.hasta));
                }
                if (partes.isEmpty() && vuelta > 0) return Resultado.LISTO;

                String cuerpo = "{\"p_tableta\":" + JSONObject.quote(tableta.id) + ",\"p_llave\":" + JSONObject.quote(tableta.llave)
                        + ",\"p_estado\":" + estado + ",\"p_recorridos\":[" + String.join(",", partes) + "]}";
                Respuesta resp = pedir(cuerpo);
                Log.i("MHR", "Envío: " + partes.size() + " recorridos, " + (LOTE - cupo) + " puntos, respuesta " + resp.estado);
                if (resp.estado == 410) return Resultado.BAJA;
                if (resp.estado / 100 != 2) throw new IOException("HTTP " + resp.estado + " " + resp.texto);
                for (Runnable r : alConfirmar) r.run();
                if (partes.isEmpty()) return Resultado.LISTO;
            }
            return Resultado.LISTO;
        } catch (IOException e) {
            Log.w("MHR", "Se reintentará el envío: " + e);
            return Resultado.SIN_ENVIAR;
        }
    }

    private static final class Respuesta {
        int estado;
        String texto;
    }

    private static Respuesta pedir(String cuerpo) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(BuildConfig.BASE + "/rest/v1/rpc/mhr_tableta_enviar").openConnection();
        try {
            c.setConnectTimeout(10000);
            c.setReadTimeout(20000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("apikey", BuildConfig.CLAVE_PUBLICA);
            try (OutputStream o = c.getOutputStream()) {
                o.write(cuerpo.getBytes(StandardCharsets.UTF_8));
            }
            Respuesta r = new Respuesta();
            r.estado = c.getResponseCode();
            try (InputStream i = r.estado < 400 ? c.getInputStream() : c.getErrorStream()) {
                ByteArrayOutputStream b = new ByteArrayOutputStream();
                byte[] trozo = new byte[4096];
                for (int n; i != null && (n = i.read(trozo)) > 0; ) b.write(trozo, 0, n);
                r.texto = b.toString("UTF-8");
            }
            return r;
        } finally {
            c.disconnect();
        }
    }
}
