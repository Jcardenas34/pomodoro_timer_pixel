import { daysBetween, weekday } from "../core/days";
import { formatDuration } from "../core/history";
import type { Task } from "../core/types";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Wed 30 Dec", with the year only when it isn't this one. */
export function dayText(day: string, today: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return `${WEEKDAYS[weekday(day)]} ${d} ${MONTHS[m - 1]}${y === Number(today.slice(0, 4)) ? "" : ` ${y}`}`;
}

export function dueText(due: string, today: string): string {
  const days = daysBetween(today, due);
  if (days === 0) return "due today";
  if (days === 1) return "due tomorrow";
  return `${days < 0 ? "overdue" : "due"} ${dayText(due, today)}`;
}

/** "due today · high priority · 2 sessions · 50m so far" */
export function taskDetails(t: Pick<Task, "due" | "priority" | "estimate"> & { spentSeconds?: number }, today: string): string {
  const parts: string[] = [];
  if (t.due) parts.push(dueText(t.due, today));
  if (t.priority) parts.push(t.priority > 0 ? "high priority" : "low priority");
  if (t.estimate) parts.push(`${t.estimate} session${t.estimate > 1 ? "s" : ""}`);
  if (t.spentSeconds) parts.push(`${formatDuration(t.spentSeconds)} so far`);
  return parts.join(" · ");
}
