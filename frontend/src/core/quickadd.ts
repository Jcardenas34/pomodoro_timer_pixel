import { addDays, isDay, weekday } from "./days";
import type { Priority } from "./types";

export interface QuickAdd {
  name: string;
  project: string | null;
  priority: Priority;
  due: string | null;
  estimate: number | null;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function parseDue(word: string, today: string): string | null {
  if (word === "today") return today;
  if (word === "tomorrow") return addDays(today, 1);
  if (isDay(word)) return word;
  const i = WEEKDAYS.findIndex((d) => word === d || word === d.slice(0, 3));
  return i < 0 ? null : addDays(today, (i - weekday(today) + 7) % 7); // today counts
}

/**
 * "Fix resume !high fri 2p #jobs" -> name, priority, due day, focus sessions, project.
 *
 * #project and !high / !low work anywhere. Days and "2p" are ordinary words too, so they only
 * count at the end of the text, and only once each: "Read the Sun article" keeps its Sun.
 * If nothing would be left for the name, the whole text is the name.
 *
 * QuickAdd.java does the same; fixtures/quickadd.json tests both.
 */
export function parseQuickAdd(text: string, today: string): QuickAdd {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const out: QuickAdd = { name: "", project: null, priority: 0, due: null, estimate: null };
  const kept: string[] = [];
  let atEnd = true;
  for (const word of [...words].reverse()) {
    const lower = word.toLowerCase();
    if (/^#[^#]+$/.test(word)) {
      out.project ??= word.slice(1);
      continue;
    }
    if (lower === "!high" || lower === "!low") {
      if (out.priority === 0) out.priority = lower === "!high" ? 1 : -1;
      continue;
    }
    if (atEnd) {
      const sessions = /^([1-9]|1\d|20)p$/.exec(lower);
      if (sessions && out.estimate === null) {
        out.estimate = Number(sessions[1]);
        continue;
      }
      const due = out.due === null ? parseDue(lower, today) : null;
      if (due) {
        out.due = due;
        continue;
      }
    }
    atEnd = false;
    kept.unshift(word);
  }
  if (!kept.length) return { name: words.join(" "), project: null, priority: 0, due: null, estimate: null };
  return { ...out, name: kept.join(" ") };
}
