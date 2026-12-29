/**
 * Backend on Android. Tasks and sessions live in a SQLite database owned by native code
 * (PomodoroDb.java), which the widget and quick capture use while the page is closed.
 * Settings stay in the preferences file, where native code reads them too.
 */

import { App } from "@capacitor/app";
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";

import type { AppState, Backend, Settings } from "./bridge";
import { checkBackup } from "./core/backup";
import type { Backup, Session, SessionInput, Task, TaskInput } from "./core/types";
import { isNative, loadAssets, nativeKV, Queue, readSettings, writeSettings, type KV } from "./local";

interface StorePlugin {
  /** Runs the Backend method of that name. Native code answers every call with a value, null for void. */
  call(options: { method: string; args: unknown[] }): Promise<{ value: unknown }>;
  save_file(options: { name: string; mime: string; text: string }): Promise<{ saved: boolean }>;
  addListener(event: "tasksChanged", fn: () => void): Promise<PluginListenerHandle>;
}

const Store = registerPlugin<StorePlugin>("PomodoroStore");

/** Calls `fn` when a task was changed outside the page, such as by quick capture. */
export function onTasksChanged(fn: () => void): void {
  if (isNative()) void Store.addListener("tasksChanged", fn);
}

async function call<T>(method: keyof Backend, ...args: unknown[]): Promise<T> {
  return (await Store.call({ method, args })).value as T;
}

export class NativeBackend implements Backend {
  private settings = new Queue();

  constructor(private kv: KV = nativeKV) {}

  async get_state(): Promise<AppState> {
    const [settings, assets] = await Promise.all([this.settings.run(() => readSettings(this.kv)), loadAssets()]);
    return { settings, assets };
  }

  save_settings(values: Partial<Settings>): Promise<Settings> {
    return this.settings.run(() => writeSettings(this.kv, values));
  }

  list_tasks(): Promise<Task[]> {
    return call("list_tasks");
  }

  save_task(task: TaskInput): Promise<Task> {
    return call("save_task", task);
  }

  delete_task(id: number): Promise<void> {
    return call("delete_task", id);
  }

  start_session(taskId: number | null): Promise<number> {
    return call("start_session", taskId);
  }

  end_session(id: number, seconds: number, completed: boolean): Promise<void> {
    return call("end_session", id, Math.round(seconds), completed);
  }

  list_sessions(since: number, until: number): Promise<Session[]> {
    return call("list_sessions", since, until);
  }

  save_session(session: SessionInput): Promise<Session> {
    return call("save_session", session);
  }

  delete_session(id: number): Promise<void> {
    return call("delete_session", id);
  }

  /** Queued with the settings writes, because the backup contains the settings. */
  export_backup(): Promise<Backup> {
    return this.settings.run(() => call<Backup>("export_backup"));
  }

  async import_backup(backup: Backup): Promise<void> {
    const checked = checkBackup(backup);
    await this.settings.run(() => call<void>("import_backup", checked));
  }

  async save_file(name: string, mime: string, text: string): Promise<boolean> {
    return (await Store.save_file({ name, mime, text })).saved;
  }

  log_error(message: string): Promise<void> {
    return call("log_error", message);
  }

  get_log(): Promise<string> {
    return call("get_log");
  }

  async toggle_fullscreen(): Promise<void> {
    /* always immersive full screen (MainActivity) */
  }

  quit(): Promise<void> {
    return App.exitApp();
  }
}
