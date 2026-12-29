/**
 * Android-only behavior (Capacitor): keep the screen on while the timer runs, share
 * the timer with native code, and route the system back button. Everything here is a
 * no-op in the browser and in pywebview.
 *
 * The page runs the timer while the app is on screen and saves every change. While it
 * is hidden or closed, TimerController.java takes over: home screen widget buttons,
 * phase ends and their chime notification. Coming back, the page adopts that state.
 */

import { KeepAwake } from "@capacitor-community/keep-awake";
import { App } from "@capacitor/app";
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";

import { isNative } from "./local";
import type { PomodoroTimer, TimerSnapshot } from "./timer";

/** What isn't part of the timer itself but has to travel with it. */
export interface SessionInfo {
  sessionId: number | null;
  taskId: number | null;
  /** The task's name, for the widget and notifications. */
  task: string;
}

type SharedState = TimerSnapshot & SessionInfo & { rev: number };

interface TimerPlugin {
  load(): Promise<SharedState>;
  save(state: SharedState): Promise<void>;
  refresh(): Promise<void>;
  addListener(event: "timerChanged", fn: (state: SharedState) => void): Promise<PluginListenerHandle>;
}

const NativeTimer = registerPlugin<TimerPlugin>("PomodoroTimer");

export interface AndroidHooks {
  timer: PomodoroTimer;
  getSession: () => SessionInfo;
  setSession: (s: SessionInfo) => void;
  /** Close an open panel; returns false if none was open. */
  closePanel: () => boolean;
  /** Back on screen: the widget or quick capture may have changed things meanwhile. */
  onResume?: () => void;
}

export class AndroidShell {
  private awake = false;
  private rev = 0; // native change count this page has seen; older saves are ignored
  private saveQueued = false;
  private hidden = false;
  private inCharge = false;

  private constructor(private hooks: AndroidHooks) {}

  static async setup(hooks: AndroidHooks): Promise<AndroidShell | null> {
    if (!isNative()) return null;
    const shell = new AndroidShell(hooks);
    await App.addListener("pause", () => {
      shell.hidden = true;
      shell.inCharge = false;
    });
    await App.addListener("resume", () => {
      shell.hidden = false;
      void shell.takeOver();
      hooks.onResume?.();
    });
    await App.addListener("backButton", () => {
      if (!hooks.closePanel()) void App.minimizeApp();
    });
    await NativeTimer.addListener("timerChanged", (state) => shell.adopt(state));
    await shell.takeOver();
    hooks.timer.onChange = () => shell.save();
    // Not awaited: the scene shouldn't wait for the user to answer the prompt.
    void LocalNotifications.requestPermissions().catch((err) => console.warn("notifications unavailable", err));
    return shell;
  }

  /** False while native code runs the timer; the page must not complete phases then. */
  get mayTick(): boolean {
    return this.inCharge;
  }

  /** Call every frame: holds a wake lock only while the timer is running. */
  sync(): void {
    const running = this.hooks.timer.status === "running";
    if (running === this.awake) return;
    this.awake = running;
    void (running ? KeepAwake.keepAwake() : KeepAwake.allowSleep()).catch(() => {});
  }

  /** Save right now, and wait until it is stored: for just before the page reloads. */
  async flush(): Promise<void> {
    await NativeTimer.save(this.state());
  }

  private state(): SharedState {
    return { ...this.hooks.timer.snapshot(), ...this.hooks.getSession(), rev: this.rev };
  }

  /** Save the timer for native code. Several changes in one go are written once, when they settle. */
  save(): void {
    if (this.saveQueued) return;
    this.saveQueued = true;
    queueMicrotask(() => {
      this.saveQueued = false;
      void NativeTimer.save(this.state()).catch((err) => console.warn("could not save the timer", err));
    });
  }

  /** Redraw the widget and reschedule the reminder after a setting or task has been stored. */
  refreshWidget(): void {
    void NativeTimer.refresh().catch(() => {});
  }

  private async takeOver(): Promise<void> {
    try {
      this.adopt(await NativeTimer.load());
    } catch (err) {
      console.warn("could not load the timer", err);
    }
    this.inCharge = !this.hidden; // it may have been hidden again while loading
  }

  private adopt(state: SharedState): void {
    if (state.rev < this.rev) return;
    this.rev = state.rev;
    this.hooks.timer.restore(state);
    this.hooks.setSession({ sessionId: state.sessionId ?? null, taskId: state.taskId ?? null, task: state.task ?? "" });
  }
}
