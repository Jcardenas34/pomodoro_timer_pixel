import { describe, expect, it } from "vitest";
import { csvCell, sessionsCsv } from "./csv";
import { startOf } from "./history";
import type { Task } from "./types";

describe("csvCell", () => {
  it.each([
    ["plain", "plain"], ['say "hi", ok', '"say ""hi"", ok"'], ["two\nlines", '"two\nlines"'],
    ["=1+1", "'=1+1"], ["-x", "'-x"], ["@a", "'@a"], ["+1,2", `"'+1,2"`], [-5, "-5"], ["", ""],
  ])("%j", (value, cell) => expect(csvCell(value)).toBe(cell));
});

it("writes one row per session", () => {
  const task = { id: 1, name: "Write, edit", project: "Book" } as Task;
  const at = startOf("2026-12-30") + 9 * 3600 + 5 * 60;
  const csv = sessionsCsv([
    { id: 1, taskId: 1, startedAt: at, endedAt: at + 1500, seconds: 1500, completed: true },
    { id: 2, taskId: null, startedAt: at, endedAt: at + 100, seconds: 100, completed: false },
  ], [task]);
  expect(csv).toBe(
    '\ufeffDate,Start,Minutes,Task,Project,Completed\r\n2026-12-30,09:05,25,"Write, edit",Book,yes\r\n2026-12-30,09:05,1.67,,,no\r\n',
  );
});
