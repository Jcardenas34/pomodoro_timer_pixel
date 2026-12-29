package com.juancardenas.pixelpomodoro;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;

/** The cases that src/core/core.test.ts also runs, so the page and the widget agree. */
@RunWith(RobolectricTestRunner.class)
public class RulesTest {
    private static JSONArray fixture(String name) throws Exception {
        byte[] json = Files.readAllBytes(Paths.get("../../../fixtures/" + name)); // tests run in android/app
        return new JSONArray(new String(json, StandardCharsets.UTF_8));
    }

    private static Object orNull(Object o) {
        return o == null ? JSONObject.NULL : o;
    }

    @Test
    public void quickAdd() throws Exception {
        JSONArray cases = fixture("quickadd.json");
        assertTrue(cases.length() > 0);
        for (int i = 0; i < cases.length(); i++) {
            JSONObject c = cases.getJSONObject(i), want = c.getJSONObject("expected");
            QuickAdd q = QuickAdd.parse(c.getString("text"), c.getString("today"));
            String text = c.getString("text");
            assertEquals(text, want.get("name"), q.name);
            assertEquals(text, want.get("project"), orNull(q.project));
            assertEquals(text, want.get("priority"), q.priority);
            assertEquals(text, want.get("due"), orNull(q.due));
            assertEquals(text, want.get("estimate"), orNull(q.estimate));
        }
    }

    @Test
    public void suggest() throws Exception {
        JSONArray cases = fixture("suggest.json");
        assertTrue(cases.length() > 0);
        for (int i = 0; i < cases.length(); i++) {
            JSONObject c = cases.getJSONObject(i), in = c.getJSONObject("context");
            Suggest.Context ctx = new Suggest.Context();
            ctx.today = in.getString("today");
            ctx.now = in.getDouble("now");
            ctx.availableMinutes = in.isNull("availableMinutes") ? null : (Double) in.getDouble("availableMinutes");
            ctx.focusMinutes = in.getDouble("focusMinutes");
            List<Suggest.Task> tasks = new ArrayList<>();
            JSONArray list = c.getJSONArray("tasks");
            for (int j = 0; j < list.length(); j++) {
                JSONObject o = list.getJSONObject(j);
                Suggest.Task t = new Suggest.Task();
                t.id = o.getLong("id");
                t.name = o.getString("name");
                t.priority = o.getInt("priority");
                t.due = o.isNull("due") ? null : o.getString("due");
                t.estimate = o.isNull("estimate") ? null : (Integer) o.getInt("estimate");
                t.createdAt = o.getDouble("createdAt");
                t.doneAt = o.isNull("doneAt") ? null : (Double) o.getDouble("doneAt");
                t.snoozedUntil = o.isNull("snoozedUntil") ? null : (Double) o.getDouble("snoozedUntil");
                t.spentSeconds = o.getDouble("spentSeconds");
                tasks.add(t);
            }
            Suggest got = Suggest.pick(tasks, ctx);
            String name = c.getString("name");
            assertEquals(name, c.isNull("expected"), got == null);
            if (got == null) continue;
            assertEquals(name, c.getJSONObject("expected").getLong("id"), got.task.id);
            assertEquals(name, c.getJSONObject("expected").getString("reason"), got.reason);
        }
    }

    @Test
    public void days() {
        assertEquals("2028-02-29", Days.addDays("2028-02-28", 1));
        assertEquals("2027-01-01", Days.addDays("2026-12-31", 1));
        assertEquals("1969-12-31", Days.addDays("1970-01-01", -1));
        assertEquals(3, Days.weekday("2026-12-30"));
        assertEquals(-365, Days.between("2026-12-30", "2025-12-30"));
        assertFalse(Days.isDay("2027-02-29"));
        assertFalse(Days.isDay("2027-13-01"));
        assertFalse(Days.isDay("2027-1-1"));
    }
}
