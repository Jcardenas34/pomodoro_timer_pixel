import type { Priority, Task, TaskInput } from "../core/types";
import type { TaskStore } from "../task-store";
import { confirmIn } from "./confirm";
import { button, el, field, text } from "./dom";
import { Panel } from "./panel";
import { QuickAddForm, TASK_NAME_MAX } from "./quick-add";
import { taskDetails } from "./task-text";

export interface TaskPanelHooks {
  today: () => string;
  currentId: () => number | null;
  /** Work on this task, or on none. */
  onPick: (task: Task | null) => void;
  onDone: (task: Task) => void;
}

const DONE_SHOWN = 50;

/** The task list: quick add on top, open tasks by project, finished ones folded away. */
export class TaskPanel extends Panel {
  private quickAdd: QuickAddForm;
  private list = el("div", "task-list");
  private listView = el("div");
  private editView = el("div");

  constructor(
    private store: TaskStore,
    private hooks: TaskPanelHooks,
  ) {
    super("Tasks");
    this.quickAdd = new QuickAddForm(hooks.today, async (t) => (await store.save(t)) !== undefined);
    const close = button("ctl panel-action", "Close", () => this.close());
    this.listView.append(this.quickAdd.el, this.list, close);
    this.editView.hidden = true;
    this.body.append(this.listView, this.editView);
  }

  /** `typing` puts the cursor in the quick-add field, which on a phone brings up the keyboard. */
  openList(typing: boolean): void {
    this.showList();
    this.open(typing ? this.quickAdd.input : undefined);
  }

  override back(): boolean {
    if (this.editView.hidden) return false;
    this.showList();
    return true;
  }

  private showList(): void {
    this.editView.hidden = true;
    this.listView.hidden = false;
    this.render();
  }

  render(): void {
    if (this.listView.hidden) return; // don't pull an edit out from under the user
    const doneOpen = this.list.querySelector<HTMLDetailsElement>(".task-done")?.open ?? false;
    const open = this.store.tasks.filter((t) => t.doneAt === null);
    const done = this.store.tasks.filter((t) => t.doneAt !== null).sort((a, b) => b.doneAt! - a.doneAt!);
    const groups = new Map<string, Task[]>();
    for (const t of open) groups.set(t.project ?? "", [...(groups.get(t.project ?? "") ?? []), t]);
    const names = [...groups.keys()].sort((a, b) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)));

    const nodes: HTMLElement[] = names.map((name) => {
      const section = el("section");
      if (names.length > 1 || name) section.append(text("h3", "", name || "No project"));
      const ul = el("ul");
      ul.append(...groups.get(name)!.sort(byUrgency).map((t) => this.row(t)));
      section.append(ul);
      return section;
    });
    if (!open.length) nodes.push(text("p", "empty", done.length ? "All done. Nice." : "What's on your mind? Add it above."));
    if (done.length) {
      const details = el("details", "task-done");
      details.open = doneOpen;
      const ul = el("ul");
      ul.append(...done.slice(0, DONE_SHOWN).map((t) => this.row(t)));
      details.append(text("summary", "", `Done (${done.length})`), ul);
      nodes.push(details);
    }
    this.list.replaceChildren(...nodes);
  }

  private row(t: Task): HTMLLIElement {
    const li = el("li", "task-row");
    const finished = t.doneAt !== null;
    const check = button(`task-check${finished ? " checked" : ""}`, "", () => {
      if (finished) void this.store.save({ id: t.id, doneAt: null });
      else this.hooks.onDone(t);
    });
    check.setAttribute("aria-label", finished ? `Reopen ${t.name}` : `Mark ${t.name} done`);
    check.title = finished ? "Reopen" : "Done";

    const current = t.id === this.hooks.currentId();
    const pick = button("task-pick", "", () => {
      this.close();
      this.hooks.onPick(current ? null : t);
    });
    const name = text("span", "task-name", t.name);
    if (current) {
      li.classList.add("current");
      pick.setAttribute("aria-current", "true");
      name.append(text("span", "tag", "NOW"));
    }
    pick.title = current ? "Stop working on this" : "Work on this";
    pick.disabled = finished;
    pick.append(name);
    const details = taskDetails(t, this.hooks.today());
    if (details) pick.append(text("span", "task-details", details));

    const edit = button("ctl small", "Edit", () => this.edit(t));
    edit.setAttribute("aria-label", `Edit ${t.name}`);
    li.append(check, pick, edit);
    return li;
  }

  private edit(t: Task): void {
    const form = el("form");
    const grid = el("div", "settings-grid wide");
    const name = field(grid, "task-name", "Name", el("input"));
    name.type = "text";
    name.maxLength = TASK_NAME_MAX;
    name.value = t.name;
    name.required = true;
    const project = field(grid, "task-project", "Project", el("input"));
    project.type = "text";
    project.maxLength = 40;
    project.value = t.project ?? "";
    const known = el("datalist");
    known.id = "known-projects";
    for (const p of this.store.projects) known.append(new Option(p, p));
    project.setAttribute("list", known.id);
    const priority = field(grid, "task-priority", "Priority", el("select"));
    for (const [value, label] of [["1", "High"], ["0", "Normal"], ["-1", "Low"]]) priority.add(new Option(label, value));
    priority.value = String(t.priority);
    const due = field(grid, "task-due", "Due", el("input"));
    due.type = "date";
    due.value = t.due ?? "";
    const estimate = field(grid, "task-estimate", "Focus sessions", el("input"));
    estimate.type = "number";
    estimate.min = "1";
    estimate.max = "99";
    estimate.value = t.estimate === null ? "" : String(t.estimate);

    const save = text("button", "ctl primary", "Save");
    save.type = "submit";
    const actions = el("div", "button-row");
    const footer = el("div", "edit-footer");
    actions.append(
      button("ctl danger", "Delete", () =>
        confirmIn(footer, "Delete this task? Its time stays in your history, but without a name. To keep the name, mark it done instead.", "Delete", async () => {
          if (await this.store.remove(t.id)) this.finishEdit();
        }),
      ),
      button("ctl", "Back", () => this.finishEdit()),
      save,
    );
    footer.append(actions);
    name.addEventListener("input", () => name.setCustomValidity(name.value.trim() ? "" : "Give the task a name"));
    form.append(grid, known, footer);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input: TaskInput = {
        id: t.id,
        name: name.value.trim(),
        project: project.value.trim() || null,
        priority: Number(priority.value) as Priority,
        due: due.value || null,
        estimate: estimate.value ? Number(estimate.value) : null,
      };
      if (await this.store.save(input)) this.finishEdit();
    });
    this.editView.replaceChildren(form);
    this.listView.hidden = true;
    this.editView.hidden = false;
    this.box.scrollTop = 0;
    name.focus();
  }

  private finishEdit(): void {
    this.showList();
    this.focusTitle();
  }
}

/** Due soonest first, then priority, then oldest. */
function byUrgency(a: Task, b: Task): number {
  return (a.due ?? "9999").localeCompare(b.due ?? "9999") || b.priority - a.priority || a.createdAt - b.createdAt || a.id - b.id;
}
