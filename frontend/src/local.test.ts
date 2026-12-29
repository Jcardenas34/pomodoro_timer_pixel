import { describe, expect, it } from "vitest";
import { parseBackup } from "./core/backup";
import { DEFAULT_SETTINGS, LocalBackend, type KV } from "./local";

/** Answers late, like real storage, so overlapping calls would lose data without the queue. */
function memoryKV(): KV & { data: Map<string, string> } {
  const data = new Map<string, string>();
  const later = () => new Promise((r) => setTimeout(r));
  return {
    data,
    async get(key) {
      await later();
      return data.get(key) ?? null;
    },
    async set(key, value) {
      await later();
      data.set(key, value);
    },
  };
}

const T0 = 1_000_000;

function setup() {
  let now = T0;
  const kv = memoryKV();
  const api = new LocalBackend(kv, () => now);
  return { kv, api, tick: (s: number) => (now += s) };
}

describe("LocalBackend settings", () => {
  it("merges settings over defaults and ignores unknown keys", async () => {
    const { kv, api } = setup();
    const saved = await api.save_settings({ frameColor: "#ff0000", bogus: 1 } as never);
    expect(saved).toEqual({ ...DEFAULT_SETTINGS, frameColor: "#ff0000" });
    // A fresh instance over the same store sees the saved value (survives an app restart).
    expect((await new LocalBackend(kv).save_settings({})).frameColor).toBe("#ff0000");
  });

  it("keeps preset timers across a restart", async () => {
    const { kv, api } = setup();
    const presets = [...DEFAULT_SETTINGS.presets, { id: "tea", name: "Tea", minutes: 3, breaks: false }];
    await api.save_settings({ presets, preset: "tea" });
    expect(await new LocalBackend(kv).save_settings({})).toMatchObject({ presets, preset: "tea" });
  });
});

describe("LocalBackend tasks", () => {
  it("creates with defaults, then changes only the given fields", async () => {
    const { api } = setup();
    const task = await api.save_task({ name: "  Write ", project: "book", due: "2026-12-31", estimate: 2 });
    expect(task).toEqual({
      id: 1, name: "Write", project: "book", priority: 0, due: "2026-12-31", estimate: 2,
      createdAt: T0, doneAt: null, snoozedUntil: null, spentSeconds: 0,
    });
    const changed = await api.save_task({ id: 1, due: null, estimate: undefined, priority: 1 });
    expect(changed).toEqual({ ...task, due: null, priority: 1 });
    expect(await api.list_tasks()).toEqual([changed]);
  });

  it("rejects bad tasks and stores nothing", async () => {
    const { api } = setup();
    await expect(api.save_task({ name: " " })).rejects.toThrow("name");
    await expect(api.save_task({ name: "x", due: "2026-02-30" })).rejects.toThrow("due");
    await expect(api.save_task({ id: 9, name: "x" })).rejects.toThrow("No task");
    expect(await api.list_tasks()).toEqual([]);
  });

  it("keeps a deleted task's sessions, without a task", async () => {
    const { api } = setup();
    const { id } = await api.save_task({ name: "Write" });
    await api.end_session(await api.start_session(id), 1500, true);
    await api.delete_task(id);
    expect(await api.list_tasks()).toEqual([]);
    expect(await api.list_sessions(0, T0 + 1)).toMatchObject([{ taskId: null, seconds: 1500 }]);
  });

  it("loses nothing when calls overlap", async () => {
    const { api } = setup();
    const tasks = await Promise.all(Array.from({ length: 20 }, (_, i) => api.save_task({ name: `T${i}` })));
    expect(new Set(tasks.map((t) => t.id)).size).toBe(20);
    expect(await api.list_tasks()).toHaveLength(20);
  });
});

describe("LocalBackend sessions", () => {
  it("counts time on the task and lists only finished sessions in the range", async () => {
    const { api, tick } = setup();
    const { id } = await api.save_task({ name: "Write" });
    const a = await api.start_session(id);
    tick(1500);
    await api.end_session(a, 1500, true);
    const b = await api.start_session(id);
    tick(100);
    await api.end_session(b, 99.6, false);
    await api.start_session(id); // still running
    expect((await api.list_tasks())[0].spentSeconds).toBe(1600);
    expect(await api.list_sessions(T0, T0 + 1500)).toEqual([
      { id: a, taskId: id, startedAt: T0, endedAt: T0 + 1500, seconds: 1500, completed: true },
    ]);
    expect((await api.list_sessions(0, T0 * 2)).map((s) => s.id)).toEqual([a, b]);
  });

  it("logs a session even if its task is gone", async () => {
    const { api } = setup();
    await api.end_session(await api.start_session(42), 60, true);
    expect(await api.list_sessions(0, T0 * 2)).toMatchObject([{ taskId: null, seconds: 60 }]);
  });

  it("adds, corrects and deletes sessions by hand", async () => {
    const { api } = setup();
    const { id: taskId } = await api.save_task({ name: "Write" });
    const added = await api.save_session({ taskId: null, startedAt: T0, seconds: 600, completed: true });
    expect(added.endedAt).toBe(T0 + 600);
    await api.save_session({ id: added.id, taskId, startedAt: T0, seconds: 900, completed: true });
    expect(await api.list_sessions(0, T0 * 2)).toEqual([{ ...added, taskId, seconds: 900, endedAt: T0 + 900 }]);
    await expect(api.save_session({ taskId: 9, startedAt: T0, seconds: 1, completed: true })).rejects.toThrow("No task");
    await expect(api.save_session({ taskId, startedAt: T0, seconds: -5, completed: true })).rejects.toThrow("seconds");
    await api.delete_session(added.id);
    expect(await api.list_sessions(0, T0 * 2)).toEqual([]);
  });

  it("turns version 1 labels into finished tasks", async () => {
    const { api, kv } = setup();
    const old = { task: "Write", phase: "work", startedAt: 100, endedAt: 1600, seconds: 1500, completed: true };
    kv.data.set("sessions", JSON.stringify([
      { ...old, id: 1 },
      { ...old, id: 2, phase: "short" },
      { ...old, id: 3, startedAt: 2000, endedAt: 2300, seconds: 300, completed: false },
      { ...old, id: 4, task: null },
    ]));
    expect(await api.list_tasks()).toMatchObject([{ name: "Write", createdAt: 100, doneAt: 2300, spentSeconds: 1800 }]);
    expect((await api.list_sessions(0, T0)).map((s) => [s.id, s.taskId])).toEqual([[1, 1], [4, null], [3, 1]]);
  });
});

describe("backups", () => {
  it("restores everything on another device", async () => {
    const { api } = setup();
    const { id } = await api.save_task({ name: "Write", project: "book" });
    await api.end_session(await api.start_session(id), 1500, true);
    await api.save_settings({ workMinutes: 40 });
    const text = JSON.stringify(await api.export_backup());
    const other = setup();
    await other.api.save_task({ name: "Replaced" });
    await other.api.import_backup(parseBackup(text));
    expect(await other.api.list_tasks()).toEqual(await api.list_tasks());
    expect(await other.api.list_sessions(0, T0 * 2)).toEqual(await api.list_sessions(0, T0 * 2));
    expect((await other.api.save_settings({})).workMinutes).toBe(40);
  });

  it("changes nothing if the backup is damaged", async () => {
    const { api } = setup();
    await api.save_task({ name: "Keep me" });
    const backup = await api.export_backup();
    await expect(api.import_backup({ ...backup, tasks: [{ ...backup.tasks[0], name: "" }] })).rejects.toThrow();
    expect((await api.list_tasks())[0].name).toBe("Keep me");
  });

  it("explains what is wrong with a file", async () => {
    const { api } = setup();
    await api.save_task({ name: "A" });
    const good = await api.export_backup();
    const session = { id: 1, taskId: 1, startedAt: 1, endedAt: 2, seconds: 1, completed: true };
    const cases: [unknown, string][] = [
      [[], "not a Pixel Pomodoro backup"],
      [{ ...good, version: 99 }, "newer version"],
      [{ ...good, version: "1" }, "valid version"],
      [{ ...good, settings: null }, "no settings"],
      [{ ...good, tasks: [good.tasks[0], good.tasks[0]] }, "same id"],
      [{ ...good, tasks: [{ ...good.tasks[0], priority: 5 }] }, "Task 1: bad priority"],
      [{ ...good, sessions: [{ ...session, taskId: 7 }] }, "Session 1 belongs to a task"],
      [{ ...good, sessions: [{ ...session, completed: 1 }] }, "Session 1: bad completed"],
    ];
    for (const [data, message] of cases) expect(() => parseBackup(JSON.stringify(data))).toThrow(message);
    expect(() => parseBackup("{oops")).toThrow("valid JSON");
    expect(parseBackup(JSON.stringify(good))).toEqual(good);
  });
});

describe("error log", () => {
  it("keeps the newest lines", async () => {
    const { api } = setup();
    await api.log_error("first");
    await api.log_error("second");
    expect((await api.get_log()).split("\n").map((l) => l.split(" ")[1])).toEqual(["first", "second"]);
  });
});
