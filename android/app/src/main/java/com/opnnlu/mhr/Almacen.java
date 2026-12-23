package com.opnnlu.mhr;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import java.util.ArrayList;
import java.util.List;

/** Recorridos y puntos que faltan por enviar. Lo enviado se borra de la tableta. */
final class Almacen extends SQLiteOpenHelper {

    static final class Recorrido {
        String id;
        long inicio, fin, ultimo;   // ms; fin y ultimo en 0 si aún no hay
        double metros;
    }

    static final class Lote {
        final List<String> puntos = new ArrayList<>();
        long hasta;
        boolean completo;           // no quedan más puntos después de éstos
    }

    private static Almacen unico;

    static synchronized Almacen de(Context c) {
        if (unico == null) unico = new Almacen(c.getApplicationContext());
        return unico;
    }

    private Almacen(Context c) { super(c, "recorridos.db", null, 2); }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("create table recorridos (id text primary key, inicio integer not null, "
                + "fin integer not null default 0, ultimo integer not null default 0, metros real not null default 0)");
        db.execSQL("create table puntos (n integer primary key autoincrement, recorrido text not null, "
                + "t integer not null, dato text not null)");
        db.execSQL("create index puntos_recorrido on puntos (recorrido, n)");
    }

    /** La versión 1 era la del recorrido que iniciaba el oficial: ya no se usa. */
    @Override
    public void onUpgrade(SQLiteDatabase db, int de, int a) {
        db.execSQL("drop table if exists puntos");
        db.execSQL("drop table if exists recorridos");
        onCreate(db);
    }

    synchronized void abrir(String id, long inicio) {
        ContentValues v = new ContentValues();
        v.put("id", id);
        v.put("inicio", inicio);
        getWritableDatabase().insertWithOnConflict("recorridos", null, v, SQLiteDatabase.CONFLICT_IGNORE);
    }

    Recorrido activo() {
        List<Recorrido> r = leer("fin = 0");
        return r.isEmpty() ? null : r.get(r.size() - 1);
    }

    List<Recorrido> todos() { return leer("1 = 1"); }

    private List<Recorrido> leer(String donde) {
        List<Recorrido> lista = new ArrayList<>();
        try (Cursor c = getReadableDatabase().rawQuery(
                "select id, inicio, fin, ultimo, metros from recorridos where " + donde + " order by inicio", null)) {
            while (c.moveToNext()) {
                Recorrido r = new Recorrido();
                r.id = c.getString(0);
                r.inicio = c.getLong(1);
                r.fin = c.getLong(2);
                r.ultimo = c.getLong(3);
                r.metros = c.getDouble(4);
                lista.add(r);
            }
        }
        return lista;
    }

    synchronized void agregar(String id, String punto, long t, double metros) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            db.execSQL("insert into puntos (recorrido, t, dato) values (?, ?, ?)", new Object[]{id, t, punto});
            db.execSQL("update recorridos set ultimo = ?, metros = ? where id = ?", new Object[]{t, metros, id});
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    /**
     * Termina el recorrido. Lo registrado después del fin (ya detenida) sobra; la
     * base también lo quita si ya se había enviado. Sin puntos no hay qué conservar.
     */
    synchronized void cerrar(Recorrido r, long fin) {
        // Lo guardado manda: la copia en memoria puede ser de antes del primer punto
        boolean conPuntos;
        try (Cursor c = getReadableDatabase().rawQuery("select ultimo from recorridos where id = ?", new String[]{r.id})) {
            conPuntos = c.moveToFirst() && c.getLong(0) > 0;
        }
        if (!conPuntos) {
            quitar(r.id);
            return;
        }
        fin = Math.max(fin, r.inicio);
        getWritableDatabase().execSQL("delete from puntos where recorrido = ? and t > ?", new Object[]{r.id, fin});
        getWritableDatabase().execSQL("update recorridos set fin = ? where id = ?", new Object[]{fin, r.id});
    }

    synchronized void quitar(String id) {
        getWritableDatabase().execSQL("delete from puntos where recorrido = ?", new Object[]{id});
        getWritableDatabase().execSQL("delete from recorridos where id = ?", new Object[]{id});
    }

    synchronized void vaciar() {
        getWritableDatabase().execSQL("delete from puntos");
        getWritableDatabase().execSQL("delete from recorridos");
    }

    Lote lote(String id, int cuantos) {
        Lote l = new Lote();
        try (Cursor c = getReadableDatabase().rawQuery(
                "select n, dato from puntos where recorrido = ? order by n limit " + (cuantos + 1), new String[]{id})) {
            l.completo = c.getCount() <= cuantos;
            while (l.puntos.size() < cuantos && c.moveToNext()) {
                l.hasta = c.getLong(0);
                l.puntos.add(c.getString(1));
            }
        }
        return l;
    }

    synchronized void enviado(String id, long hasta) {
        getWritableDatabase().execSQL("delete from puntos where recorrido = ? and n <= ?", new Object[]{id, hasta});
    }

    boolean hayPendientes() {
        try (Cursor c = getReadableDatabase().rawQuery(
                "select exists (select 1 from puntos) or exists (select 1 from recorridos where fin > 0)", null)) {
            return c.moveToFirst() && c.getInt(0) == 1;
        }
    }
}
