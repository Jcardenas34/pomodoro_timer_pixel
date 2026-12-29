import { beforeEach, describe, expect, it, vi } from "vitest";

// Hoisted, because vi.mock factories run before the rest of this file.
const { listeners, native } = vi.hoisted(() => {
  const listeners: Record<string, (arg?: unknown) => void> = {};
  const native = {
    load: vi.fn(),
    save: vi.fn(async (_state: Record<string, unknown>) => {}),
    refresh: vi.fn(async () => {}),
    addListener: async (event: string, fn: (arg?: unknown) => void) => void (listeners[event] = fn),
  };
  return { listeners, native };
});
vi.mock("@capacitor/core", () => ({ registerPlugin: () => native, Capacitor: { isNativePlatform: () => true } }));
vi.mock("@capacitor/app", () => ({
  App: { addListener: async (event: string, fn: () => void) => void (listeners[event] = fn), minimizeApp: vi.fn() },
}));
vi.mock("@capacitor/preferences", () => ({ Preferences: {} }));
vi.mock("@capacitor/local-notifications", () => ({ LocalNotifications: { requestPermissions: async () => ({}) } }));
vi.mock("@capacitor-community/keep-awake", () => ({ KeepAwake: {} }));

import { AndroidShell, type SessionInfo } from "./android";
import { PomodoroTimer } from "./timer";

const cfg = {
  workMinutes: 25, shortMinutes: 5, longMinutes: 15, longEvery: 4, autoStartBreaks: true, autoStartWork: false,
  breaks: true,
};
const idle = {
  rev: 0, phase: "work", status: "idle", worksDone: 0, started: false, endsAt: 0, remainingMs: 1_500_000,
  sessionId: null, taskId: null, task: "",
};
const settle = () => new Promise((r) => setTimeout(r));

async function setup() {
  const timer = new PomodoroTimer(cfg, () => 1_000);
  let session: SessionInfo = { sessionId: null, taskId: null, task: "" };
  const shell = (await AndroidShell.setup({
    timer,
    getSession: () => session,
    setSession: (s) => (session = s),
    closePanel: () => false,
  }))!;
  return { timer, shell, session: () => session };
}

describe("AndroidShell", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    native.load.mockResolvedValue(idle);
  });

  it("picks up a phase that was started while the app was closed", async () => {
    native.load.mockResolvedValue({
      ...idle, rev: 3, status: "running", started: true, endsAt: 61_000, sessionId: 7, taskId: 4, task: "Write",
    });
    const { timer, shell, session } = await setup();
    expect(timer.status).toBe("running");
    expect(timer.remainingMs()).toBe(60_000);
    expect(session()).toEqual({ sessionId: 7, taskId: 4, task: "Write" });
    expect(shell.mayTick).toBe(true);
    timer.pause();
    await settle();
    expect(native.save).toHaveBeenCalledTimes(1);
    expect(native.save.mock.calls[0][0]).toMatchObject({ rev: 3, status: "paused", sessionId: 7, taskId: 4, task: "Write" });
  });

  it("stops ticking and doesn't save when hidden, then adopts the native state", async () => {
    const { timer, shell } = await setup();
    listeners.pause();
    expect(shell.mayTick).toBe(false);
    await settle();
    expect(native.save).not.toHaveBeenCalled();
    native.load.mockResolvedValue({ ...idle, rev: 1, phase: "short" });
    listeners.resume();
    expect(shell.mayTick).toBe(false); // not until the state has loaded
    await settle();
    expect(shell.mayTick).toBe(true);
    expect(timer.phase).toBe("short");
  });

  it("stays out of the way if hidden again while loading", async () => {
    const { shell } = await setup();
    listeners.pause();
    listeners.resume();
    listeners.pause();
    await settle();
    expect(shell.mayTick).toBe(false);
  });

  it("follows widget taps and ignores older states", async () => {
    const { timer } = await setup();
    listeners.timerChanged({ ...idle, rev: 2, status: "running", started: true, endsAt: 31_000 });
    expect(timer.remainingMs()).toBe(30_000);
    listeners.timerChanged({ ...idle, rev: 1 });
    expect(timer.status).toBe("running");
  });
});
