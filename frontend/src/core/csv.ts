import { dayOfSession } from "./history";
import type { Session, Task } from "./types";

/** Quotes a value when needed, and defuses text a spreadsheet would run as a formula. */
export function csvCell(value: string | number): string {
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function timeOf(epochSeconds: number): string {
  const d = new Date(epochSeconds * 1000);
  return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, "0")).join(":");
}

/** One row per session, in local time. Starts with a byte-order mark so Excel reads it as UTF-8. */
export function sessionsCsv(sessions: Session[], tasks: Task[]): string {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const rows: (string | number)[][] = [["Date", "Start", "Minutes", "Task", "Project", "Completed"]];
  for (const s of sessions) {
    const task = s.taskId === null ? undefined : byId.get(s.taskId);
    const minutes = Math.round((s.seconds / 60) * 100) / 100;
    rows.push([dayOfSession(s), timeOf(s.startedAt), minutes, task?.name ?? "", task?.project ?? "", s.completed ? "yes" : "no"]);
  }
  return "\ufeff" + rows.map((r) => r.map(csvCell).join(",") + "\r\n").join("");
}
