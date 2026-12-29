import { beforeEach, describe, expect, it, vi } from "vitest";

const { store, prefs } = vi.hoisted(() => ({
  store: {
    call: vi.fn(async (_o: { method: string; args: unknown[] }): Promise<{ value: unknown }> => ({ value: null })),
    save_file: vi.fn(async () => ({ saved: false })),
    addListener: vi.fn(async () => ({ remove: async () => {} })),
  },
  prefs: new Map<string, string>(),
}));
vi.mock("@capacitor/core", () => ({ registerPlugin: () => store, Capacitor: { isNativePlatform: () => true } }));
vi.mock("@capacitor/app", () => ({ App: { exitApp: vi.fn() } }));
vi.mock("@capacitor/preferences", () => ({
  Preferences: {
    get: async ({ key }: { key: string }) => ({ value: prefs.get(key) ?? null }),
    set: async ({ key, value }: { key: string; value: string }) => void prefs.set(key, value),
  },
}));

import { NativeBackend, onTasksChanged } from "./native";

describe("NativeBackend", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prefs.clear();
  });

  it("passes method names and arguments through, and unwraps the value", async () => {
    const api = new NativeBackend();
    store.call.mockResolvedValueOnce({ value: 7 });
    expect(await api.start_session(null)).toBe(7);
    await api.end_session(7, 59.6, true);
    await api.save_task({ id: 1, due: null });
    expect(store.call.mock.calls.map(([o]) => o)).toEqual([
      { method: "start_session", args: [null] },
      { method: "end_session", args: [7, 60, true] },
      { method: "save_task", args: [{ id: 1, due: null }] },
    ]);
  });

  it("keeps settings in the preferences that native code reads", async () => {
    const api = new NativeBackend();
    await Promise.all([api.save_settings({ workMinutes: 40 }), api.save_settings({ sound: false })]);
    expect(JSON.parse(prefs.get("settings")!)).toMatchObject({ workMinutes: 40, sound: false });
    expect(store.call).not.toHaveBeenCalled();
  });

  it("never sends a damaged backup to native code", async () => {
    await expect(new NativeBackend().import_backup({ app: "other" } as never)).rejects.toThrow("not a Pixel");
    expect(store.call).not.toHaveBeenCalled();
  });

  it("reports a cancelled save and passes native errors on", async () => {
    const api = new NativeBackend();
    expect(await api.save_file("a.csv", "text/csv", "x")).toBe(false);
    store.call.mockRejectedValueOnce(new Error("No task with id 3"));
    await expect(api.save_task({ id: 3 })).rejects.toThrow("No task");
  });

  it("listens for changes made outside the page", () => {
    const fn = vi.fn();
    onTasksChanged(fn);
    expect(store.addListener).toHaveBeenCalledWith("tasksChanged", fn);
  });
});
