import { describe, expect, it } from "vitest";
import { dayOfSession, formatDuration, rangeOf, startOf, summarize } from "./history";
import type { Session, Task } from "./types";

const session = (taskId: number | null, seconds: number, startedAt = 0): Session => ({
  id: 1, taskId, startedAt, endedAt: startedAt + seconds, seconds, completed: true,
});
const task = (id: number, name: string, project: string | null): Task => ({
  id, name, project, priority: 0, due: null, estimate: null, createdAt: 0, doneAt: null, snoozedUntil: null, spentSeconds: 0,
});

describe("rangeOf", () => {
  it("covers a day, a week from Monday, and a calendar month", () => {
    expect(rangeOf("day", "2026-12-31")).toEqual({ from: "2026-12-31", to: "2027-01-01" });
    expect(rangeOf("week", "2026-12-30")).toEqual({ from: "2026-12-28", to: "2027-01-04" });
    expect(rangeOf("week", "2027-01-03")).toEqual({ from: "2026-12-28", to: "2027-01-04" }); // Sunday ends the week
    expect(rangeOf("week", "2026-12-28").from).toBe("2026-12-28");
    expect(rangeOf("month", "2028-02-29")).toEqual({ from: "2028-02-01", to: "2028-03-01" });
    expect(rangeOf("month", "2026-12-31")).toEqual({ from: "2026-12-01", to: "2027-01-01" });
  });
});

describe("dayOfSession", () => {
  it("is the local day it started, even just before midnight", () => {
    const midnight = startOf("2026-12-31");
    expect(dayOfSession(session(null, 1500, midnight - 60))).toBe("2026-12-30");
    expect(dayOfSession(session(null, 1500, midnight))).toBe("2026-12-31");
  });
});

describe("summarize", () => {
  it("totals projects and their tasks, longest first", () => {
    const tasks = [task(1, "Write", "Book"), task(2, "Edit", "book"), task(3, "Dishes", null)];
    const got = summarize([session(1, 60), session(2, 300), session(1, 60), session(3, 1000), session(null, 5), session(99, 5)], tasks);
    expect(got).toEqual({
      seconds: 1430,
      projects: [
        { name: "(no project)", seconds: 1010, tasks: [{ id: 3, name: "Dishes", seconds: 1000 }, { id: null, name: "(no task)", seconds: 10 }] },
        { name: "Book", seconds: 420, tasks: [{ id: 2, name: "Edit", seconds: 300 }, { id: 1, name: "Write", seconds: 120 }] },
      ],
    });
  });

  it("is empty without sessions", () => expect(summarize([], [])).toEqual({ seconds: 0, projects: [] }));
});

describe("formatDuration", () => {
  it.each([[0, "0m"], [59, "<1m"], [60, "1m"], [3599, "59m"], [3900, "1h 05m"], [90000, "25h 00m"]])("%i s", (s, text) => {
    expect(formatDuration(s)).toBe(text);
  });
});
