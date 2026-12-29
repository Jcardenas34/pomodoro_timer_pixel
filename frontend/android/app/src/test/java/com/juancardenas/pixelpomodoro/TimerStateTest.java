package com.juancardenas.pixelpomodoro;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;

import org.junit.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Mirrors src/timer.test.ts, plus the rules that only apply while the app is closed. */
public class TimerStateTest {
    private static final long MIN = 60_000;

    private final TimerState.Config cfg = new TimerState.Config();
    private final List<String> events = new ArrayList<>();
    private long now = 1_000_000;

    private TimerState timer() {
        return new TimerState(cfg, new TimerState.Listener() {
            @Override
            public void onStart(String phase, long at) {
                events.add("start " + phase);
            }

            @Override
            public void onEnd(String phase, long elapsedMs, boolean completed, long endedAt) {
                events.add((completed ? "complete " : "abort ") + phase + " " + elapsedMs + " @" + (endedAt - 1_000_000));
            }
        });
    }

    private void advance(TimerState t, long ms) {
        now += ms;
        t.completeIfDue(now);
    }

    @Test
    public void keepsRemainingTimeAcrossPauseAndResume() {
        TimerState t = timer();
        assertEquals(25 * MIN, t.remaining(now));
        t.toggle(now);
        advance(t, 10_000);
        t.toggle(now);
        assertEquals(TimerState.PAUSED, t.status);
        advance(t, 500_000);
        assertEquals(25 * MIN - 10_000, t.remaining(now));
        t.toggle(now);
        advance(t, 5_000);
        assertEquals(25 * MIN - 15_000, t.remaining(now));
        assertEquals(Arrays.asList("start work"), events);
    }

    @Test
    public void completesWorkAutoStartsTheBreakThenWaits() {
        TimerState t = timer();
        t.toggle(now);
        advance(t, 25 * MIN);
        assertEquals(TimerState.SHORT, t.phase);
        assertEquals(TimerState.RUNNING, t.status);
        advance(t, 5 * MIN);
        assertEquals(TimerState.WORK, t.phase);
        assertEquals(TimerState.IDLE, t.status);
        assertEquals("complete work " + 25 * MIN + " @" + 25 * MIN, events.get(1));
    }

    @Test
    public void takesALongBreakAfterEveryFourthWorkPhase() {
        cfg.autoStartWork = true;
        TimerState t = timer();
        t.toggle(now);
        List<String> phases = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            phases.add(t.phase);
            advance(t, t.remaining(now));
        }
        assertEquals(Arrays.asList("work", "short", "work", "short", "work", "short", "work", "long", "work"), phases);
        assertEquals(1, t.worksDone);
    }

    @Test
    public void skipLogsElapsedTimeAndDoesNotAutoStart() {
        TimerState t = timer();
        t.toggle(now);
        advance(t, 90_000);
        t.skip(now);
        assertEquals(TimerState.SHORT, t.phase);
        assertEquals(TimerState.IDLE, t.status);
        assertEquals("abort work 90000 @90000", events.get(1));
        for (int i = 0; i < 6; i++) t.skip(now); // short, work, short, work, short, work
        assertEquals(TimerState.LONG, t.phase);
        assertEquals(2, events.size()); // phases that never started aren't logged
    }

    @Test
    public void newDurationsApplyOnlyBeforeThePhaseStarts() {
        TimerState t = timer();
        cfg.workMinutes = 50;
        t.refreshDuration();
        assertEquals(50 * MIN, t.remaining(now));
        t.toggle(now);
        t.toggle(now);
        cfg.workMinutes = 10;
        t.refreshDuration();
        assertEquals(50 * MIN, t.remaining(now));
    }

    @Test
    public void nothingCompletesBeforeTheDeadlineOrWhilePaused() {
        TimerState t = timer();
        t.toggle(now);
        assertNull(t.completeIfDue(now + 25 * MIN - 1));
        t.toggle(now + MIN);
        assertNull(t.completeIfDue(now + 100 * MIN));
    }

    @Test
    public void aMissedDeadlineCompletesOnePhaseAndWaits() {
        cfg.autoStartWork = true;
        TimerState t = timer();
        t.toggle(now);
        advance(t, 10 * 60 * MIN); // phone was off overnight
        assertEquals(TimerState.SHORT, t.phase);
        assertFalse(t.running());
        // Logged as ending at its deadline, not when the phone came back.
        assertEquals(Arrays.asList("start work", "complete work " + 25 * MIN + " @" + 25 * MIN), events);
    }

    @Test
    public void aOneOffTimerResetsWithoutABreak() {
        cfg.workMinutes = 7;
        cfg.breaks = false;
        TimerState t = timer();
        t.toggle(now);
        advance(t, 7 * MIN);
        assertEquals(TimerState.WORK, t.phase);
        assertEquals(TimerState.IDLE, t.status);
        assertEquals(7 * MIN, t.remaining(now));
        t.skip(now);
        assertEquals(TimerState.WORK, t.phase);
        assertEquals(0, t.worksDone);
    }
}
