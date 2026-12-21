package com.opnnlu.mhr;

import android.content.Context;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;

/** Manda a la base lo guardado en el teléfono. Repetir un envío no duplica nada. */
final class Envio {
    enum Resultado { LISTO, SIN_ENVIAR, SIN_REGISTRAR, TERMINADO_FUERA }

    private static final int LOTE = 500;
    private static final long CADUCA_MS = 30L * 24 * 3600 * 1000;   // la base ya no lo acepta

    private Envio() { }

    /** TERMINADO_FUERA: el recorrido en curso se finalizó desde otro lado. */
    static synchronized Resultado enviar(Context contexto) {
        Almacen almacen = Almacen.de(contexto);
        Resultado total = Resultado.LISTO;
        for (Almacen.Recorrido r : almacen.todos()) {
            try {
                Resultado uno = enviar(almacen, r);
                if (uno != Resultado.LISTO) total = uno;
            } catch (IOException | JSONException e) {
                Log.w("MHR", "Se reintentará el envío: " + e);
                return Resultado.SIN_ENVIAR;
            }
        }
        return total;
    }

    private static Resultado enviar(Almacen almacen, Almacen.Recorrido r) throws IOException, JSONException {
        boolean fuera = false;
        while (true) {
            Almacen.Lote lote = almacen.lote(r.id, LOTE);
            boolean cierra = r.fin > 0 && lote.completo;
            if (lote.puntos.isEmpty() && !cierra) return fuera ? Resultado.TERMINADO_FUERA : Resultado.LISTO;

            String cuerpo = "{\"p_id\":" + JSONObject.quote(r.id) + ",\"p_llave\":" + JSONObject.quote(r.llave)
                    + ",\"p_puntos\":[" + String.join(",", lote.puntos) + "]"
                    + ",\"p_fin\":" + (cierra ? "\"" + Instant.ofEpochMilli(r.fin) + "\"" : "null") + "}";
            Respuesta resp = pedir(cuerpo);
            if (resp.estado / 100 != 2) {
                String codigo = resp.texto.startsWith("{") ? new JSONObject(resp.texto).optString("code") : "";
                if (System.currentTimeMillis() - r.inicio > CADUCA_MS || (codigo.equals("22023") && r.fin > 0)) {
                    almacen.quitar(r.id);
                    return Resultado.LISTO;
                }
                // La página aún no registra la llave: se inició sin internet
                if (codigo.equals("PT404")) return Resultado.SIN_REGISTRAR;
                throw new IOException("HTTP " + resp.estado + " " + codigo);
            }
            fuera |= r.fin == 0 && resp.texto.trim().equals("true");
            almacen.enviado(r.id, lote.hasta);
            if (cierra) {
                almacen.quitar(r.id);
                return Resultado.LISTO;
            }
        }
    }

    private static final class Respuesta {
        int estado;
        String texto;
    }

    private static Respuesta pedir(String cuerpo) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(BuildConfig.BASE + "/rest/v1/rpc/mhr_recorrido_nativo").openConnection();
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
