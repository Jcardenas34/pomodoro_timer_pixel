package com.juancardenas.pixelpomodoro;

import android.app.Application;

/** Writes crashes to the error log before the system handles them. */
public class PixelApp extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        Thread.UncaughtExceptionHandler system = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, e) -> {
            AppLog.error(this, "crash in thread " + thread.getName(), e);
            if (system != null) system.uncaughtException(thread, e);
        });
    }
}
