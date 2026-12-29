package com.juancardenas.pixelpomodoro;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;

/** The page's Backend (src/bridge.ts) on Android. Capacitor runs plugin methods on their own thread. */
@CapacitorPlugin(name = "PomodoroStore")
public class StorePlugin extends Plugin {
    private static WeakReference<StorePlugin> live = new WeakReference<>(null);

    @Override
    public void load() {
        live = new WeakReference<>(this);
    }

    /** Tell the page, if there is one, that tasks were changed by something else. */
    static void tasksChanged() {
        StorePlugin plugin = live.get();
        if (plugin != null) plugin.notifyListeners("tasksChanged", new JSObject());
    }

    /** {method, args} -> {value}, with the method names and arguments of Backend. */
    @PluginMethod
    public void call(PluginCall call) {
        String method = call.getString("method", "");
        try {
            JSArray args = call.getArray("args", new JSArray());
            Object value = run(getContext(), method, args);
            call.resolve(new JSObject().put("value", value == null ? JSONObject.NULL : value));
        } catch (IllegalArgumentException e) { // our own message, fit to show
            call.reject(e.getMessage(), e);
        } catch (JSONException | RuntimeException e) {
            AppLog.error(getContext(), method + " failed", e);
            call.reject(method + " failed", e);
        }
    }

    static Object run(Context context, String method, JSONArray args) throws JSONException {
        PomodoroDb db = PomodoroDb.get(context);
        Object value = null;
        switch (method) {
            case "list_tasks":
                return db.listTasks();
            case "save_task":
                value = db.saveTask(args.getJSONObject(0));
                break;
            case "delete_task":
                db.deleteTask(args.getLong(0));
                break;
            case "start_session":
                return db.startSession(args.isNull(0) ? null : (Long) args.getLong(0), Clock.now());
            case "end_session":
                db.endSession(args.getLong(0), args.getDouble(1), args.getBoolean(2), Clock.now());
                break;
            case "list_sessions":
                return db.listSessions(args.getDouble(0), args.getDouble(1));
            case "save_session":
                value = db.saveSession(args.getJSONObject(0));
                break;
            case "delete_session":
                db.deleteSession(args.getLong(0));
                break;
            case "export_backup":
                return db.exportBackup();
            case "import_backup":
                TimerController.importBackup(context, args.getJSONObject(0));
                return null;
            case "log_error":
                AppLog.add(context, args.getString(0));
                return null;
            case "get_log":
                return AppLog.read(context);
            default:
                throw new IllegalArgumentException("unknown method " + method);
        }
        PomodoroWidget.update(context); // its suggestion may have changed
        return value;
    }

    /** {name, mime, text} -> {saved}: the user picks the place; saved is false if they cancelled. */
    @PluginMethod
    public void save_file(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("mime", "text/plain"))
            .putExtra(Intent.EXTRA_TITLE, call.getString("name", "export.txt"));
        startActivityForResult(call, intent, "fileChosen");
    }

    @ActivityCallback
    private void fileChosen(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        getBridge().execute(() -> {
            try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (out == null) throw new IOException("no stream");
                out.write(call.getString("text", "").getBytes(StandardCharsets.UTF_8));
                out.flush();
            } catch (IOException | RuntimeException e) {
                AppLog.error(getContext(), "could not write the file", e);
                call.reject("could not write the file", e);
                return;
            }
            call.resolve(new JSObject().put("saved", true));
        });
    }
}
