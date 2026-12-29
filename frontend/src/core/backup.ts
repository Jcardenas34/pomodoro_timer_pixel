import { isDay } from "./days";
import { BACKUP_VERSION, type Backup, type Session, type Task } from "./types";

type StoredTask = Omit<Task, "spentSeconds">;

function fail(message: string): never {
  throw new Error(message);
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
const isTime = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const isTimeOrNull = (v: unknown): v is number | null => v === null || isTime(v);

/** Returns only the known fields, or throws saying which one is wrong. `where` names the record in the error. */
export function checkTask(v: unknown, where = "Task"): StoredTask {
  if (!isObject(v)) fail(`${where} is not a task`);
  const { id, name, project, priority, due, estimate, createdAt, doneAt, snoozedUntil } = v;
  if (!isId(id)) fail(`${where}: bad id`);
  if (typeof name !== "string" || !name.trim()) fail(`${where}: the name is missing`);
  if (project !== null && (typeof project !== "string" || !project)) fail(`${where}: bad project`);
  if (priority !== -1 && priority !== 0 && priority !== 1) fail(`${where}: bad priority`);
  if (due !== null && !(typeof due === "string" && isDay(due))) fail(`${where}: bad due day`);
  if (estimate !== null && !isId(estimate)) fail(`${where}: bad estimate`);
  if (!isTime(createdAt)) fail(`${where}: bad createdAt`);
  if (!isTimeOrNull(doneAt)) fail(`${where}: bad doneAt`);
  if (!isTimeOrNull(snoozedUntil)) fail(`${where}: bad snoozedUntil`);
  return { id, name, project: project as string | null, priority, due, estimate, createdAt, doneAt, snoozedUntil };
}

export function checkSession(v: unknown, where = "Session"): Session {
  if (!isObject(v)) fail(`${where} is not a session`);
  const { id, taskId, startedAt, endedAt, seconds, completed } = v;
  if (!isId(id)) fail(`${where}: bad id`);
  if (taskId !== null && !isId(taskId)) fail(`${where}: bad taskId`);
  if (!isTime(startedAt)) fail(`${where}: bad startedAt`);
  if (!isTimeOrNull(endedAt)) fail(`${where}: bad endedAt`);
  if (!Number.isSafeInteger(seconds) || (seconds as number) < 0) fail(`${where}: bad seconds`);
  if (typeof completed !== "boolean") fail(`${where}: bad completed`);
  return { id, taskId, startedAt, endedAt, seconds: seconds as number, completed };
}

/** Checks everything before anything is replaced. storage.py and the Android store apply the same rules. */
export function checkBackup(v: unknown): Backup {
  if (!isObject(v) || v.app !== "pixel-pomodoro") fail("This is not a Pixel Pomodoro backup");
  const { version, exportedAt, settings } = v;
  if (!isId(version)) fail("The backup has no valid version");
  if (version > BACKUP_VERSION) fail("This backup is from a newer version of the app. Update the app first");
  if (!isTime(exportedAt)) fail("The backup has no valid date");
  if (!isObject(settings)) fail("The backup has no settings");
  if (!Array.isArray(v.tasks)) fail("The backup has no task list");
  if (!Array.isArray(v.sessions)) fail("The backup has no session list");
  const tasks = v.tasks.map((t, i) => checkTask(t, `Task ${i + 1}`));
  const sessions = v.sessions.map((s, i) => checkSession(s, `Session ${i + 1}`));
  const taskIds = new Set(tasks.map((t) => t.id));
  if (taskIds.size !== tasks.length) fail("Two tasks in the backup have the same id");
  if (new Set(sessions.map((s) => s.id)).size !== sessions.length) fail("Two sessions in the backup have the same id");
  const orphan = sessions.findIndex((s) => s.taskId !== null && !taskIds.has(s.taskId));
  if (orphan >= 0) fail(`Session ${orphan + 1} belongs to a task that is not in the backup`);
  return { app: "pixel-pomodoro", version, exportedAt, settings, tasks, sessions };
}

/** Reads a backup file, or throws an error fit to show the user. */
export function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    fail("This file is not a backup: it isn't valid JSON");
  }
  return checkBackup(data);
}
