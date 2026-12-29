package com.juancardenas.pixelpomodoro;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.List;

/**
 * Everything that changes the timer outside the web page goes through here: apply the
 * change, save it, set the phase-end alarm, redraw the widget and tell the page.
 *
 * Who is in charge: the page while the app is on screen, this class otherwise. `rev`
 * counts native changes, so a late save from the page can't overwrite a widget tap.
 */
final class TimerController {
    /** True between the activity's onResume and onPause. */
    static volatile boolean appVisible = false;

    private final Context context;
    private final TimerStore store;
    private final PomodoroDb db;
    private final TimerState.Config config;
    private final TimerState state;
    private long rev;
    private Long sessionId;
    private Long taskId;
    /** Name of that task, for display. */
    private String task;

    private TimerController(Context context) {
        this.context = context.getApplicationContext();
        store = new TimerStore(this.context);
        db = PomodoroDb.get(this.context);
        config = store.config();
        state = new TimerState(config, new TimerState.Listener() {
            @Override
            public void onStart(String phase, long now) {
                if (!TimerState.WORK.equals(phase) || !config.breaks) return; // only work is logged, as in main.ts
                try {
                    sessionId = db.startSession(taskId, now);
                } catch (RuntimeException e) { // the timer still works
                    AppLog.error(TimerController.this.context, "could not log session start", e);
                }
            }

            @Override
            public void onEnd(String phase, long elapsedMs, boolean completed, long endedAt) {
                if (sessionId == null) return;
                try {
                    db.endSession(sessionId, elapsedMs / 1000.0, completed, endedAt);
                    StorePlugin.tasksChanged(); // time spent
                } catch (RuntimeException e) {
                    AppLog.error(TimerController.this.context, "could not log session end", e);
                }
                sessionId = null;
            }
        });
        JSONObject s = store.timer();
        rev = s.optLong("rev", 0);
        sessionId = s.isNull("sessionId") ? null : (Long) s.optLong("sessionId");
        task = s.optString("task", "");
        state.phase = s.optString("phase", TimerState.WORK);
        state.status = s.optString("status", TimerState.IDLE);
        state.worksDone = s.optInt("worksDone", 0);
        state.started = s.optBoolean("started", false);
        state.endsAt = s.optLong("endsAt", 0);
        state.remainingMs = s.optLong("remainingMs", state.durationMs(state.phase));
        state.refreshDuration();
        findTask(s);
    }

    /** Read the timer's task, which may have been renamed, finished or deleted since. */
    private void findTask(JSONObject saved) {
        // A timer saved by version 1 has only the name.
        taskId = saved.has("taskId") ? (saved.isNull("taskId") ? null : (Long) saved.optLong("taskId"))
            : task.isEmpty() ? null : db.openTaskNamed(task);
        try {
            JSONObject t = taskId == null ? null : db.getTask(taskId);
            if (t != null && !state.started && !t.isNull("doneAt")) t = null;
            taskId = t == null ? null : taskId;
            task = t == null ? "" : t.getString("name");
        } catch (JSONException e) {
            AppLog.error(context, "could not read the timer's task", e);
        }
    }

    /** What the widget offers to start: only when a focus session is up next and no task is set. */
    private Suggest suggestion() {
        if (state.started || taskId != null || !config.breaks || !TimerState.WORK.equals(state.phase)) return null;
        return suggest(context, config.workMinutes);
    }

    /** The task to do next; availableMinutes may be null. */
    static Suggest suggest(Context context, Double availableMinutes) {
        return Suggest.pick(PomodoroDb.get(context).openTasks(), suggestContext(context, availableMinutes));
    }

    private static Suggest.Context suggestContext(Context context, Double availableMinutes) {
        long now = Clock.now();
        Suggest.Context c = new Suggest.Context();
        c.today = Days.of(now);
        c.now = now / 1000.0;
        c.availableMinutes = availableMinutes;
        c.focusMinutes = new TimerStore(context).focusMinutes();
        return c;
    }

    // --- entry points --------------------------------------------------------

    /** offeredTask: the suggestion shown next to the button that was tapped, or -1. */
    static synchronized void toggle(Context context, long offeredTask) {
        TimerController c = new TimerController(context);
        // A tap after the deadline finishes that phase; it shouldn't also start or pause the next one.
        if (!c.completeIfDue()) {
            if (offeredTask > 0) c.takeOffer(offeredTask);
            c.state.toggle(Clock.now());
        }
        c.commit();
    }

    /** Start the task the widget showed, even if a different one would be suggested by now. */
    private void takeOffer(long id) {
        if (suggestion() == null) return; // no longer up for a suggestion
        List<Suggest.Task> open = db.openTasks();
        for (Suggest.Task t : open) {
            if (t.id != id) continue;
            taskId = id;
            task = t.name;
        }
    }

    static synchronized void skip(Context context) {
        TimerController c = new TimerController(context);
        if (!c.completeIfDue()) c.state.skip(Clock.now());
        c.commit();
    }

    /** The phase-end alarm fired. The page handles it if the app is on screen. */
    static synchronized void phaseEnd(Context context, long endsAt) {
        if (appVisible) return;
        TimerController c = new TimerController(context);
        if (c.state.endsAt != endsAt) return; // left over from an earlier phase
        if (c.completeIfDue()) c.commit();
        else c.scheduleAlarm(); // fired a touch early (clock corrected): try again at the deadline
    }

    /** Reboot, app update, clock change or app going away: catch up and set the alarm again. */
    static synchronized void resync(Context context) {
        TimerController c = new TimerController(context);
        if (!appVisible && c.completeIfDue()) {
            c.commit();
        } else {
            c.scheduleAlarm();
            PomodoroWidget.update(c.context);
        }
    }

    /** State for the page when it opens or comes back, with an overdue phase already completed. */
    static synchronized JSONObject load(Context context) throws JSONException {
        TimerController c = new TimerController(context);
        PhaseNotifier.clear(c.context);
        if (c.completeIfDue()) c.commit();
        return c.snapshot();
    }

    /** Save the page's state. Ignored if the timer was changed natively since the page last loaded it. */
    static synchronized void save(Context context, JSONObject snapshot) {
        TimerStore store = new TimerStore(context.getApplicationContext());
        if (snapshot.optLong("rev", 0) < store.timer().optLong("rev", 0)) return;
        store.saveTimer(snapshot);
        TimerController c = new TimerController(context);
        c.scheduleAlarm();
        PomodoroWidget.update(c.context);
    }

    /** Current state for drawing the widget, with any suggestedId and suggestedName; changes nothing. */
    static synchronized JSONObject peek(Context context) throws JSONException {
        TimerController c = new TimerController(context);
        JSONObject s = c.snapshot();
        Suggest next = c.suggestion();
        if (next != null) s.put("suggestedId", next.task.id).put("suggestedName", next.task.name);
        return s;
    }

    /** Restore a backup, and tell everyone that the timer is idle now. */
    static synchronized void importBackup(Context context, JSONObject backup) throws JSONException {
        PomodoroDb.get(context).importBackup(backup);
        PhaseNotifier.clear(context);
        Reminder.schedule(context);
        new TimerController(context).commit();
    }

    // --- internals -----------------------------------------------------------

    private boolean completeIfDue() {
        String finished = state.completeIfDue(Clock.now());
        if (finished == null) return false;
        PhaseNotifier.show(context, finished, config, store.settings().optBoolean("sound", true));
        return true;
    }

    private JSONObject snapshot() throws JSONException {
        return new JSONObject()
            .put("rev", rev)
            .put("phase", state.phase)
            .put("status", state.status)
            .put("worksDone", state.worksDone)
            .put("started", state.started)
            .put("endsAt", state.endsAt)
            .put("remainingMs", state.remaining(Clock.now()))
            .put("sessionId", sessionId == null ? JSONObject.NULL : sessionId)
            .put("taskId", taskId == null ? JSONObject.NULL : taskId)
            .put("task", task);
    }

    private void commit() {
        rev++;
        try {
            JSONObject s = snapshot();
            store.saveTimer(s);
            scheduleAlarm();
            PomodoroWidget.update(context);
            TimerPlugin.timerChanged(s);
        } catch (JSONException e) {
            AppLog.error(context, "could not save the timer", e);
        }
    }

    private void scheduleAlarm() {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        Intent intent = new Intent(context, TimerReceiver.class)
            .setAction(TimerReceiver.PHASE_END)
            .putExtra("endsAt", state.endsAt);
        PendingIntent fire = PendingIntent.getBroadcast(context, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (!state.running()) {
            alarms.cancel(fire);
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
            // An alarm-clock alarm, because the "while idle" kinds may be held back ~15 minutes
            // on a sleeping phone, which is longer than a short break.
            alarms.setAlarmClock(new AlarmManager.AlarmClockInfo(state.endsAt, openApp(context)), fire);
        } else {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, state.endsAt, fire);
        }
    }

    static PendingIntent openApp(Context context) {
        Intent intent = new Intent(context, MainActivity.class)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
