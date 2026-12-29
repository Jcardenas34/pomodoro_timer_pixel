/**
 * Typed access to the Python API (window.pywebview.api). NativeBackend
 * (native.ts) stands in on Android, and LocalBackend (local.ts) in a plain browser
 * (npm run dev from WSL, screenshots). Both load the bundled public/demo art.
 */

import { isNative, LocalBackend } from "./local";
import { NativeBackend } from "./native";
import type { Backup, Session, SessionInput, Task, TaskInput } from "./core/types";
import type { Preset } from "./presets";

export interface Settings {
  frameColor: string;
  frameWidth: number;
  workMinutes: number;
  shortMinutes: number;
  longMinutes: number;
  longEvery: number;
  /** Timers offered next to Focus. */
  presets: Preset[];
  /** Id of the selected preset; "focus" is the built-in one. */
  preset: string;
  autoStartBreaks: boolean;
  autoStartWork: boolean;
  sound: boolean;
  background: string;
  /** Id of the sprite asset walking around the scene. */
  sprite: string;
  /** Show the sprite's mustache; off swaps in its clean-shaven sheet. */
  mustache: boolean;
  /** Android: a morning notification asking what is on the user's mind. */
  reminderOn: boolean;
  /** "HH:MM", 24-hour local time. */
  reminderTime: string;
}

export type BackgroundEffect = "petals" | "jacaranda" | "leaves" | "snow" | "mist" | "fireflies" | "rain" | "lights";

export interface BackgroundMeta {
  groundTop: number;
  groundBottom: number;
  /** Legacy flag from before `effect`; same as effect: "petals". */
  petals?: boolean;
  effect?: BackgroundEffect;
  /** Scene pixel where the effect originates (mist: the top of the Jet d'Eau). */
  effectOrigin?: [number, number];
  /** Bulbs painted into the scene (effect "lights"): x, y, CSS color. */
  lights?: [number, number, string][];
}

export type Direction = "down" | "up" | "right";

/** Overworld sprite sheet: per-direction walk cycles; "right" is mirrored for left. */
export interface SpriteMeta {
  frameWidth: number;
  frameHeight: number;
  fps: number;
  walk: Record<Direction, number[]>;
  idle: Record<Direction, number>;
  hairstyle?: string;
  hat?: string;
  mustache?: boolean;
  /** Set on a variant sheet (e.g. clean-shaven): the id of the sprite it varies. */
  base?: string;
}

export interface Asset<M = BackgroundMeta | SpriteMeta> {
  id: string;
  kind: "background" | "sprite";
  name: string;
  meta: M;
  active: boolean;
  src: string;
}

export interface AppState {
  settings: Settings;
  assets: Asset[];
}

/** Everything the page asks of its host. Methods that change data resolve once it is on disk. */
export interface Backend {
  get_state(): Promise<AppState>;
  save_settings(values: Partial<Settings>): Promise<Settings>;

  /** All tasks, done ones included. */
  list_tasks(): Promise<Task[]>;
  save_task(task: TaskInput): Promise<Task>;
  /** The task's sessions stay in the history, without a task. */
  delete_task(id: number): Promise<void>;

  start_session(taskId: number | null): Promise<number>;
  end_session(id: number, seconds: number, completed: boolean): Promise<void>;
  /** Finished sessions that started in [since, until), oldest first. */
  list_sessions(since: number, until: number): Promise<Session[]>;
  save_session(session: SessionInput): Promise<Session>;
  delete_session(id: number): Promise<void>;

  export_backup(): Promise<Backup>;
  /** Replaces all settings, tasks and sessions, or rejects and changes nothing. */
  import_backup(backup: Backup): Promise<void>;
  /** Let the user save a text file where they choose; false if they cancelled. */
  save_file(name: string, mime: string, text: string): Promise<boolean>;

  /** Add a line to the on-device error log. */
  log_error(message: string): Promise<void>;
  get_log(): Promise<string>;

  toggle_fullscreen(): Promise<void>;
  quit(): Promise<void>;
}

declare global {
  interface Window {
    pywebview?: { api: Backend };
  }
}

/** Resolve the Python API once pywebview has injected it, or fall back to the in-page backend. */
export function connect(timeoutMs = 1500): Promise<Backend> {
  return new Promise((resolve) => {
    if (isNative()) return resolve(new NativeBackend()); // Android: no Python host
    if (window.pywebview?.api) return resolve(window.pywebview.api);
    const timer = setTimeout(() => resolve(new LocalBackend()), timeoutMs);
    window.addEventListener("pywebviewready", () => {
      clearTimeout(timer);
      resolve(window.pywebview!.api);
    });
  });
}
