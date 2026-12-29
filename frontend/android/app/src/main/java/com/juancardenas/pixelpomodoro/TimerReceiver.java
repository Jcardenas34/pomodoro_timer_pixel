package com.juancardenas.pixelpomodoro;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Widget buttons, the phase-end and reminder alarms, and system events that wipe or shift alarms. */
public class TimerReceiver extends BroadcastReceiver {
    static final String TOGGLE = "com.juancardenas.pixelpomodoro.TOGGLE";
    static final String SKIP = "com.juancardenas.pixelpomodoro.SKIP";
    static final String REMINDER = "com.juancardenas.pixelpomodoro.REMINDER";
    static final String PHASE_END = "com.juancardenas.pixelpomodoro.PHASE_END";

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (action == null) return;
        switch (action) {
            case TOGGLE:
                TimerController.toggle(context, intent.getLongExtra("taskId", -1));
                break;
            case SKIP:
                TimerController.skip(context);
                break;
            case PHASE_END:
                TimerController.phaseEnd(context, intent.getLongExtra("endsAt", 0));
                break;
            case REMINDER:
                Reminder.show(context);
                Reminder.schedule(context); // tomorrow's
                break;
            case Intent.ACTION_BOOT_COMPLETED:
            case Intent.ACTION_MY_PACKAGE_REPLACED:
            case Intent.ACTION_TIME_CHANGED:
            case Intent.ACTION_TIMEZONE_CHANGED:
                TimerController.resync(context);
                Reminder.schedule(context);
                break;
            default:
        }
    }
}
