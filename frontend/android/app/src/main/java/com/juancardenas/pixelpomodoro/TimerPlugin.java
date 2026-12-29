package com.juancardenas.pixelpomodoro;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;
import org.json.JSONObject;

import java.lang.ref.WeakReference;

/** Bridge between src/android.ts and TimerController. */
@CapacitorPlugin(name = "PomodoroTimer")
public class TimerPlugin extends Plugin {
    private static WeakReference<TimerPlugin> live = new WeakReference<>(null);

    @Override
    public void load() {
        live = new WeakReference<>(this);
    }

    @Override
    protected void handleOnResume() {
        TimerController.appVisible = true;
    }

    @Override
    protected void handleOnPause() {
        TimerController.appVisible = false;
        // If a deadline passed at this very moment, native code takes it from here.
        TimerController.resync(getContext());
    }

    /** Tell the page, if there is one, that the widget or an alarm changed the timer. */
    static void timerChanged(JSONObject snapshot) throws JSONException {
        TimerPlugin plugin = live.get();
        if (plugin != null) plugin.notifyListeners("timerChanged", JSObject.fromJSONObject(snapshot));
    }

    @PluginMethod
    public void load(PluginCall call) {
        try {
            call.resolve(JSObject.fromJSONObject(TimerController.load(getContext())));
        } catch (JSONException e) {
            call.reject("could not load the timer", e);
        }
    }

    @PluginMethod
    public void save(PluginCall call) {
        TimerController.save(getContext(), call.getData());
        call.resolve();
    }

    /** Settings or tasks changed in the page (so no tasksChanged event, which would loop): redraw the widget and move the reminder. */
    @PluginMethod
    public void refresh(PluginCall call) {
        PomodoroWidget.update(getContext());
        Reminder.schedule(getContext());
        call.resolve();
    }
}
