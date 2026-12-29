package com.juancardenas.pixelpomodoro;

import java.util.Calendar;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Port of src/core/days.ts: calendar days as "YYYY-MM-DD". (java.time needs Android 8.) */
final class Days {
    private static final Pattern DAY = Pattern.compile("([0-9]{4})-([0-9]{2})-([0-9]{2})");

    private Days() {}

    /** The local calendar day at a moment in epoch milliseconds. */
    static String of(long ms) {
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(ms);
        return format(c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
    }

    static boolean isDay(String text) {
        return DAY.matcher(text).matches() && fromNumber(toNumber(text)).equals(text); // rejects Feb 30
    }

    static String addDays(String day, int n) {
        return fromNumber(toNumber(day) + n);
    }

    static int between(String from, String to) {
        return (int) (toNumber(to) - toNumber(from));
    }

    /** 0 = Sunday. */
    static int weekday(String day) {
        return (int) Math.floorMod(toNumber(day) + 4, 7L); // 1970-01-01 was a Thursday
    }

    private static String format(int y, int m, int d) {
        return String.format(Locale.ROOT, "%04d-%02d-%02d", y, m, d);
    }

    /** Days since 1970-01-01 (Howard Hinnant's days_from_civil). */
    private static long toNumber(String day) {
        Matcher m = DAY.matcher(day);
        if (!m.matches()) throw new IllegalArgumentException("not a day");
        long y = Integer.parseInt(m.group(1));
        int month = Integer.parseInt(m.group(2)), d = Integer.parseInt(m.group(3));
        if (month <= 2) y--;
        long era = Math.floorDiv(y, 400L), yoe = y - era * 400;
        long doy = (153L * (month + (month > 2 ? -3 : 9)) + 2) / 5 + d - 1;
        return era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468;
    }

    private static String fromNumber(long n) {
        long z = n + 719468, era = Math.floorDiv(z, 146097L), doe = z - era * 146097;
        long yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
        long doy = doe - (365 * yoe + yoe / 4 - yoe / 100), mp = (5 * doy + 2) / 153;
        int d = (int) (doy - (153 * mp + 2) / 5 + 1), m = (int) (mp < 10 ? mp + 3 : mp - 9);
        return format((int) (yoe + era * 400 + (m <= 2 ? 1 : 0)), m, d);
    }
}
