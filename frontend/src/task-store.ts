import type { Backend } from "./bridge";
import type { Task, TaskInput } from "./core/types";
import type { Guard } from "./errors";

/** The page's copy of the task list. The backend is the truth; this is reloaded after every change. */
export class TaskStore {
  tasks: Task[] = [];
  onChange: () => void = () => {};

  constructor(
    private api: Pick<Backend, "list_tasks" | "save_task" | "delete_task">,
    private guard: Guard,
  ) {}

  byId(id: number | null): Task | undefined {
    return id === null ? undefined : this.tasks.find((t) => t.id === id);
  }

  get projects(): string[] {
    return [...new Set(this.tasks.map((t) => t.project).filter((p) => p !== null))].sort((a, b) => a.localeCompare(b));
  }

  async load(): Promise<void> {
    const tasks = await this.guard("load your tasks", () => this.api.list_tasks());
    if (!tasks) return;
    this.tasks = tasks;
    this.onChange();
  }

  /** The saved task, or undefined if saving failed (the user has been told). */
  async save(input: TaskInput): Promise<Task | undefined> {
    const saved = await this.guard("save the task", () => this.api.save_task(input));
    if (saved) await this.load();
    return saved;
  }

  async remove(id: number): Promise<boolean> {
    const done = await this.guard("delete the task", async () => (await this.api.delete_task(id), true));
    if (done) await this.load();
    return done ?? false;
  }
}
