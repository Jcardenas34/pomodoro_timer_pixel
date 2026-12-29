package com.juancardenas.pixelpomodoro;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.content.Context;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;

import androidx.core.app.NotificationCompat;

/** The "phase finished" notification with the 8-bit chime, for when the app isn't on screen. */
final class PhaseNotifier {
    private static final int ID = 1;
    // Channel sound is fixed once created on Android 8+; bump the suffix if a WAV changes.
    // res/raw/chime_*.wav are rendered from sound.ts by `python -m pomodoro --export-android`.
    private static final String BREAK = "phase-end-break-v1", WORK = "phase-end-work-v1", SILENT = "phase-end-silent-v1";

    private PhaseNotifier() {}

    static void show(Context context, String finished, TimerState.Config config, boolean soundOn) {
        boolean focus = TimerState.WORK.equals(finished);
        String channel = !soundOn ? SILENT : focus ? BREAK : WORK;
        Uri chime = sound(context, focus ? "chime_break" : "chime_work");
        createChannels(context);
        NotificationCompat.Builder n = new NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_stat_timer)
            .setContentTitle(focus ? config.presetName + " done" : TimerState.LONG.equals(finished) ? "Long break over" : "Break over")
            .setContentText(focus ? (config.breaks ? "Take a break." : "Time's up.") : "Back to work.")
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setContentIntent(TimerController.openApp(context))
            .setAutoCancel(true);
        if (soundOn) { // Android 7 has no channels: sound, vibration and priority go on the notification
            n.setPriority(NotificationCompat.PRIORITY_HIGH).setSound(chime).setDefaults(Notification.DEFAULT_VIBRATE);
        } else {
            n.setPriority(NotificationCompat.PRIORITY_LOW);
        }
        // Dropped silently by the system if the user hasn't allowed notifications.
        context.getSystemService(NotificationManager.class).notify(ID, n.build());
    }

    static void clear(Context context) {
        context.getSystemService(NotificationManager.class).cancel(ID);
    }

    private static Uri sound(Context context, String name) {
        return Uri.parse(ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + context.getPackageName() + "/raw/" + name);
    }

    private static void createChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        AudioAttributes audio = new AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .build();
        NotificationChannel toBreak = new NotificationChannel(BREAK, "Focus finished", NotificationManager.IMPORTANCE_HIGH);
        toBreak.setSound(sound(context, "chime_break"), audio);
        toBreak.enableVibration(true);
        NotificationChannel toWork = new NotificationChannel(WORK, "Break finished", NotificationManager.IMPORTANCE_HIGH);
        toWork.setSound(sound(context, "chime_work"), audio);
        toWork.enableVibration(true);
        NotificationChannel silent = new NotificationChannel(SILENT, "Phase finished (sound off)", NotificationManager.IMPORTANCE_LOW);
        for (NotificationChannel c : new NotificationChannel[] {toBreak, toWork, silent}) manager.createNotificationChannel(c);
    }
}
