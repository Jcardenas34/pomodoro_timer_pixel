package com.juancardenas.pixelpomodoro;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Tasks and work sessions, in the shape of src/core/types.ts. The page, the widget and the
 * capture dialog all use this one database. Settings and the timer stay in TimerStore.
 *
 * Invalid input throws IllegalArgumentException or JSONException and changes nothing.
 */
final class PomodoroDb extends SQLiteOpenHelper {
    static final String NAME = "pomodoro.db";
    static final int BACKUP_VERSION = 1;
    private static final String TASKS =
        "SELECT t.*, COALESCE((SELECT SUM(s.seconds) FROM sessions s WHERE s.task_id = t.id"
        + " AND s.ended_at IS NOT NULL), 0) AS spent FROM tasks t";

    private static PomodoroDb instance;

    private final TimerStore store;

    private PomodoroDb(Context context) {
        super(context, NAME, null, 1);
        store = new TimerStore(context);
    }

    static synchronized PomodoroDb get(Context context) {
        if (instance == null) {
            PomodoroDb db = new PomodoroDb(context.getApplicationContext());
            db.getWritableDatabase(); // runs onCreate in a transaction the first time
            db.store.retireLegacySessions(); // only after that has committed
            instance = db;
        }
        return instance;
    }

    /** Tests: forget the open database, as a restart would. */
    static synchronized void closeForTest() {
        if (instance != null) instance.close();
        instance = null;
    }

    @Override
    public void onConfigure(SQLiteDatabase db) {
        db.setForeignKeyConstraintsEnabled(true);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        // AUTOINCREMENT: an id is never reused, so a stale reference can't point to a newer row.
        db.execSQL("CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, project TEXT,"
            + " priority INTEGER NOT NULL DEFAULT 0, due TEXT, estimate INTEGER, created_at REAL NOT NULL,"
            + " done_at REAL, snoozed_until REAL)");
        db.execSQL("CREATE TABLE sessions (id INTEGER PRIMARY KEY AUTOINCREMENT,"
            + " task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL, started_at REAL NOT NULL, ended_at REAL,"
            + " seconds REAL NOT NULL DEFAULT 0, completed INTEGER NOT NULL DEFAULT 0)");
        db.execSQL("CREATE INDEX sessions_task ON sessions(task_id)");
        db.execSQL("CREATE INDEX sessions_start ON sessions(started_at)");
        importLegacy(db);
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int from, int to) {}

    // --- moving from version 1 ----------------------------------------------------

    /**
     * Version 1 kept sessions as JSON, each with its task as text. Every distinct text becomes one
     * task, already done so that old labels don't show up as suggestions. The timer's own task and
     * running session carry on.
     */
    private void importLegacy(SQLiteDatabase db) {
        JSONObject timer = store.timer();
        long running = timer.isNull("sessionId") ? -1 : timer.optLong("sessionId", -1);
        String current = timer.optString("task", "").trim();
        JSONArray old = store.legacySessions();

        Map<String, double[]> spans = new HashMap<>(); // name -> {first start, last end}
        List<String> names = new ArrayList<>();
        List<JSONObject> keep = new ArrayList<>();
        Set<Long> ids = new HashSet<>();
        for (int i = 0; i < old.length(); i++) {
            JSONObject s = old.optJSONObject(i);
            if (s == null || !"work".equals(s.optString("phase", "work"))) continue;
            long id = s.optLong("id", -1);
            double start = s.optDouble("startedAt", Double.NaN);
            if (id <= 0 || Double.isNaN(start) || (s.isNull("endedAt") && id != running) || !ids.add(id)) continue;
            keep.add(s);
            String name = legacyTask(s);
            if (name.isEmpty()) continue;
            double end = s.optDouble("endedAt", start);
            double[] span = spans.get(name);
            if (span == null) {
                spans.put(name, new double[] {start, end});
                names.add(name);
            } else {
                span[0] = Math.min(span[0], start);
                span[1] = Math.max(span[1], end);
            }
        }
        if (!current.isEmpty() && !spans.containsKey(current)) {
            double now = Clock.now() / 1000.0;
            spans.put(current, new double[] {now, now});
            names.add(current);
        }

        Map<String, Long> taskIds = new HashMap<>();
        for (String name : names) {
            double[] span = spans.get(name);
            ContentValues v = new ContentValues();
            v.put("name", name);
            v.put("created_at", span[0]);
            if (!name.equals(current)) v.put("done_at", span[1]);
            taskIds.put(name, db.insertOrThrow("tasks", null, v));
        }
        for (JSONObject s : keep) {
            ContentValues v = new ContentValues();
            v.put("id", s.optLong("id"));
            v.put("task_id", taskIds.get(legacyTask(s)));
            v.put("started_at", s.optDouble("startedAt"));
            if (!s.isNull("endedAt")) v.put("ended_at", s.optDouble("endedAt"));
            v.put("seconds", (double) Math.round(Math.max(0, s.optDouble("seconds", 0))));
            v.put("completed", s.optBoolean("completed") ? 1 : 0);
            db.insertOrThrow("sessions", null, v);
        }
    }

    private static String legacyTask(JSONObject s) {
        return s.isNull("task") ? "" : s.optString("task").trim();
    }

    // --- tasks --------------------------------------------------------------------

    JSONArray listTasks() throws JSONException {
        JSONArray out = new JSONArray();
        try (Cursor c = getReadableDatabase().rawQuery(TASKS + " ORDER BY t.id", null)) {
            while (c.moveToNext()) out.put(task(c).put("spentSeconds", c.getDouble(c.getColumnIndexOrThrow("spent"))));
        }
        return out;
    }

    JSONObject getTask(long id) throws JSONException {
        try (Cursor c = getReadableDatabase().rawQuery(TASKS + " WHERE t.id = ?", new String[] {String.valueOf(id)})) {
            if (!c.moveToFirst()) return null;
            return task(c).put("spentSeconds", c.getDouble(c.getColumnIndexOrThrow("spent")));
        }
    }

    /** Tasks that aren't done, for Suggest. */
    List<Suggest.Task> openTasks() {
        List<Suggest.Task> out = new ArrayList<>();
        try (Cursor c = getReadableDatabase().rawQuery(TASKS + " WHERE t.done_at IS NULL", null)) {
            while (c.moveToNext()) {
                Suggest.Task t = new Suggest.Task();
                t.id = c.getLong(c.getColumnIndexOrThrow("id"));
                t.name = c.getString(c.getColumnIndexOrThrow("name"));
                t.priority = c.getInt(c.getColumnIndexOrThrow("priority"));
                t.due = c.getString(c.getColumnIndexOrThrow("due"));
                int estimate = c.getColumnIndexOrThrow("estimate"), snoozed = c.getColumnIndexOrThrow("snoozed_until");
                t.estimate = c.isNull(estimate) ? null : (Integer) c.getInt(estimate);
                t.createdAt = c.getDouble(c.getColumnIndexOrThrow("created_at"));
                t.snoozedUntil = c.isNull(snoozed) ? null : (Double) c.getDouble(snoozed);
                t.spentSeconds = c.getDouble(c.getColumnIndexOrThrow("spent"));
                out.add(t);
            }
        }
        return out;
    }

    /** The unfinished task with this name, or null. Newest first, if there are several. */
    Long openTaskNamed(String name) {
        try (Cursor c = getReadableDatabase().rawQuery(
            "SELECT id FROM tasks WHERE name = ? AND done_at IS NULL ORDER BY id DESC", new String[] {name.trim()})) {
            return c.moveToFirst() ? (Long) c.getLong(0) : null;
        }
    }

    /** TaskInput: absent fields keep their value, null clears them. */
    JSONObject saveTask(JSONObject in) throws JSONException {
        ContentValues v = new ContentValues();
        boolean create = in.isNull("id");
        if (in.has("name") || create) v.put("name", name(in));
        putTaskFields(in, v);
        SQLiteDatabase db = getWritableDatabase();
        long id;
        if (create) {
            v.put("created_at", Clock.now() / 1000.0);
            id = db.insertOrThrow("tasks", null, v);
        } else {
            id = in.getLong("id");
            if (getTask(id) == null) throw new IllegalArgumentException("no such task");
            if (v.size() > 0) db.update("tasks", v, "id = ?", new String[] {String.valueOf(id)});
        }
        return getTask(id);
    }

    void deleteTask(long id) {
        getWritableDatabase().delete("tasks", "id = ?", new String[] {String.valueOf(id)});
    }

    private static String name(JSONObject in) {
        Object name = in.opt("name");
        if (!(name instanceof String) || ((String) name).trim().isEmpty()) {
            throw new IllegalArgumentException("a task needs a name");
        }
        return ((String) name).trim();
    }

    /** Checks and copies every optional field that is present. */
    private static void putTaskFields(JSONObject in, ContentValues v) throws JSONException {
        if (in.has("project")) {
            String project = in.isNull("project") ? "" : in.getString("project").trim();
            v.put("project", project.isEmpty() ? null : project);
        }
        if (in.has("priority")) {
            double p = number(in, "priority");
            if (p != -1 && p != 0 && p != 1) throw new IllegalArgumentException("bad priority");
            v.put("priority", (int) p);
        }
        if (in.has("due")) {
            String due = in.isNull("due") ? null : in.getString("due");
            if (due != null && !Days.isDay(due)) throw new IllegalArgumentException("bad due date");
            v.put("due", due);
        }
        if (in.has("estimate")) {
            Double e = in.isNull("estimate") ? null : (Double) number(in, "estimate");
            if (e != null && (e < 1 || e > Integer.MAX_VALUE || e != Math.rint(e))) throw new IllegalArgumentException("bad estimate");
            v.put("estimate", e == null ? null : (Integer) e.intValue());
        }
        if (in.has("doneAt")) v.put("done_at", in.isNull("doneAt") ? null : (Double) time(in, "doneAt"));
        if (in.has("snoozedUntil")) {
            v.put("snoozed_until", in.isNull("snoozedUntil") ? null : (Double) time(in, "snoozedUntil"));
        }
    }

    private static double number(JSONObject in, String key) throws JSONException {
        Object n = in.get(key);
        if (!(n instanceof Number) || Double.isNaN(((Number) n).doubleValue()) || Double.isInfinite(((Number) n).doubleValue())) {
            throw new IllegalArgumentException(key + " must be a number");
        }
        return ((Number) n).doubleValue();
    }

    /** Epoch seconds. */
    private static double time(JSONObject in, String key) throws JSONException {
        double t = number(in, key);
        if (t < 0) throw new IllegalArgumentException(key + " must not be negative");
        return t;
    }

    private static double wholeSeconds(JSONObject in) throws JSONException {
        double s = time(in, "seconds");
        if (s != Math.rint(s)) throw new IllegalArgumentException("seconds must be a whole number");
        return s;
    }

    private static Object orNull(Cursor c, String column) {
        int i = c.getColumnIndexOrThrow(column);
        switch (c.getType(i)) {
            case Cursor.FIELD_TYPE_NULL:
                return JSONObject.NULL;
            case Cursor.FIELD_TYPE_INTEGER:
                return c.getLong(i);
            case Cursor.FIELD_TYPE_FLOAT:
                return c.getDouble(i);
            default:
                return c.getString(i);
        }
    }

    /** Without spentSeconds, as in a backup. */
    private static JSONObject task(Cursor c) throws JSONException {
        return new JSONObject()
            .put("id", orNull(c, "id"))
            .put("name", orNull(c, "name"))
            .put("project", orNull(c, "project"))
            .put("priority", orNull(c, "priority"))
            .put("due", orNull(c, "due"))
            .put("estimate", orNull(c, "estimate"))
            .put("createdAt", orNull(c, "created_at"))
            .put("doneAt", orNull(c, "done_at"))
            .put("snoozedUntil", orNull(c, "snoozed_until"));
    }

    // --- sessions -----------------------------------------------------------------

    long startSession(Long taskId, long nowMs) {
        ContentValues v = new ContentValues();
        v.put("task_id", taskId);
        v.put("started_at", nowMs / 1000.0);
        return getWritableDatabase().insertOrThrow("sessions", null, v);
    }

    void endSession(long id, double seconds, boolean completed, long endedAtMs) {
        ContentValues v = new ContentValues();
        v.put("ended_at", endedAtMs / 1000.0);
        v.put("seconds", (double) Math.round(Math.max(0, seconds)));
        v.put("completed", completed ? 1 : 0);
        getWritableDatabase().update("sessions", v, "id = ?", new String[] {String.valueOf(id)});
    }

    /** Finished sessions that started in [since, until), oldest first. */
    JSONArray listSessions(double since, double until) throws JSONException {
        // CAST because rawQuery binds text, and text sorts after every number.
        return sessions("ended_at IS NOT NULL AND started_at >= CAST(? AS REAL) AND started_at < CAST(? AS REAL)",
            String.valueOf(since), String.valueOf(until));
    }

    private JSONArray sessions(String where, String... args) throws JSONException {
        JSONArray out = new JSONArray();
        try (Cursor c = getReadableDatabase().rawQuery(
            "SELECT * FROM sessions WHERE " + where + " ORDER BY started_at, id", args)) {
            while (c.moveToNext()) {
                out.put(new JSONObject()
                    .put("id", orNull(c, "id"))
                    .put("taskId", orNull(c, "task_id"))
                    .put("startedAt", orNull(c, "started_at"))
                    .put("endedAt", orNull(c, "ended_at"))
                    .put("seconds", orNull(c, "seconds"))
                    .put("completed", c.getInt(c.getColumnIndexOrThrow("completed")) != 0));
            }
        }
        return out;
    }

    /**
     * SessionInput: add a session that wasn't timed, or correct a finished one. One that is still
     * running can only move to another task: its times are the timer's, which endSession will set.
     */
    JSONObject saveSession(JSONObject in) throws JSONException {
        double start = time(in, "startedAt"), seconds = Math.rint(time(in, "seconds"));
        Long taskId = in.isNull("taskId") ? null : (Long) in.getLong("taskId");
        if (taskId != null && getTask(taskId) == null) throw new IllegalArgumentException("no such task");
        ContentValues v = new ContentValues();
        v.put("task_id", taskId);
        v.put("started_at", start);
        v.put("ended_at", start + seconds);
        v.put("seconds", seconds);
        v.put("completed", in.getBoolean("completed") ? 1 : 0);
        SQLiteDatabase db = getWritableDatabase();
        long id;
        if (in.isNull("id")) {
            id = db.insertOrThrow("sessions", null, v);
        } else {
            id = in.getLong("id");
            String[] key = {String.valueOf(id)};
            if (db.update("sessions", v, "id = ? AND ended_at IS NOT NULL", key) == 0) {
                ContentValues task = new ContentValues();
                task.put("task_id", taskId);
                if (db.update("sessions", task, "id = ?", key) == 0) throw new IllegalArgumentException("no such session");
            }
        }
        return sessions("id = CAST(? AS INTEGER)", String.valueOf(id)).getJSONObject(0);
    }

    void deleteSession(long id) {
        getWritableDatabase().delete("sessions", "id = ?", new String[] {String.valueOf(id)});
    }

    // --- backup -------------------------------------------------------------------

    /** A session still running is left out: it means nothing without the timer. */
    JSONObject exportBackup() throws JSONException {
        JSONArray tasks = listTasks();
        for (int i = 0; i < tasks.length(); i++) tasks.getJSONObject(i).remove("spentSeconds");
        return new JSONObject()
            .put("app", "pixel-pomodoro")
            .put("version", BACKUP_VERSION)
            .put("exportedAt", Clock.now() / 1000.0)
            .put("settings", store.settings())
            .put("tasks", tasks)
            .put("sessions", sessions("ended_at IS NOT NULL"));
    }

    /** Same checks as src/core/backup.ts. Replaces everything and idles the timer, or throws and changes nothing. Use TimerController.importBackup. */
    void importBackup(JSONObject b) throws JSONException {
        if (!"pixel-pomodoro".equals(b.optString("app"))) {
            throw new IllegalArgumentException("not a Pixel Pomodoro backup");
        }
        double version = number(b, "version");
        if (version > BACKUP_VERSION) throw new IllegalArgumentException("this backup is from a newer version of the app");
        if (version != BACKUP_VERSION) throw new IllegalArgumentException("unknown backup version");
        time(b, "exportedAt");
        JSONObject settings = b.getJSONObject("settings");
        List<ContentValues> tasks = new ArrayList<>(), sessions = new ArrayList<>();
        Set<Long> taskIds = new HashSet<>(), sessionIds = new HashSet<>();

        JSONArray in = b.getJSONArray("tasks");
        for (int i = 0; i < in.length(); i++) {
            JSONObject t = in.getJSONObject(i);
            ContentValues v = new ContentValues();
            v.put("id", newId(t, taskIds));
            v.put("name", name(t));
            v.put("created_at", time(t, "createdAt"));
            for (String key : new String[] {"project", "priority", "due", "estimate", "doneAt", "snoozedUntil"}) {
                if (!t.has(key)) throw new IllegalArgumentException("a task has no " + key);
            }
            putTaskFields(t, v);
            tasks.add(v);
        }
        in = b.getJSONArray("sessions");
        for (int i = 0; i < in.length(); i++) {
            JSONObject s = in.getJSONObject(i);
            ContentValues v = new ContentValues();
            v.put("id", newId(s, sessionIds));
            Long taskId = s.isNull("taskId") ? null : (Long) (long) number(s, "taskId");
            if (taskId != null && !taskIds.contains(taskId)) {
                throw new IllegalArgumentException("a session refers to a missing task");
            }
            v.put("task_id", taskId);
            v.put("started_at", time(s, "startedAt"));
            v.put("seconds", wholeSeconds(s));
            v.put("completed", s.getBoolean("completed") ? 1 : 0);
            if (s.isNull("endedAt")) continue; // was running at the time
            v.put("ended_at", time(s, "endedAt"));
            sessions.add(v);
        }

        String[] previous = store.raw();
        SQLiteDatabase db = getWritableDatabase();
        boolean ok = false;
        db.beginTransaction();
        try {
            db.delete("sessions", null, null);
            db.delete("tasks", null, null);
            for (ContentValues v : tasks) db.insertOrThrow("tasks", null, v);
            for (ContentValues v : sessions) db.insertOrThrow("sessions", null, v);
            store.replace(settings);
            db.setTransactionSuccessful();
            db.endTransaction();
            ok = true;
        } finally {
            if (!ok) {
                if (db.inTransaction()) db.endTransaction();
                store.restoreRaw(previous);
            }
        }
    }

    private static long newId(JSONObject row, Set<Long> seen) throws JSONException {
        double id = number(row, "id");
        if (id < 1 || id != Math.rint(id) || !seen.add((long) id)) throw new IllegalArgumentException("bad or repeated id");
        return (long) id;
    }
}
