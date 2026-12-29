package com.juancardenas.pixelpomodoro;

/**
 * The pomodoro rules of src/timer.ts, for when the web page isn't running (home screen
 * widget, phase ends while the app is hidden). Keep the two in step.
 *
 * No Android or org.json imports, so it runs in plain JUnit tests.
 */
final class TimerState {
    static final String WORK = "work", SHORT = "short", LONG = "long";
    static final String IDLE = "idle", RUNNING = "running", PAUSED = "paused";
    /** A phase end missed by more than this (phone was off) doesn't auto-start the next phase. */
    static final long GRACE_MS = 60_000;

    static final class Config {
        double workMinutes = 25, shortMinutes = 5, longMinutes = 15;
        int longEvery = 4;
        boolean autoStartBreaks = true, autoStartWork = false;
        /** The selected preset; workMinutes is its length. */
        String presetName = "Focus";
        /** False for a one-off timer: when it ends it resets, with no break and no place in the cycle. */
        boolean breaks = true;
    }

    interface Listener {
        void onStart(String phase, long now);
        void onEnd(String phase, long elapsedMs, boolean completed, long endedAt);
    }

    String phase = WORK;
    String status = IDLE;
    int worksDone = 0;
    boolean started = false;
    /** Wall-clock deadline, meaningful while running. */
    long endsAt = 0;
    /** Time left, meaningful while idle or paused. */
    long remainingMs;

    private final Config cfg;
    private final Listener listener;

    TimerState(Config cfg, Listener listener) {
        this.cfg = cfg;
        this.listener = listener;
        this.remainingMs = durationMs(phase);
    }

    boolean running() {
        return RUNNING.equals(status);
    }

    long durationMs(String p) {
        double minutes = WORK.equals(p) ? cfg.workMinutes : SHORT.equals(p) ? cfg.shortMinutes : cfg.longMinutes;
        return Math.round(minutes * 60_000);
    }

    long remaining(long now) {
        return running() ? Math.max(0, endsAt - now) : remainingMs;
    }

    /** Settings may have changed since this state was saved: refresh a phase that hasn't begun. */
    void refreshDuration() {
        if (!started) remainingMs = durationMs(phase);
    }

    void toggle(long now) {
        if (running()) {
            remainingMs = remaining(now);
            status = PAUSED;
        } else {
            start(now);
        }
    }

    void skip(long now) {
        if (started) listener.onEnd(phase, durationMs(phase) - remaining(now), false, now);
        advance(false, false, now);
    }

    /** Completes the running phase if its deadline has passed. Returns the finished phase, or null. */
    String completeIfDue(long now) {
        if (!running() || now < endsAt) return null;
        String finished = phase;
        boolean onTime = now - endsAt <= GRACE_MS;
        listener.onEnd(finished, durationMs(finished), true, onTime ? now : endsAt);
        if (WORK.equals(finished) && cfg.breaks) worksDone++;
        advance(true, onTime, now);
        return finished;
    }

    private void start(long now) {
        endsAt = now + remainingMs;
        status = RUNNING;
        if (!started) {
            started = true;
            listener.onStart(phase, now);
        }
    }

    private void advance(boolean completed, boolean mayAutoStart, long now) {
        String next;
        if (WORK.equals(phase) && !cfg.breaks) {
            enter(WORK);
            return;
        }
        if (WORK.equals(phase)) {
            if (!completed) worksDone++;
            next = worksDone % Math.max(1, cfg.longEvery) == 0 ? LONG : SHORT;
        } else {
            next = WORK;
            if (LONG.equals(phase)) worksDone = 0;
        }
        boolean auto = WORK.equals(next) ? cfg.autoStartWork : cfg.autoStartBreaks;
        enter(next);
        if (completed && mayAutoStart && auto) start(now);
    }

    private void enter(String next) {
        phase = next;
        status = IDLE;
        started = false;
        remainingMs = durationMs(next);
    }
}
