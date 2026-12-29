package com.juancardenas.pixelpomodoro;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Timer state, settings and session log in the preferences file that src/local.ts uses
 * through @capacitor/preferences, so the web page and the widget share one copy.
 */
final class TimerStore {
    private static final String FILE = "CapacitorStorage"; // the Preferences plugin's default group

    private final SharedPreferences prefs;

    TimerStore(Context context) {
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

    // --- session log, same records as LocalBackend in src/local.ts ---------------

    private JSONArray sessions() {
        try {
            return new JSONArray(prefs.getString("sessions", "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    long startSession(String task, String phase, long now) throws JSONException {
        JSONArray all = sessions();
        long id = 1;
        for (int i = 0; i < all.length(); i++) id = Math.max(id, all.getJSONObject(i).getLong("id") + 1);
        all.put(new JSONObject()
            .put("id", id)
            .put("task", task.isEmpty() ? JSONObject.NULL : task)
            .put("phase", phase)
            .put("startedAt", now / 1000.0)
            .put("endedAt", JSONObject.NULL)
            .put("seconds", 0)
            .put("completed", false));
        prefs.edit().putString("sessions", all.toString()).commit();
        return id;
    }

    void endSession(long id, long elapsedMs, boolean completed, long endedAt) throws JSONException {
        JSONArray all = sessions();
        for (int i = 0; i < all.length(); i++) {
            JSONObject s = all.getJSONObject(i);
            if (s.getLong("id") != id) continue;
            s.put("endedAt", endedAt / 1000.0).put("seconds", Math.round(elapsedMs / 1000.0)).put("completed", completed);
            prefs.edit().putString("sessions", all.toString()).commit();
            return;
        }
    }
}
