package com.juancardenas.pixelpomodoro;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Timer state and settings, in the preferences file that the page uses through
 * @capacitor/preferences, so both share one copy. Tasks and sessions are in PomodoroDb.
 */
final class TimerStore {
    private static final String FILE = "CapacitorStorage"; // the Preferences plugin's default group

    private final Context context;
    private final SharedPreferences prefs;

    TimerStore(Context context) {
        this.context = context;
        prefs = context.getSharedPreferences(FILE, Context.MODE_PRIVATE);
    }

    private JSONObject object(String key) {
        try {
            return new JSONObject(prefs.getString(key, "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    /** May be empty or partial: read with the DEFAULT_SETTINGS of src/local.ts as fallbacks. */
    JSONObject settings() {
        return object("settings");
    }

    /** Length of one focus session, for estimates: the selected preset's, or Focus's if that is a one-off. */
    double focusMinutes() {
        TimerState.Config c = config();
        return c.breaks ? c.workMinutes : settings().optDouble("workMinutes", 25);
    }

    TimerState.Config config() {
        JSONObject s = settings();
        TimerState.Config c = new TimerState.Config();
        c.workMinutes = s.optDouble("workMinutes", c.workMinutes);
        c.shortMinutes = s.optDouble("shortMinutes", c.shortMinutes);
        c.longMinutes = s.optDouble("longMinutes", c.longMinutes);
        c.longEvery = s.optInt("longEvery", c.longEvery);
        c.autoStartBreaks = s.optBoolean("autoStartBreaks", c.autoStartBreaks);
        c.autoStartWork = s.optBoolean("autoStartWork", c.autoStartWork);
        // Same as activePreset in src/presets.ts: Focus unless another existing preset is selected.
        JSONArray presets = s.optJSONArray("presets");
        String selected = s.optString("preset", "focus");
        for (int i = 0; presets != null && i < presets.length(); i++) {
            JSONObject p = presets.optJSONObject(i);
            if (p == null || !selected.equals(p.optString("id"))) continue;
            c.workMinutes = p.optDouble("minutes", c.workMinutes);
            c.presetName = p.optString("name", c.presetName);
            c.breaks = p.optBoolean("breaks", true);
            break;
        }
        return c;
    }

    /** The saved snapshot (see TimerSnapshot in src/timer.ts); empty before first use. */
    JSONObject timer() {
        return object("timer");
    }

    void saveTimer(JSONObject snapshot) {
        prefs.edit().putString("timer", snapshot.toString()).commit();
    }

    // --- version 1 session log, see PomodoroDb.importLegacy -----------------------

    JSONArray legacySessions() {
        try {
            return new JSONArray(prefs.getString("sessions", "[]"));
        } catch (JSONException e) {
            AppLog.error(context, "could not read the version 1 sessions", e);
            return new JSONArray();
        }
    }

    /** Set the old log aside, once its contents are in the database. */
    void retireLegacySessions() {
        String old = prefs.getString("sessions", null);
        if (old == null || prefs.contains("sessions_v1_backup")) return;
        prefs.edit().putString("sessions_v1_backup", old).remove("sessions").commit();
    }

    // --- restoring a backup -------------------------------------------------------

    /** Settings and timer exactly as stored, for undoing replace(). */
    String[] raw() {
        return new String[] {prefs.getString("settings", null), prefs.getString("timer", null)};
    }

    void restoreRaw(String[] raw) {
        prefs.edit().putString("settings", raw[0]).putString("timer", raw[1]).commit(); // null removes the key
    }

    /** New settings and an idle timer, whose old session and task may no longer exist. */
    void replace(JSONObject settings) throws JSONException {
        JSONObject timer = new JSONObject().put("rev", timer().optLong("rev", 0) + 1).put("taskId", JSONObject.NULL);
        boolean ok = prefs.edit().putString("settings", settings.toString()).putString("timer", timer.toString()).commit();
        if (!ok) throw new IllegalStateException("could not store the settings");
    }
}
