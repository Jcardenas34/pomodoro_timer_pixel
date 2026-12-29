import { daysBetween } from "./days";
import type { Task } from "./types";

export interface SuggestContext {
  today: string;
  /** Epoch seconds. */
  now: number;
  /** Time the user has, in minutes; null if they didn't say. */
  availableMinutes: number | null;
  /** Length of one focus session, for turning estimates into minutes. */
  focusMinutes: number;
}

export interface Suggestion {
  task: Task;
  /** Why this one, e.g. "Due tomorrow, fits your 30 minutes". */
  reason: string;
}

/** Minutes of work left, or null without an estimate. Never less than one session: it isn't done yet. */
export function minutesLeft(task: Task, focusMinutes: number): number | null {
  if (task.estimate === null) return null;
  return Math.max(focusMinutes, task.estimate * focusMinutes - Math.floor(task.spentSeconds / 60));
}

function score(task: Task, ctx: SuggestContext): number {
  let s = 0;
  if (task.due !== null) {
    const days = daysBetween(ctx.today, task.due);
    if (days < 0) s += 100 + 2 * Math.min(10, -days);
    else if (days === 0) s += 80;
    else if (days === 1) s += 50;
    else if (days <= 7) s += 30 - 3 * days;
  }
  if (task.priority === 1) s += 40;
  if (task.priority === -1) s -= 20;
  s += waitingDays(task, ctx);
  if (task.spentSeconds > 0) s += 15;
  const left = minutesLeft(task, ctx.focusMinutes);
  if (left !== null && ctx.availableMinutes !== null) s += left <= ctx.availableMinutes ? 10 : -30;
  return s;
}

/** Up to 30, so old tasks surface without burying urgent ones. */
function waitingDays(task: Task, ctx: SuggestContext): number {
  return Math.min(30, Math.max(0, Math.floor((ctx.now - task.createdAt) / 86400)));
}

function reasonFor(task: Task, ctx: SuggestContext): string {
  const days = task.due === null ? null : daysBetween(ctx.today, task.due);
  const waiting = waitingDays(task, ctx);
  let why = "Next on your list";
  if (days !== null && days < 0) why = "Overdue";
  else if (days === 0) why = "Due today";
  else if (days === 1) why = "Due tomorrow";
  else if (task.priority === 1) why = "High priority";
  else if (days !== null && days <= 7) why = `Due in ${days} days`;
  else if (task.spentSeconds > 0) why = "Already started";
  else if (waiting >= 3) why = `Waiting ${waiting} days`;
  const left = minutesLeft(task, ctx.focusMinutes);
  const fits = left !== null && ctx.availableMinutes !== null && left <= ctx.availableMinutes;
  return fits ? `${why}, fits your ${ctx.availableMinutes} minutes` : why;
}

/**
 * The one task to do now, or null if every task is done or snoozed. Fixed rules, no randomness:
 * the same list always gives the same answer. Ties go to the oldest task, then the lowest id.
 *
 * Suggest.java does the same for the widget; fixtures/suggest.json tests both.
 */
export function suggest(tasks: Task[], ctx: SuggestContext): Suggestion | null {
  const open = tasks.filter((t) => t.doneAt === null && (t.snoozedUntil ?? 0) <= ctx.now);
  open.sort((a, b) => score(b, ctx) - score(a, ctx) || a.createdAt - b.createdAt || a.id - b.id);
  return open.length ? { task: open[0], reason: reasonFor(open[0], ctx) } : null;
}
