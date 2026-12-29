import { describe, expect, it } from "vitest";
import quickadd from "../../../fixtures/quickadd.json";
import suggestions from "../../../fixtures/suggest.json";
import { parseQuickAdd } from "./quickadd";
import { suggest, type SuggestContext } from "./suggest";
import type { Task } from "./types";

// The same cases run against QuickAdd.java and Suggest.java.
describe("parseQuickAdd", () => {
  it.each(quickadd)("$text", ({ text, today, expected }) => {
    expect(parseQuickAdd(text, today)).toEqual(expected);
  });
});

describe("suggest", () => {
  it.each(suggestions)("$name", ({ tasks, context, expected }) => {
    const got = suggest(tasks as Task[], context as SuggestContext);
    expect(got && { id: got.task.id, reason: got.reason }).toEqual(expected);
  });
});
