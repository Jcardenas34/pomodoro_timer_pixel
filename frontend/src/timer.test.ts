import { describe, expect, it } from "vitest";
import { activePreset } from "./presets";
import { PomodoroTimer, TOGGLE_LABEL, type TimerConfig, type TimerEvent } from "./timer";

const cfg: TimerConfig = {
  workMinutes: 25,
  shortMinutes: 5,
  longMinutes: 15,
  longEvery: 4,
  autoStartBreaks: true,
  autoStartWork: false,
  breaks: true,
};

function setup(overrides: Partial<TimerConfig> = {}) {
  let t = 0;
  const timer = new PomodoroTimer({ ...cfg, ...overrides }, () => t);
  const events: TimerEvent[] = [];
  timer.on((e) => events.push(e));
  const advance = (ms: number) => {
    t += ms;
    timer.tick();
  };
  return { timer, events, advance };
}

describe("PomodoroTimer", () => {
  it("counts down from the work duration", () => {
    const { timer, advance } = setup();
    expect(timer.remainingMs()).toBe(25 * 60_000);
    timer.start();
    advance(60_000);
    expect(timer.remainingMs()).toBe(24 * 60_000);
  });

  it("keeps remaining time across pause and resume", () => {
    const { timer, advance } = setup();
    timer.start();
    advance(10_000);
    timer.pause();
    advance(500_000); // time passes while paused
    expect(timer.remainingMs()).toBe(25 * 60_000 - 10_000);
    timer.start();
    advance(5_000);
    expect(timer.remainingMs()).toBe(25 * 60_000 - 15_000);
  });

  it("completes work, auto-starts the short break, waits before next work", () => {
    const { timer, events, advance } = setup();
    timer.start();
    advance(25 * 60_000);
    expect(events.map((e) => e.type)).toEqual(["start", "complete", "start"]);
    expect(timer.phase).toBe("short");
    expect(timer.status).toBe("running");
    advance(5 * 60_000);
    expect(timer.phase).toBe("work");
    expect(timer.status).toBe("idle");
  });

  it("takes a long break after every 4th work phase, then restarts the cycle", () => {
    const { timer, advance } = setup({ autoStartWork: true });
    const phases: string[] = [];
    timer.on((e) => e.type === "start" && phases.push(e.phase));
    timer.start();
    for (let i = 0; i < 8; i++) advance(timer.durationMs());
    expect(phases).toEqual(["work", "short", "work", "short", "work", "short", "work", "long", "work"]);
  });

  it("reports elapsed time when a started phase is reset", () => {
    const { timer, events, advance } = setup();
    timer.start();
    advance(90_000);
    timer.reset();
    expect(events.at(-1)).toEqual({ type: "abort", phase: "work", elapsedMs: 90_000 });
    expect(timer.status).toBe("idle");
    expect(timer.remainingMs()).toBe(25 * 60_000);
  });

  it("skip moves to the break without auto-starting it", () => {
    const { timer } = setup();
    timer.skip();
    expect(timer.phase).toBe("short");
    expect(timer.status).toBe("idle");
  });

  it("applies new durations only before the phase starts", () => {
    const { timer, advance } = setup();
    timer.configure({ ...cfg, workMinutes: 50 });
    expect(timer.remainingMs()).toBe(50 * 60_000);
    timer.start();
    advance(1_000);
    timer.configure({ ...cfg, workMinutes: 10 });
    expect(timer.remainingMs()).toBe(50 * 60_000 - 1_000);
  });

  it("continues from a snapshot without repeating events", () => {
    const a = setup();
    a.timer.start();
    a.advance(60_000);
    const saved = JSON.parse(JSON.stringify(a.timer.snapshot()));
    let t = 60_000 + 30_000; // 30 s pass before the app is back
    const events: TimerEvent[] = [];
    const b = new PomodoroTimer(cfg, () => t);
    b.on((e) => events.push(e));
    b.restore(saved);
    expect(b.status).toBe("running");
    expect(b.remainingMs()).toBe(25 * 60_000 - 90_000);
    expect(events).toEqual([]);
    t = 25 * 60_000;
    b.tick();
    expect(events.map((e) => e.type)).toEqual(["complete", "start"]);
    expect(b.worksDone).toBe(1);
  });

  it("restores a paused phase, but gives an unstarted one the current duration", () => {
    const { timer, advance } = setup();
    timer.start();
    advance(10_000);
    timer.pause();
    const later = new PomodoroTimer({ ...cfg, workMinutes: 50 }, () => 0);
    later.restore(timer.snapshot());
    expect(later.remainingMs()).toBe(25 * 60_000 - 10_000);
    timer.reset();
    later.restore(timer.snapshot());
    expect(later.remainingMs()).toBe(50 * 60_000);
  });

  it("reports every change once it has settled, but not the passing of time", () => {
    const { timer, advance } = setup();
    const seen: string[] = [];
    timer.onChange = () => seen.push(`${timer.phase} ${timer.status}`);
    timer.start();
    advance(1_000);
    timer.pause();
    timer.skip();
    timer.configure(cfg);
    expect(seen).toEqual(["work running", "work paused", "short idle", "short idle"]);
  });
});

describe("presets", () => {
  const coffee = { ...cfg, workMinutes: 7, breaks: false };

  it("a one-off timer resets when done, without a break or a place in the cycle", () => {
    const { timer, events, advance } = setup(coffee);
    timer.start();
    advance(7 * 60_000);
    expect(events.map((e) => e.type)).toEqual(["start", "complete"]);
    expect(timer.snapshot()).toMatchObject({ phase: "work", status: "idle", worksDone: 0, remainingMs: 7 * 60_000 });
    timer.skip();
    expect(timer.snapshot()).toMatchObject({ phase: "work", status: "idle", worksDone: 0 });
  });

  it("switching mid-phase reports the time spent on the old timer", () => {
    const { timer, events, advance } = setup();
    timer.start();
    advance(10 * 60_000);
    timer.select(coffee);
    expect(events.at(-1)).toEqual({ type: "abort", phase: "work", elapsedMs: 10 * 60_000 });
    expect(timer.status).toBe("idle");
    expect(timer.remainingMs()).toBe(7 * 60_000);
  });

  it("switching during a break leaves the break and keeps the cycle", () => {
    const { timer, advance } = setup();
    timer.start();
    advance(25 * 60_000);
    expect(timer.phase).toBe("short");
    timer.select(coffee);
    expect(timer.snapshot()).toMatchObject({ phase: "work", status: "idle", worksDone: 1 });
  });

  it("falls back to Focus when the selected preset is gone", () => {
    const s = { workMinutes: 25, presets: [{ id: "tea", name: "Tea", minutes: 3, breaks: false }], preset: "tea" };
    expect(activePreset(s).minutes).toBe(3);
    expect(activePreset({ ...s, presets: [] })).toMatchObject({ id: "focus", minutes: 25, breaks: true });
  });
});

describe("TOGGLE_LABEL", () => {
  it("says what toggle() will do next", () => {
    const { timer } = setup();
    expect(TOGGLE_LABEL[timer.status]).toBe("Start");
    timer.toggle();
    expect(TOGGLE_LABEL[timer.status]).toBe("Pause");
    timer.toggle();
    expect(TOGGLE_LABEL[timer.status]).toBe("Resume");
  });
});
