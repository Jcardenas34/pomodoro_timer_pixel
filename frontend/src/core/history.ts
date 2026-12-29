import { addDays, dayOf, weekday } from "./days";
import type { Session, Task } from "./types";

export type Period = "day" | "week" | "month";

/** Local days in [from, to). */
export interface Range {
  from: string;
  to: string;
}

/** The day, Monday-to-Sunday week, or calendar month that contains `day`. */
export function rangeOf(period: Period, day: string): Range {
  if (period === "day") return { from: day, to: addDays(day, 1) };
  if (period === "week") {
    const from = addDays(day, -((weekday(day) + 6) % 7));
    return { from, to: addDays(from, 7) };
  }
  const from = `${day.slice(0, 7)}-01`;
  return { from, to: `${addDays(from, 31).slice(0, 7)}-01` };
}

/** Epoch seconds of local midnight at the start of `day`. */
export function startOf(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).getTime() / 1000;
}

/** The local day a session belongs to: the one it started on, even if it ran past midnight. */
export const dayOfSession = (s: Pick<Session, "startedAt">): string => dayOf(new Date(s.startedAt * 1000));

export interface TaskTotal {
  /** Null for time without a task. */
  id: number | null;
  name: string;
  seconds: number;
}

export interface ProjectTotal {
  name: string;
  seconds: number;
  tasks: TaskTotal[];
}

export interface Summary {
  seconds: number;
  projects: ProjectTotal[];
}

export const NO_PROJECT = "(no project)";
export const NO_TASK = "(no task)";

/** Time per project and per task within it, longest first. Projects differing only in case are one. */
export function summarize(sessions: Session[], tasks: Task[]): Summary {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const projects = new Map<string, ProjectTotal & { byTask: Map<number | null, TaskTotal> }>();
  let seconds = 0;
  for (const s of sessions) {
    const task = s.taskId === null ? undefined : byId.get(s.taskId);
    const name = task?.project ?? NO_PROJECT;
    const key = name.toLowerCase();
    let project = projects.get(key);
    if (!project) projects.set(key, (project = { name, seconds: 0, tasks: [], byTask: new Map() }));
    const id = task?.id ?? null;
    let total = project.byTask.get(id);
    if (!total) {
      total = { id, name: task?.name ?? NO_TASK, seconds: 0 };
      project.byTask.set(id, total);
      project.tasks.push(total);
    }
    total.seconds += s.seconds;
    project.seconds += s.seconds;
    seconds += s.seconds;
  }
  const longestFirst = (a: { seconds: number }, b: { seconds: number }) => b.seconds - a.seconds;
  const list = [...projects.values()].sort(longestFirst);
  return { seconds, projects: list.map(({ name, seconds, tasks }) => ({ name, seconds, tasks: tasks.sort(longestFirst) })) };
}

/** "1h 05m", "25m", or "<1m" for anything shorter that isn't zero. */
export function formatDuration(seconds: number): string {
  if (seconds > 0 && seconds < 60) return "<1m";
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}
