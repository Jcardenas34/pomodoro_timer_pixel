/**
 * Backend that lives entirely in the page: the browser fallback when there is neither a
 * Python nor an Android host. Behaves like backend/pomodoro/storage.py.
 */

import { Capacitor } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";

import type { AppState, Asset, Backend, Settings } from "./bridge";
import { checkBackup, checkSession, checkTask } from "./core/backup";
import { BACKUP_VERSION, type Backup, type Session, type SessionInput, type Task, type TaskInput } from "./core/types";

export const DEFAULT_SETTINGS: Settings = {
  frameColor: "#000000",
  frameWidth: 6,
  workMinutes: 25,
  shortMinutes: 5,
  longMinutes: 15,
  longEvery: 4,
  presets: [
    { id: "work", name: "Work", minutes: 30, breaks: true },
    { id: "coffee", name: "Coffee", minutes: 7, breaks: false },
  ],
  preset: "focus",
  autoStartBreaks: true,
  autoStartWork: false,
  sound: true,
  background: "builtin:fuji",
  sprite: "builtin:juan-sidepart",
  mustache: true,
  reminderOn: false,
  reminderTime: "08:30",
};

/** Async key/value store. Preferences on Android survives WebView storage eviction. */
export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export const browserKV: KV = {
  async get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  async set(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* storage unavailable: data just won't persist */
    }
  },
};

export const nativeKV: KV = {
  async get(key) {
    return (await Preferences.get({ key })).value;
  },
  async set(key, value) {
    await Preferences.set({ key, value });
  },
};

export const isNative = (): boolean => Capacitor.isNativePlatform();

/** Stored settings over the defaults, so settings added in an update have a value. */
export async function readSettings(kv: KV): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...(await readJson<Partial<Settings>>(kv, "settings", {})) };
}

/** Merge known keys into the stored settings. Callers must not run two at once. */
export async function writeSettings(kv: KV, values: Partial<Settings>): Promise<Settings> {
  const known = Object.fromEntries(Object.entries(values).filter(([k]) => k in DEFAULT_SETTINGS));
  const merged = { ...(await readSettings(kv)), ...known };
  await kv.set("settings", JSON.stringify(merged));
  return merged;
}

async function readJson<T>(kv: KV, key: string, fallback: T): Promise<T> {
  const raw = await kv.get(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** The art bundled with the page; empty if it isn't there. */
export async function loadAssets(): Promise<Asset[]> {
  try {
    const res = await fetch("demo/manifest.json");
    if (res.ok) return await res.json();
  } catch {
    /* no bundled art: scene stays blank */
  }
  return [];
}

/** Runs jobs one after another, so a read-change-write can't lose another one's change. */
export class Queue {
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(job: () => Promise<T>): Promise<T> {
    const result = this.tail.then(job);
    this.tail = result.catch(() => {}); // a failed job must not block the next one
    return result;
  }
}

type StoredTask = Omit<Task, "spentSeconds">;

/** Tasks and sessions share one key, so they are always written together. */
interface Data {
  tasks: StoredTask[];
  sessions: Session[];
}

/** A session as version 1 stored it, under the key "sessions", with the task as plain text. */
interface LegacySession extends Omit<Session, "taskId"> {
  task: string | null;
  phase: string;
}

/** Old labels become finished tasks: they were never a to-do list, so they shouldn't be suggested. */
function fromLegacy(old: LegacySession[]): Data {
  const tasks = new Map<string, StoredTask>();
  const sessions: Session[] = [];
  for (const { id, task, phase, startedAt, endedAt, seconds, completed } of old) {
    if (phase !== "work") continue;
    const name = task?.trim();
    let t = name ? tasks.get(name) : undefined;
    if (name && !t) {
      t = {
        id: tasks.size + 1, name, project: null, priority: 0, due: null, estimate: null,
        createdAt: startedAt, doneAt: startedAt, snoozedUntil: null,
      };
      tasks.set(name, t);
    }
    if (t) {
      t.createdAt = Math.min(t.createdAt, startedAt);
      t.doneAt = Math.max(t.doneAt ?? 0, endedAt ?? startedAt);
    }
    sessions.push({ id, taskId: t?.id ?? null, startedAt, endedAt, seconds, completed });
  }
  return { tasks: [...tasks.values()], sessions };
}

const nextId = (rows: { id: number }[]): number => rows.reduce((max, r) => Math.max(max, r.id), 0) + 1;
const LOG_LINES = 500;

export class LocalBackend implements Backend {
  private queue = new Queue();

  constructor(
    private kv: KV = browserKV,
    private now: () => number = () => Date.now() / 1000,
  ) {}

  private async load(): Promise<Data> {
    const data = await readJson<Data | null>(this.kv, "data", null);
    return data ?? fromLegacy(await readJson<LegacySession[]>(this.kv, "sessions", []));
  }

  /** Everything goes through the queue. `job` may change `data`, which is then saved. */
  private change<T>(job: (data: Data) => T): Promise<T> {
    return this.queue.run(async () => {
      const data = await this.load();
      const result = job(data);
      await this.kv.set("data", JSON.stringify(data));
      return result;
    });
  }

  private view<T>(job: (data: Data) => T): Promise<T> {
    return this.queue.run(async () => job(await this.load()));
  }

  async get_state(): Promise<AppState> {
    const [settings, assets] = await Promise.all([this.queue.run(() => readSettings(this.kv)), loadAssets()]);
    return { settings, assets };
  }

  save_settings(values: Partial<Settings>): Promise<Settings> {
    return this.queue.run(() => writeSettings(this.kv, values));
  }

  list_tasks(): Promise<Task[]> {
    return this.view((data) => data.tasks.map((t) => withSpent(t, data)));
  }

  save_task(input: TaskInput): Promise<Task> {
    return this.change((data) => {
      const index = data.tasks.findIndex((t) => t.id === input.id);
      if (input.id !== undefined && index < 0) throw new Error(`No task with id ${input.id}`);
      const blank = {
        id: nextId(data.tasks), name: "", project: null, priority: 0, due: null, estimate: null,
        createdAt: this.now(), doneAt: null, snoozedUntil: null,
      };
      const base: Record<string, unknown> = { ...(index < 0 ? blank : data.tasks[index]) };
      for (const key of ["name", "project", "priority", "due", "estimate", "doneAt", "snoozedUntil"] as const) {
        if (input[key] !== undefined) base[key] = input[key];
      }
      if (typeof base.name === "string") base.name = base.name.trim();
      if (typeof base.project === "string") base.project = base.project.trim() || null;
      const task = checkTask(base);
      if (index < 0) data.tasks.push(task);
      else data.tasks[index] = task;
      return withSpent(task, data);
    });
  }

  delete_task(id: number): Promise<void> {
    return this.change((data) => {
      data.tasks = data.tasks.filter((t) => t.id !== id);
      for (const s of data.sessions) if (s.taskId === id) s.taskId = null;
    });
  }

  start_session(taskId: number | null): Promise<number> {
    return this.change((data) => {
      const id = nextId(data.sessions);
      // The task may just have been deleted; that must not lose the session.
      const known = data.tasks.some((t) => t.id === taskId) ? taskId : null;
      data.sessions.push({ id, taskId: known, startedAt: this.now(), endedAt: null, seconds: 0, completed: false });
      return id;
    });
  }

  end_session(id: number, seconds: number, completed: boolean): Promise<void> {
    return this.change((data) => {
      const s = data.sessions.find((x) => x.id === id);
      if (s) Object.assign(s, { endedAt: this.now(), seconds: Math.max(0, Math.round(seconds)), completed });
    });
  }

  list_sessions(since: number, until: number): Promise<Session[]> {
    return this.view((data) =>
      data.sessions
        .filter((s) => s.endedAt !== null && s.startedAt >= since && s.startedAt < until)
        .sort((a, b) => a.startedAt - b.startedAt || a.id - b.id),
    );
  }

  save_session({ id, taskId, startedAt, seconds, completed }: SessionInput): Promise<Session> {
    return this.change((data) => {
      const index = data.sessions.findIndex((s) => s.id === id);
      if (id !== undefined && index < 0) throw new Error(`No session with id ${id}`);
      if (taskId !== null && !data.tasks.some((t) => t.id === taskId)) throw new Error(`No task with id ${taskId}`);
      const whole = Math.round(seconds);
      const session = checkSession({
        id: id ?? nextId(data.sessions), taskId, startedAt, endedAt: startedAt + whole, seconds: whole, completed,
      });
      if (index < 0) data.sessions.push(session);
      else data.sessions[index] = session;
      return session;
    });
  }

  delete_session(id: number): Promise<void> {
    return this.change((data) => {
      data.sessions = data.sessions.filter((s) => s.id !== id);
    });
  }

  export_backup(): Promise<Backup> {
    return this.queue.run(async () => {
      const { tasks, sessions } = await this.load();
      const settings = { ...(await readSettings(this.kv)) };
      return { app: "pixel-pomodoro", version: BACKUP_VERSION, exportedAt: this.now(), settings, tasks, sessions };
    });
  }

  async import_backup(backup: Backup): Promise<void> {
    const { settings, tasks, sessions } = checkBackup(backup);
    await this.queue.run(async () => {
      const known = Object.fromEntries(Object.entries(settings).filter(([k]) => k in DEFAULT_SETTINGS));
      await this.kv.set("data", JSON.stringify({ tasks, sessions }));
      await this.kv.set("settings", JSON.stringify(known));
    });
  }

  /** A browser download: there is no telling whether the user cancelled it. */
  async save_file(name: string, mime: string, text: string): Promise<boolean> {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: mime }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    return true;
  }

  log_error(message: string): Promise<void> {
    return this.queue.run(async () => {
      const lines = await readJson<string[]>(this.kv, "log", []);
      lines.push(`${new Date(this.now() * 1000).toISOString()} ${message}`);
      await this.kv.set("log", JSON.stringify(lines.slice(-LOG_LINES)));
    });
  }

  get_log(): Promise<string> {
    return this.queue.run(async () => (await readJson<string[]>(this.kv, "log", [])).join("\n"));
  }

  async toggle_fullscreen(): Promise<void> {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }

  async quit(): Promise<void> {
    /* a page can't close its own tab */
  }
}

function withSpent(task: StoredTask, data: Data): Task {
  const spentSeconds = data.sessions.reduce((sum, s) => sum + (s.taskId === task.id ? s.seconds : 0), 0);
  return { ...task, spentSeconds };
}
