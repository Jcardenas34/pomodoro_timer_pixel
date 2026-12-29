package com.juancardenas.pixelpomodoro;

import java.util.ArrayList;
import java.util.LinkedList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/** Port of parseQuickAdd in src/core/quickadd.ts, which explains the rules; fixtures/quickadd.json tests both. */
final class QuickAdd {
    private static final String[] WEEKDAYS =
        {"sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"};
    /** What \s means in JavaScript; Java's covers only ASCII. */
    private static final Pattern SPACE =
        Pattern.compile("[\\s\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+");
    private static final Pattern PROJECT = Pattern.compile("#[^#]+"), SESSIONS = Pattern.compile("([1-9]|1[0-9]|20)p");

    String name = "";
    String project;
    int priority;
    String due;
    Integer estimate;

    private QuickAdd() {}

    static QuickAdd parse(String text, String today) {
        List<String> words = new ArrayList<>();
        for (String w : SPACE.split(text)) if (!w.isEmpty()) words.add(w);
        QuickAdd out = new QuickAdd();
        LinkedList<String> kept = new LinkedList<>();
        boolean atEnd = true;
        for (int i = words.size() - 1; i >= 0; i--) {
            String word = words.get(i), lower = word.toLowerCase(Locale.ROOT);
            if (PROJECT.matcher(word).matches()) {
                if (out.project == null) out.project = word.substring(1);
                continue;
            }
            if (lower.equals("!high") || lower.equals("!low")) {
                if (out.priority == 0) out.priority = lower.equals("!high") ? 1 : -1;
                continue;
            }
            if (atEnd) {
                if (out.estimate == null && SESSIONS.matcher(lower).matches()) {
                    out.estimate = Integer.valueOf(lower.substring(0, lower.length() - 1));
                    continue;
                }
                String due = out.due == null ? parseDue(lower, today) : null;
                if (due != null) {
                    out.due = due;
                    continue;
                }
            }
            atEnd = false;
            kept.addFirst(word);
        }
        if (kept.isEmpty()) {
            out = new QuickAdd();
            out.name = String.join(" ", words);
        } else {
            out.name = String.join(" ", kept);
        }
        return out;
    }

    private static String parseDue(String word, String today) {
        if (word.equals("today")) return today;
        if (word.equals("tomorrow")) return Days.addDays(today, 1);
        if (Days.isDay(word)) return word;
        for (int i = 0; i < WEEKDAYS.length; i++) {
            if (word.equals(WEEKDAYS[i]) || word.equals(WEEKDAYS[i].substring(0, 3))) {
                return Days.addDays(today, (i - Days.weekday(today) + 7) % 7); // today counts
            }
        }
        return null;
    }
}
