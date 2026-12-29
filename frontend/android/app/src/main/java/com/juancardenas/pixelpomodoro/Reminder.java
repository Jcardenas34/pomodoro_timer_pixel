package com.juancardenas.pixelpomodoro;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.core.app.NotificationCompat;

import org.json.JSONObject;

import java.util.Calendar;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** The optional morning notification that asks what is on the user's mind. Tapping it adds a task. */
final class Reminder {
    private static final int ID = 2; // PhaseNotifier uses 1
    private static final String CHANNEL = "morning-reminder-v1";
    private static final Pattern TIME = Pattern.compile("([01][0-9]|2[0-3]):([0-5][0-9])");

    private Reminder() {}

    /** Set the next alarm from the settings, or remove it if the reminder is off. */
    static void schedule(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent fire = PendingIntent.getBroadcast(context, 0,
            new Intent(context, TimerReceiver.class).setAction(TimerReceiver.REMINDER),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        JSONObject settings = new TimerStore(context).settings();
        if (!settings.optBoolean("reminderOn", false)) {
            alarms.cancel(fire);
            return;
        }
        long at = next(settings.optString("reminderTime", "08:30"), Clock.now());
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire);
        } else {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire);
        }
    }

    /** The first moment after `now` with this "HH:MM" on the clock. */
    static long next(String time, long now) {
        Matcher m = TIME.matcher(time);
        boolean ok = m.matches();
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(now);
        c.set(Calendar.HOUR_OF_DAY, ok ? Integer.parseInt(m.group(1)) : 8);
        c.set(Calendar.MINUTE, ok ? Integer.parseInt(m.group(2)) : 30);
        c.set(Calendar.SECOND, 0);
        c.set(Calendar.MILLISECOND, 0);
        if (c.getTimeInMillis() <= now) c.add(Calendar.DAY_OF_MONTH, 1);
        return c.getTimeInMillis();
    }

    static void show(Context context) {
        if (!new TimerStore(context).settings().optBoolean("reminderOn", false)) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(new NotificationChannel(CHANNEL,
                context.getString(R.string.reminder_channel), NotificationManager.IMPORTANCE_DEFAULT));
        }
        Suggest next = TimerController.suggest(context, null);
        String text = next == null ? context.getString(R.string.reminder_empty)
            : context.getString(R.string.reminder_next, next.task.name, next.reason);
        manager.notify(ID, new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_timer)
            .setContentTitle(context.getString(R.string.reminder_title))
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setContentIntent(CaptureActivity.open(context))
            .setAutoCancel(true)
            .build());
    }
}
