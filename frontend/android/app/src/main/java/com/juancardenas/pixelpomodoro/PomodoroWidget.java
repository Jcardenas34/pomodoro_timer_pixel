package com.juancardenas.pixelpomodoro;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Rect;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** Home screen widget: the chosen scene and sprite, the countdown or next task, Start/Pause, Skip and add a task. */
public class PomodoroWidget extends AppWidgetProvider {
    private static final int SCENE_W = 320, SCENE_H = 180, SCALE = 3;
    /** Height in dp that widget_pomodoro.xml needs; anything shorter gets the one-row layout. */
    private static final int FULL_HEIGHT = 104;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        draw(context, manager, ids);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        draw(context, manager, new int[] {id});
    }

    static void update(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null) return; // device without widget support
        draw(context, manager, manager.getAppWidgetIds(new ComponentName(context, PomodoroWidget.class)));
    }

    private static void draw(Context context, AppWidgetManager manager, int[] ids) {
        if (ids.length == 0) return;
        try {
            JSONObject timer = TimerController.peek(context);
            Bitmap[] art = loadArt(context);
            for (int id : ids) manager.updateAppWidget(id, views(context, timer, art, manager.getAppWidgetOptions(id)));
        } catch (JSONException e) {
            AppLog.error(context, "could not draw the widget", e);
        }
    }

    private static RemoteViews views(Context context, JSONObject timer, Bitmap[] art, Bundle options) throws JSONException {
        int height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0); // 0 if unknown
        boolean compact = height > 0 && height < FULL_HEIGHT;
        RemoteViews v = new RemoteViews(context.getPackageName(),
            compact ? R.layout.widget_pomodoro_compact : R.layout.widget_pomodoro);
        boolean running = TimerState.RUNNING.equals(timer.getString("status"));
        long remaining = timer.getLong("remainingMs");

        // The countdown ticks by itself while running. Stopped times are plain text, because a
        // stopped Chronometer shows the wrong time when the launcher rebuilds the widget.
        v.setViewVisibility(R.id.widget_countdown, running ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.widget_time, running ? View.GONE : View.VISIBLE);
        if (running) {
            // Chronometer rounds down; the flip clock rounds up.
            v.setChronometerCountDown(R.id.widget_countdown, true);
            v.setChronometer(R.id.widget_countdown, SystemClock.elapsedRealtime() + remaining + 999, null, true);
        } else {
            v.setChronometer(R.id.widget_countdown, SystemClock.elapsedRealtime(), null, false);
            long s = (remaining + 999) / 1000;
            v.setTextViewText(R.id.widget_time, s >= 3600
                ? String.format(Locale.US, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60)
                : String.format(Locale.US, "%02d:%02d", s / 60, s % 60));
        }
        String offer = timer.optString("suggestedName", "");
        v.setTextViewText(R.id.widget_label, !offer.isEmpty() ? (compact ? offer : "NEXT: " + offer)
            : compact ? phaseName(context, timer) : label(context, timer));
        v.setTextViewText(R.id.widget_toggle, context.getString(running ? R.string.widget_pause : R.string.widget_start));

        Bitmap scene = compose(art, options);
        if (scene != null) v.setImageViewBitmap(R.id.widget_scene, scene);

        v.setOnClickPendingIntent(android.R.id.background, TimerController.openApp(context));
        v.setOnClickPendingIntent(R.id.widget_toggle, button(context, TimerReceiver.TOGGLE, timer.optLong("suggestedId", -1)));
        v.setOnClickPendingIntent(R.id.widget_skip, button(context, TimerReceiver.SKIP, -1));
        v.setOnClickPendingIntent(R.id.widget_add, CaptureActivity.open(context));
        return v;
    }

    private static PendingIntent button(Context context, String action, long taskId) {
        return PendingIntent.getBroadcast(context, 0, new Intent(context, TimerReceiver.class).setAction(action).putExtra("taskId", taskId),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static String phaseName(Context context, JSONObject timer) throws JSONException {
        String phase = timer.getString("phase");
        if (TimerState.WORK.equals(phase)) return new TimerStore(context).config().presetName.toUpperCase(Locale.ROOT);
        return TimerState.SHORT.equals(phase) ? "SHORT BREAK" : "LONG BREAK";
    }

    /** Same wording as renderLabel in main.ts. */
    private static String label(Context context, JSONObject timer) throws JSONException {
        String status = timer.getString("status"), task = timer.getString("task");
        String text = phaseName(context, timer);
        if (TimerState.PAUSED.equals(status)) text += " · PAUSED";
        if (TimerState.IDLE.equals(status)) text += " · READY";
        return task.isEmpty() ? text : text + " — " + task;
    }

    // --- art: the PNGs bundled for the web page (public/demo) --------------------

    /** {background, sprite standing and facing the viewer}; either may be null. */
    private static Bitmap[] loadArt(Context context) {
        Bitmap[] art = new Bitmap[2];
        JSONObject settings = new TimerStore(context).settings();
        String background = settings.optString("background", "builtin:fuji");
        String sprite = settings.optString("sprite", "builtin:juan-sidepart");
        boolean mustache = settings.optBoolean("mustache", true);
        try {
            JSONArray assets = new JSONArray(new String(read(context, "public/demo/manifest.json"), StandardCharsets.UTF_8));
            JSONObject bg = null, person = null, shaven = null;
            for (int i = 0; i < assets.length(); i++) {
                JSONObject a = assets.getJSONObject(i);
                String id = a.getString("id");
                if (id.equals(background)) bg = a;
                if (id.equals(sprite)) person = a;
                if (sprite.equals(a.getJSONObject("meta").optString("base"))) shaven = a;
            }
            if (!mustache && shaven != null) person = shaven;
            if (bg != null) art[0] = image(context, bg);
            if (person != null) {
                JSONObject meta = person.getJSONObject("meta");
                int w = meta.getInt("frameWidth"), h = meta.getInt("frameHeight");
                art[1] = Bitmap.createBitmap(image(context, person), meta.getJSONObject("idle").getInt("down") * w, 0, w, h);
            }
        } catch (IOException | JSONException | RuntimeException e) {
            AppLog.error(context, "widget art unavailable", e); // the widget still works on its plain background
        }
        return art;
    }

    private static Bitmap image(Context context, JSONObject asset) throws IOException, JSONException {
        byte[] png = read(context, "public/" + asset.getString("src"));
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inScaled = false;
        Bitmap b = BitmapFactory.decodeByteArray(png, 0, png.length, o);
        if (b == null) throw new IOException("not an image: " + asset.getString("src"));
        return b;
    }

    private static byte[] read(Context context, String path) throws IOException {
        try (InputStream in = context.getAssets().open(path)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return out.toByteArray();
        }
    }

    /**
     * The scene cropped to the widget's shape, keeping the ground at the bottom like the app
     * does, and enlarged by a whole number without smoothing so the pixels stay crisp.
     */
    private static Bitmap compose(Bitmap[] art, Bundle options) {
        if (art[0] == null) return null;
        // Portrait size of the widget, in dp (0 when the launcher doesn't say).
        int w = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        int h = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        double aspect = w > 0 && h > 0 ? (double) w / h : 2;
        int cw = SCENE_W, ch = (int) Math.round(SCENE_W / aspect);
        if (ch > SCENE_H) {
            ch = SCENE_H;
            cw = Math.max(1, (int) Math.round(SCENE_H * aspect));
        }
        ch = Math.max(1, ch);
        int left = (SCENE_W - cw) / 2, top = SCENE_H - ch;

        Bitmap out = Bitmap.createBitmap(cw * SCALE, ch * SCALE, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        canvas.drawBitmap(art[0], new Rect(left, top, left + cw, top + ch), new Rect(0, 0, cw * SCALE, ch * SCALE), null);
        if (art[1] != null) {
            // Standing on the path at the left, clear of the clock and buttons.
            int sw = art[1].getWidth(), sh = art[1].getHeight();
            int x = Math.round(cw * 0.1f) - sw / 2, y = ch - 6 - sh;
            canvas.drawBitmap(art[1], null, new Rect(x * SCALE, y * SCALE, (x + sw) * SCALE, (y + sh) * SCALE), null);
        }
        return out;
    }
}
