package com.juancardenas.pixelpomodoro;

import java.util.ArrayList;
import java.util.List;

/** Port of src/core/suggest.ts, which explains the rules; fixtures/suggest.json tests both. */
final class Suggest {
    static final class Task {
        long id;
        String name;
        int priority;
        String due;
        Integer estimate;
        double createdAt;
        Double doneAt, snoozedUntil;
        double spentSeconds;
    }

    static final class Context {
        String today;
        /** Epoch seconds. */
        double now;
        /** Null if the time available isn't known. */
        Double availableMinutes;
        double focusMinutes;
    }

    final Task task;
    final String reason;

    private Suggest(Task task, String reason) {
        this.task = task;
        this.reason = reason;
    }

    /** The one task to do now, or null if every task is done or snoozed. */
    static Suggest pick(List<Task> tasks, Context ctx) {
        List<Task> open = new ArrayList<>();
        for (Task t : tasks) {
            if (t.doneAt == null && (t.snoozedUntil == null || t.snoozedUntil <= ctx.now)) open.add(t);
        }
        open.sort((a, b) -> {
            int c = Integer.compare(score(b, ctx), score(a, ctx));
            if (c == 0) c = Double.compare(a.createdAt, b.createdAt);
            return c == 0 ? Long.compare(a.id, b.id) : c;
        });
        return open.isEmpty() ? null : new Suggest(open.get(0), reasonFor(open.get(0), ctx));
    }

    private static Double minutesLeft(Task t, double focusMinutes) {
        if (t.estimate == null) return null;
        return Math.max(focusMinutes, t.estimate * focusMinutes - Math.floor(t.spentSeconds / 60));
    }

    private static int score(Task t, Context ctx) {
        int s = 0;
        if (t.due != null) {
            int days = Days.between(ctx.today, t.due);
            if (days < 0) s += 100 + 2 * Math.min(10, -days);
            else if (days == 0) s += 80;
            else if (days == 1) s += 50;
            else if (days <= 7) s += 30 - 3 * days;
        }
        if (t.priority == 1) s += 40;
        if (t.priority == -1) s -= 20;
        s += waitingDays(t, ctx);
        if (t.spentSeconds > 0) s += 15;
        Double left = minutesLeft(t, ctx.focusMinutes);
        if (left != null && ctx.availableMinutes != null) s += left <= ctx.availableMinutes ? 10 : -30;
        return s;
    }

    private static int waitingDays(Task t, Context ctx) {
        return (int) Math.min(30, Math.max(0, Math.floor((ctx.now - t.createdAt) / 86400)));
    }

    private static String reasonFor(Task t, Context ctx) {
        Integer days = t.due == null ? null : Integer.valueOf(Days.between(ctx.today, t.due));
        int waiting = waitingDays(t, ctx);
        String why = "Next on your list";
        if (days != null && days < 0) why = "Overdue";
        else if (days != null && days == 0) why = "Due today";
        else if (days != null && days == 1) why = "Due tomorrow";
        else if (t.priority == 1) why = "High priority";
        else if (days != null && days <= 7) why = "Due in " + days + " days";
        else if (t.spentSeconds > 0) why = "Already started";
        else if (waiting >= 3) why = "Waiting " + waiting + " days";
        Double left = minutesLeft(t, ctx.focusMinutes);
        if (left == null || ctx.availableMinutes == null || left > ctx.availableMinutes) return why;
        double m = ctx.availableMinutes;
        return why + ", fits your " + (m == Math.rint(m) ? String.valueOf((long) m) : String.valueOf(m)) + " minutes";
    }
}
