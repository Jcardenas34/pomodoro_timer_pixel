import type { Backend } from "./bridge";
import type { Guard } from "./errors";

type SessionApi = Pick<Backend, "start_session" | "end_session" | "save_session">;

/**
 * The work session being timed. Calls run strictly one after another, so ending a session
 * that is still being created waits for its id instead of losing it.
 */
export class SessionLog {
  id: number | null = null;
  /** Null if the session was started by the widget or before an app restart. */
  private startedAt: number | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private api: SessionApi,
    private guard: Guard,
    /** The id changed, which is after the timer's own state was saved. */
    private onIdChange: () => void = () => {},
  ) {}

  /** Carry on with a session that native code started or kept running. */
  adopt(id: number | null): void {
    if (id !== this.id) this.startedAt = null;
    this.id = id;
  }

  /** Resolves once everything asked for so far has been written. */
  settled(): Promise<unknown> {
    return this.queue;
  }

  private then(step: () => Promise<void>): void {
    this.queue = this.queue.then(step);
  }

  start(taskId: number | null): void {
    this.startedAt = Date.now() / 1000;
    this.then(async () => {
      this.id = (await this.guard("log this session", () => this.api.start_session(taskId))) ?? null;
      this.onIdChange();
    });
  }

  end(elapsedMs: number, completed: boolean): void {
    this.then(async () => {
      const id = this.id;
      if (id === null) return; // breaks and one-off timers aren't logged
      this.id = null;
      this.onIdChange();
      await this.guard("log this session", () => this.api.end_session(id, Math.round(elapsedMs / 1000), completed));
    });
  }

  /** The user picked another task mid-session: all of it now counts for that one. */
  reassign(taskId: number | null, elapsedMs: number): void {
    this.then(async () => {
      const id = this.id;
      if (id === null) return;
      const seconds = Math.round(elapsedMs / 1000);
      const startedAt = this.startedAt ?? Date.now() / 1000 - seconds; // the best guess
      await this.guard("move this session", () => this.api.save_session({ id, taskId, startedAt, seconds, completed: false }));
    });
  }
}
