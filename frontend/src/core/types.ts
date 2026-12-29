/**
 * The data every backend stores: Python (storage.py), Android (PomodoroDb.java) and the
 * browser (local.ts). Field names are the same everywhere, including in backup files.
 * Times are epoch seconds; days are local-time "YYYY-MM-DD".
 */

/** -1 low, 0 normal, 1 high. */
export type Priority = -1 | 0 | 1;

export interface Task {
  id: number;
  name: string;
  project: string | null;
  priority: Priority;
  due: string | null;
  /** Expected number of focus sessions. */
  estimate: number | null;
  createdAt: number;
  doneAt: number | null;
  /** "Not now": left out of suggestions until then. */
  snoozedUntil: number | null;
  /** Work logged on this task so far. Computed by the backend, never stored or saved. */
  spentSeconds: number;
}

/** Without an id this creates a task (name required); with one it changes only the given fields. */
export type TaskInput = Partial<Omit<Task, "spentSeconds" | "createdAt">>;

/** One stretch of focused work. Breaks and one-off timers are not logged. */
export interface Session {
  id: number;
  taskId: number | null;
  startedAt: number;
  /** Null while it is running. */
  endedAt: number | null;
  seconds: number;
  /** False if it was abandoned; its seconds still count. */
  completed: boolean;
}

/** Without an id this adds a session that wasn't timed. endedAt becomes startedAt + seconds. */
export type SessionInput = { id?: number } & Pick<Session, "taskId" | "startedAt" | "seconds" | "completed">;

export const BACKUP_VERSION = 1;

export interface Backup {
  app: "pixel-pomodoro";
  version: number;
  exportedAt: number;
  settings: Record<string, unknown>;
  tasks: Omit<Task, "spentSeconds">[];
  sessions: Session[];
}
