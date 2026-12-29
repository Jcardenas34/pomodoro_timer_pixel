package com.juancardenas.pixelpomodoro;

import android.content.Context;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * A small error log on the device, for the user to export. Exceptions are logged by type and
 * location only: their messages can quote the user's data (task names).
 */
final class AppLog {
    private static final String TAG = "PixelPomodoro";
    private static final int MAX = 64 * 1024, KEEP = 32 * 1024, MAX_ENTRY = 8 * 1024;

    private AppLog() {}

    static void error(Context context, String message, Throwable e) {
        Log.e(TAG, message, e);
        add(context, message + (e == null ? "" : "\n" + describe(e)));
    }

    static synchronized void add(Context context, String text) {
        if (text.length() > MAX_ENTRY) text = text.substring(0, MAX_ENTRY) + "…";
        String line = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss ", Locale.ROOT).format(new Date()) + text + "\n";
        File file = file(context);
        try {
            if (file.length() > MAX) {
                String tail = read(context);
                write(file, tail.substring(tail.indexOf('\n', tail.length() - KEEP / 2) + 1), false);
            }
            write(file, line, true);
        } catch (IOException | RuntimeException e) {
            Log.e(TAG, "could not write the error log", e);
        }
    }

    static synchronized String read(Context context) {
        File file = file(context);
        if (!file.exists()) return "";
        try (RandomAccessFile in = new RandomAccessFile(file, "r")) {
            byte[] all = new byte[(int) in.length()];
            in.readFully(all);
            return new String(all, StandardCharsets.UTF_8);
        } catch (IOException e) {
            Log.e(TAG, "could not read the error log", e);
            return "";
        }
    }

    private static void write(File file, String text, boolean append) throws IOException {
        try (FileOutputStream out = new FileOutputStream(file, append)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        }
    }

    private static File file(Context context) {
        return new File(context.getFilesDir(), "error.log");
    }

    private static String describe(Throwable e) {
        StringBuilder s = new StringBuilder();
        for (int depth = 0; e != null && depth < 4; e = e.getCause(), depth++) {
            s.append(depth == 0 ? "  " : "  caused by ").append(e.getClass().getName()).append('\n');
            StackTraceElement[] trace = e.getStackTrace();
            for (int i = 0; i < Math.min(12, trace.length); i++) s.append("    at ").append(trace[i]).append('\n');
        }
        return s.toString().trim();
    }
}
