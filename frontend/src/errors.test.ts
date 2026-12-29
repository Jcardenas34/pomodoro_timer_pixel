import { expect, it, vi } from "vitest";
import { ErrorReporter } from "./errors";

it("limits repeats and bursts, then recovers", () => {
  let now = 0;
  const lines: string[] = [];
  const r = new ErrorReporter(async (m) => void lines.push(m), () => now);
  r.report("x", "same");
  r.report("x", "same");
  expect(lines).toEqual(["x: same"]);
  for (let i = 0; i < 20; i++) r.report("x", `e${i}`);
  expect(lines).toHaveLength(5);
  now = 61_000;
  r.report("x", "same");
  expect(lines).toHaveLength(6);
});

it("guard reports a failure and returns undefined", async () => {
  const write = vi.fn(async () => {});
  const tell = vi.fn();
  const guard = new ErrorReporter(write).guard(tell);
  expect(await guard("save", async () => 3)).toBe(3);
  expect(await guard("save", async () => Promise.reject(new Error("disk full")))).toBeUndefined();
  expect(tell).toHaveBeenCalledWith("Could not save");
  expect(write).toHaveBeenCalledWith(expect.stringContaining("disk full"));
});
