package com.juancardenas.pixelpomodoro;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.EditText;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;

/** Storage, the timer while the app is closed, capture and reminder, on a simulated device. */
@RunWith(RobolectricTestRunner.class)
public class StoreTest {
    private static final long NOW = 1_798_632_000_000L, MIN = 60_000; // 2026-12-30

    private Context context;
    private SharedPreferences prefs;

    @Before
    public void setUp() {
        context = RuntimeEnvironment.getApplication();
        prefs = context.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE);
        at(NOW);
        TimerController.appVisible = false;
    }

    @After
    public void tearDown() {
        Clock.source = System::currentTimeMillis;
        PomodoroDb.closeForTest();
    }

    private static void at(long ms) {
        Clock.source = () -> ms;
    }

    private Object call(String method, Object... args) throws Exception {
        JSONArray a = new JSONArray();
        for (Object o : args) a.put(o);
        return StorePlugin.run(context, method, a);
    }

    private JSONObject addTask(String json) throws Exception {
        return (JSONObject) call("save_task", new JSONObject(json));
    }

    private JSONArray tasks() throws Exception {
        return (JSONArray) call("list_tasks");
    }

    private JSONArray sessions() throws Exception {
        return (JSONArray) call("list_sessions", 0, 1e12);
    }

    private void settings(String json) {
        prefs.edit().putString("settings", json).commit();
    }

    // --- migration ----------------------------------------------------------------

    @Test
    public void movesVersion1SessionsIntoTheDatabase() throws Exception {
        String old = "[{'id':1,'task':'Write','phase':'work','startedAt':100.5,'endedAt':200,'seconds':90,'completed':true},"
            + "{'id':2,'task':null,'phase':'work','startedAt':300,'endedAt':400,'seconds':60,'completed':false},"
            + "{'id':3,'task':'Write','phase':'short','startedAt':500,'endedAt':600,'seconds':60,'completed':true},"
            + "{'id':4,'task':' Write ','phase':'work','startedAt':700,'endedAt':800,'seconds':30,'completed':false},"
            + "{'id':5,'task':'Lost','phase':'work','startedAt':900,'endedAt':null,'seconds':0,'completed':false},"
            + "{'id':6,'task':'Now','phase':'work','startedAt':1000,'endedAt':null,'seconds':0,'completed':false}]";
        old = old.replace('\'', '"');
        prefs.edit().putString("sessions", old).putString("timer", ("{'rev':4,'phase':'work','status':'running',"
            + "'started':true,'endsAt':" + (NOW + 5 * MIN) + ",'sessionId':6,'task':'Now'}").replace('\'', '"')).commit();

        JSONArray tasks = tasks();
        assertEquals(2, tasks.length());
        JSONObject write = tasks.getJSONObject(0), now = tasks.getJSONObject(1);
        assertEquals("Write", write.getString("name"));
        assertEquals(100.5, write.getDouble("createdAt"), 0);
        assertEquals(800, write.getDouble("doneAt"), 0);
        assertEquals(120, write.getDouble("spentSeconds"), 0);
        assertEquals("Now", now.getString("name"));
        assertTrue(now.isNull("doneAt"));

        JSONArray sessions = sessions();
        assertEquals(3, sessions.length()); // 1, 2, 4: finished work
        assertEquals(4, sessions.getJSONObject(2).getLong("id"));
        assertTrue(sessions.getJSONObject(1).isNull("taskId"));
        assertEquals(old, prefs.getString("sessions_v1_backup", null));
        assertFalse(prefs.contains("sessions"));

        // The timer that was running carries on, and its session ends normally.
        at(NOW + 5 * MIN);
        TimerController.phaseEnd(context, NOW + 5 * MIN);
        JSONObject last = sessions().getJSONObject(3);
        assertEquals(6, last.getLong("id"));
        assertEquals(now.getLong("id"), last.getLong("taskId"));
        assertTrue(last.getBoolean("completed"));

        PomodoroDb.closeForTest(); // a restart changes nothing
        assertEquals(4, sessions().length());
        assertEquals(2, tasks().length());
    }

    @Test
    public void unreadableVersion1DataIsKept() throws Exception {
        prefs.edit().putString("sessions", "[{oops").commit();
        assertEquals(0, tasks().length());
        assertEquals("[{oops", prefs.getString("sessions_v1_backup", null));
        assertTrue(((String) call("get_log")).contains("version 1 sessions"));
    }

    // --- store --------------------------------------------------------------------

    @Test
    public void savingATaskChangesOnlyTheGivenFields() throws Exception {
        long id = addTask("{\"name\":\" Fix \",\"project\":\"jobs\",\"due\":\"2027-01-01\",\"estimate\":2,\"priority\":1}").getLong("id");
        JSONObject t = addTask("{\"id\":" + id + ",\"due\":null}");
        assertEquals("Fix", t.getString("name"));
        assertEquals("jobs", t.getString("project"));
        assertEquals(1, t.getInt("priority"));
        assertEquals(2, t.getInt("estimate"));
        assertTrue(t.isNull("due"));
        assertEquals(NOW / 1000.0, t.getDouble("createdAt"), 0);
        for (String bad : new String[] {"{}", "{\"name\":\"  \"}", "{\"name\":\"a\",\"due\":\"2027-02-30\"}",
            "{\"name\":\"a\",\"priority\":2}", "{\"name\":\"a\",\"estimate\":0}", "{\"id\":99,\"name\":\"a\"}"}) {
            assertThrows(bad, IllegalArgumentException.class, () -> addTask(bad));
        }
        assertEquals(1, tasks().length());
    }

    @Test
    public void sessionsCanBeAddedCorrectedAndKeptWithoutTheirTask() throws Exception {
        long task = addTask("{\"name\":\"A\"}").getLong("id");
        long timed = (Long) call("start_session", task);
        assertEquals(0, sessions().length()); // still running
        call("end_session", timed, 600, false);
        JSONObject added = (JSONObject) call("save_session",
            new JSONObject("{\"taskId\":" + task + ",\"startedAt\":1000,\"seconds\":300,\"completed\":true}"));
        assertEquals(1300, added.getDouble("endedAt"), 0);
        assertEquals(900, tasks().getJSONObject(0).getDouble("spentSeconds"), 0);
        call("save_session", added.put("seconds", 60).put("taskId", JSONObject.NULL));
        assertEquals(600, tasks().getJSONObject(0).getDouble("spentSeconds"), 0);
        assertEquals(1, ((JSONArray) call("list_sessions", 1000, 1001)).length());
        assertEquals(0, ((JSONArray) call("list_sessions", 0, 1000)).length());
        call("delete_task", task);
        assertEquals(2, sessions().length());
        assertTrue(sessions().getJSONObject(1).isNull("taskId"));
        call("delete_session", timed);
        assertEquals(1, sessions().length());
    }

    @Test
    public void aRunningSessionCanMoveToAnotherTask() throws Exception {
        long a = addTask("{\"name\":\"A\"}").getLong("id"), b = addTask("{\"name\":\"B\"}").getLong("id");
        long s = (Long) call("start_session", a);
        JSONObject moved = (JSONObject) call("save_session", new JSONObject("{\"id\":" + s + ",\"taskId\":" + b
            + ",\"startedAt\":5,\"seconds\":0,\"completed\":false}"));
        assertEquals(b, moved.getLong("taskId"));
        assertTrue(moved.isNull("endedAt"));
        assertEquals(NOW / 1000.0, moved.getDouble("startedAt"), 0);
        assertEquals(0, sessions().length()); // still running
        at(NOW + MIN);
        call("end_session", s, 60, true);
        JSONObject done = sessions().getJSONObject(0);
        assertEquals(b, done.getLong("taskId"));
        assertEquals(60, done.getDouble("seconds"), 0);
        assertEquals((NOW + MIN) / 1000.0, done.getDouble("endedAt"), 0);
        assertTrue(done.getBoolean("completed"));
        assertThrows(IllegalArgumentException.class, () -> call("save_session", moved.put("id", 99)));
    }

    @Test
    public void methodsWithoutAResultReturnNull() throws Exception {
        long task = addTask("{\"name\":\"A\"}").getLong("id");
        long s = (Long) call("start_session", (Object) JSONObject.NULL);
        assertNull(call("end_session", s, 1, true));
        assertNull(call("delete_session", s));
        assertNull(call("delete_task", task));
        assertNull(call("log_error", "x"));
        assertNull(call("import_backup", call("export_backup")));
    }

    // --- backup -------------------------------------------------------------------

    @Test
    public void aBackupRestoresEverythingAndIdlesTheTimer() throws Exception {
        settings("{\"workMinutes\":40}");
        long task = addTask("{\"name\":\"A\",\"project\":\"p\"}").getLong("id");
        long s = (Long) call("start_session", task);
        call("end_session", s, 60, true);
        JSONObject backup = new JSONObject(call("export_backup").toString());
        assertFalse(backup.getJSONArray("tasks").getJSONObject(0).has("spentSeconds"));

        call("delete_task", task);
        addTask("{\"name\":\"B\"}");
        settings("{\"workMinutes\":10}");
        TimerController.toggle(context, -1);
        long rev = TimerController.peek(context).getLong("rev");
        call("import_backup", backup);

        assertEquals(1, tasks().length());
        assertEquals("p", tasks().getJSONObject(0).getString("project"));
        assertEquals(task, sessions().getJSONObject(0).getLong("taskId"));
        JSONObject timer = TimerController.peek(context);
        assertEquals("idle", timer.getString("status"));
        assertEquals(40 * MIN, timer.getLong("remainingMs"));
        assertTrue(timer.isNull("sessionId"));
        assertTrue(timer.getLong("rev") > rev); // so the page adopts it
        JSONObject again = (JSONObject) call("export_backup");
        for (String key : new String[] {"settings", "tasks", "sessions"}) {
            assertEquals(backup.get(key).toString(), again.get(key).toString());
        }

        // The page's own idle save arrives with the revision it knew before the restore.
        TimerController.save(context, new JSONObject("{\"rev\":" + rev
            + ",\"phase\":\"work\",\"status\":\"idle\",\"started\":false,\"taskId\":null,\"task\":\"\",\"sessionId\":null}"));
        JSONObject loaded = TimerController.load(context);
        assertEquals("idle", loaded.getString("status"));
        assertTrue(loaded.isNull("sessionId"));
        assertTrue(loaded.isNull("taskId"));
        assertEquals("", loaded.getString("task"));
    }

    @Test
    public void aBadBackupChangesNothing() throws Exception {
        settings("{\"workMinutes\":40}");
        long task = addTask("{\"name\":\"A\"}").getLong("id");
        call("end_session", call("start_session", task), 60, true);
        TimerController.toggle(context, -1);
        String good = call("export_backup").toString(), timer = prefs.getString("timer", null);
        String[][] edits = {
            {"pixel-pomodoro", "other"}, {"\"version\":1", "\"version\":2"}, {"\"version\":1", "\"version\":0"},
            {"\"taskId\":" + task, "\"taskId\":77"}, {"\"name\":\"A\"", "\"name\":\"\""},
            {"\"priority\":0", "\"priority\":5"}, {"\"priority\":0,", ""}, {"\"exportedAt\":", "\"nothing\":"},
            {"\"seconds\":60", "\"seconds\":1.5"}, {"\"sessions\":", "\"nothing\":"}, {"\"settings\":", "\"nothing\":"},
        };
        for (String[] e : edits) {
            String bad = good.replace(e[0], e[1]);
            assertFalse(e[0], bad.equals(good));
            assertThrows(e[1], Exception.class, () -> call("import_backup", new JSONObject(bad)));
            JSONObject now = (JSONObject) call("export_backup"), then = new JSONObject(good);
            for (String key : new String[] {"settings", "tasks", "sessions"}) {
                assertEquals(then.get(key).toString(), now.get(key).toString());
            }
            assertEquals(timer, prefs.getString("timer", null));
        }
    }

    // --- timer while the app is closed --------------------------------------------

    @Test
    public void theWidgetStartsTheTaskItShowed() throws Exception {
        long first = addTask("{\"name\":\"First\",\"priority\":1}").getLong("id");
        assertEquals(first, TimerController.peek(context).getLong("suggestedId"));
        addTask("{\"name\":\"Newer and urgent\",\"due\":\"2026-12-01\"}"); // the widget still shows First
        TimerController.toggle(context, first);
        JSONObject t = TimerController.peek(context);
        assertEquals("running", t.getString("status"));
        assertEquals("First", t.getString("task"));
        assertEquals(first, t.getLong("taskId"));
        assertFalse(t.has("suggestedId"));
        long end = t.getLong("endsAt");
        at(end);
        TimerController.phaseEnd(context, end);
        assertEquals("short", TimerController.peek(context).getString("phase"));
        JSONObject s = sessions().getJSONObject(0);
        assertEquals(first, s.getLong("taskId"));
        assertEquals(1500, s.getDouble("seconds"), 0);
        NotificationManager n = context.getSystemService(NotificationManager.class);
        assertEquals("Focus done", shadowOf(n).getAllNotifications().get(0).extras.getString(Notification.EXTRA_TITLE));
    }

    @Test
    public void estimatesUseTheSelectedPresetLikeThePage() throws Exception {
        settings("{\"preset\":\"work\",\"presets\":[{\"id\":\"work\",\"name\":\"Work\",\"minutes\":30,\"breaks\":true}]}");
        long started = addTask("{\"name\":\"Started\",\"estimate\":2}").getLong("id");
        long other = addTask("{\"name\":\"Other\"}").getLong("id");
        call("save_session", new JSONObject("{\"taskId\":" + started + ",\"startedAt\":5,\"seconds\":1500,\"completed\":true}"));
        // 2 x 30 - 25 = 35 minutes left don't fit in 30. Counted as 25-minute sessions, they would.
        assertEquals(other, TimerController.peek(context).getLong("suggestedId"));
    }

    @Test
    public void aOneOffTimerOffersNoTaskAndLogsNothing() throws Exception {
        settings("{\"preset\":\"coffee\",\"presets\":[{\"id\":\"coffee\",\"name\":\"Coffee\",\"minutes\":7,\"breaks\":false}]}");
        addTask("{\"name\":\"A\"}");
        assertFalse(TimerController.peek(context).has("suggestedId"));
        TimerController.toggle(context, -1);
        long end = TimerController.peek(context).getLong("endsAt");
        assertEquals(NOW + 7 * MIN, end);
        at(end);
        TimerController.phaseEnd(context, end);
        JSONObject t = TimerController.peek(context);
        assertEquals("work", t.getString("phase"));
        assertEquals("idle", t.getString("status"));
        assertEquals(0, sessions().length());
    }

    @Test
    public void aFinishedOrDeletedTaskLeavesAnIdleTimer() throws Exception {
        long id = addTask("{\"name\":\"A\"}").getLong("id");
        TimerController.save(context, new JSONObject("{\"rev\":0,\"phase\":\"work\",\"status\":\"idle\",\"taskId\":" + id + ",\"task\":\"A\"}"));
        addTask("{\"id\":" + id + ",\"name\":\"Renamed\"}");
        assertEquals("Renamed", TimerController.peek(context).getString("task"));
        addTask("{\"id\":" + id + ",\"doneAt\":5}");
        assertTrue(TimerController.peek(context).isNull("taskId"));
        addTask("{\"id\":" + id + ",\"doneAt\":null}");
        call("delete_task", id);
        assertTrue(TimerController.peek(context).isNull("taskId"));
        assertEquals("", TimerController.peek(context).getString("task"));
        TimerController.toggle(context, -1);
        assertFalse(TimerController.peek(context).isNull("sessionId"));
    }

    @Test
    public void aTaskFinishedOrDeletedWhileRunningDoesNotStopTheTimer() throws Exception {
        long id = addTask("{\"name\":\"A\"}").getLong("id");
        TimerController.toggle(context, id);
        addTask("{\"id\":" + id + ",\"doneAt\":5}");
        assertEquals(id, TimerController.peek(context).getLong("taskId")); // the session still counts for it
        call("delete_task", id);
        TimerController.toggle(context, -1); // pause
        TimerController.toggle(context, -1); // resume
        JSONObject t = TimerController.peek(context);
        assertEquals("running", t.getString("status"));
        assertTrue(t.isNull("taskId"));
        at(t.getLong("endsAt"));
        TimerController.phaseEnd(context, t.getLong("endsAt"));
        assertTrue(sessions().getJSONObject(0).isNull("taskId"));
    }

    @Test
    public void theWidgetDrawsWithAndWithoutAnOffer() throws Exception {
        android.appwidget.AppWidgetManager widgets = android.appwidget.AppWidgetManager.getInstance(context);
        int id = shadowOf(widgets).createWidget(PomodoroWidget.class, R.layout.widget_pomodoro);
        TextView label = shadowOf(widgets).getViewFor(id).findViewById(R.id.widget_label);
        assertEquals("FOCUS · READY", label.getText().toString());
        long task = addTask("{\"name\":\"A\"}").getLong("id");
        assertEquals("NEXT: A", label.getText().toString());
        TimerController.toggle(context, task);
        assertEquals("FOCUS — A", label.getText().toString());
        call("delete_task", task);
        assertEquals("FOCUS", label.getText().toString());
        assertFalse(((String) call("get_log")).contains("could not draw"));
    }

    // --- capture, reminder, log -----------------------------------------------------

    @Test
    public void sharedTextBecomesATask() throws Exception {
        Intent share = new Intent(context, CaptureActivity.class).setAction(Intent.ACTION_SEND)
            .putExtra(Intent.EXTRA_TEXT, "Call\n  the bank");
        CaptureActivity a = Robolectric.buildActivity(CaptureActivity.class, share).setup().get();
        EditText input = a.findViewById(R.id.capture_input);
        assertEquals("Call the bank", input.getText().toString());
        input.append(" !high tomorrow 2p #money");
        assertEquals("Call the bank · #money · high priority · due 2026-12-31 · 2 sessions",
            ((TextView) a.findViewById(R.id.capture_preview)).getText().toString());
        a.findViewById(R.id.capture_add).performClick();
        assertTrue(a.isFinishing());
        JSONObject t = tasks().getJSONObject(0);
        assertEquals("Call the bank", t.getString("name"));
        assertEquals("money", t.getString("project"));
        assertEquals("2026-12-31", t.getString("due"));
    }

    @Test
    public void captureNeedsAName() {
        CaptureActivity a = Robolectric.buildActivity(CaptureActivity.class).setup().get();
        assertFalse(a.findViewById(R.id.capture_add).isEnabled());
        a.findViewById(R.id.capture_cancel).performClick();
        assertTrue(a.isFinishing());
        String link = CaptureActivity.shared(new Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_SUBJECT, "Title")
            .putExtra(Intent.EXTRA_TEXT, "https://example.com/a"));
        assertEquals("Title https://example.com/a", link);
    }

    @Test
    public void theReminderFollowsTheSettings() throws Exception {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        Reminder.schedule(context);
        assertNull(shadowOf(alarms).peekNextScheduledAlarm());
        settings("{\"reminderOn\":true,\"reminderTime\":\"07:15\"}");
        Reminder.schedule(context);
        assertEquals(Reminder.next("07:15", NOW), shadowOf(alarms).peekNextScheduledAlarm().getTriggerAtMs());
        addTask("{\"name\":\"Taxes\",\"priority\":1}");
        new TimerReceiver().onReceive(context, new Intent(TimerReceiver.REMINDER));
        Notification n = shadowOf(context.getSystemService(NotificationManager.class)).getNotification(2);
        assertNotNull(n);
        assertTrue(n.extras.getCharSequence(Notification.EXTRA_TEXT).toString().contains("Taxes (High priority)"));
        settings("{\"reminderOn\":false}");
        Reminder.schedule(context);
        assertNull(shadowOf(alarms).peekNextScheduledAlarm());
    }

    @Test
    public void theNextReminderIsTodayOrTomorrow() {
        long at = Reminder.next("08:30", NOW);
        assertTrue(at > NOW && at <= NOW + 24 * 60 * MIN);
        assertEquals(at, Reminder.next("08:30", at - 1));
        assertEquals(at + 24 * 60 * MIN, Reminder.next("08:30", at)); // no DST change around these days
        assertEquals(at, Reminder.next("nonsense", NOW));
    }

    @Test
    public void theLogStaysSmallAndLeavesOutExceptionMessages() throws Exception {
        AppLog.error(context, "failed", new IllegalStateException("secret task"));
        String log = (String) call("get_log");
        assertTrue(log.contains("IllegalStateException"));
        assertFalse(log.contains("secret"));
        String line = new String(new char[1000]).replace('\0', 'x');
        for (int i = 0; i < 200; i++) call("log_error", line + i);
        log = (String) call("get_log");
        assertTrue(log.length() < 70 * 1024);
        assertTrue(log.trim().endsWith("x199"));
    }
}
