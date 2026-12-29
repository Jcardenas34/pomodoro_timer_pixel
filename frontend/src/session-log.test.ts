import { expect, it, vi } from "vitest";
import type { SessionInput } from "./core/types";
import { SessionLog } from "./session-log";

function setup() {
  const calls: string[] = [];
  const moves: SessionInput[] = [];
  let created!: (id: number) => void;
  const api = {
    start_session: (taskId: number | null) => (calls.push(`start ${taskId}`), new Promise<number>((r) => (created = r))),
    end_session: async (id: number, s: number, done: boolean) => void calls.push(`end ${id} ${s} ${done}`),
    save_session: async (s: SessionInput) => ((moves.push(s), calls.push(`move ${s.id} to ${s.taskId}`)), s as never),
  };
  const log = new SessionLog(api, async (_what, run) => run());
  return { calls, moves, log, create: async (id: number) => (await vi.waitFor(() => created), created(id)) };
}

it("waits for the id before moving or ending a session", async () => {
  const { calls, log, create } = setup();
  log.start(1);
  log.reassign(2, 1000);
  log.end(5400, false);
  await create(7);
  await log.settled();
  expect(calls).toEqual(["start 1", "move 7 to 2", "end 7 5 false"]);
  expect(log.id).toBeNull();
});

it("ignores the end of something that wasn't logged", async () => {
  const { calls, log } = setup();
  log.end(5000, true);
  await log.settled();
  expect(calls).toEqual([]);
});

it("doesn't date a session the widget started by an earlier one", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1_000_000);
  const { log, moves, create } = setup();
  log.start(1);
  await create(7);
  log.end(60_000, false);
  await log.settled();
  vi.spyOn(Date, "now").mockReturnValue(9_000_000);
  log.adopt(8);
  log.reassign(2, 60_000);
  await log.settled();
  expect(moves[0]).toMatchObject({ id: 8, startedAt: 9_000 - 60 });
  vi.restoreAllMocks();
});
