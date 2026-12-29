import { parseQuickAdd } from "../core/quickadd";
import type { TaskInput } from "../core/types";
import { el, text } from "./dom";
import { taskDetails } from "./task-text";

export const TASK_NAME_MAX = 120;

/** One field that turns "Fix resume !high fri 2p #jobs" into a task, showing what it understood. */
export class QuickAddForm {
  readonly el = el("form", "quick-add");
  readonly input = el("input");
  private preview = el("p", "quick-preview");

  constructor(
    private today: () => string,
    /** Resolves to false if it wasn't saved, and the text is kept. */
    onAdd: (task: TaskInput) => Promise<boolean>,
  ) {
    this.input.type = "text";
    this.input.maxLength = TASK_NAME_MAX;
    this.input.placeholder = "Add a task";
    this.input.setAttribute("aria-label", "Add a task");
    this.input.enterKeyHint = "done";
    this.input.autocomplete = "off";
    const add = text("button", "ctl", "Add");
    add.type = "submit";
    this.el.append(this.input, add, this.preview);
    this.input.addEventListener("input", () => this.renderPreview());
    this.el.addEventListener("submit", async (e) => {
      e.preventDefault();
      const typed = this.input.value;
      const task = parseQuickAdd(typed, this.today());
      if (!task.name) return;
      this.input.value = ""; // cleared at once, so a second Enter can't add it twice
      if (!(await onAdd(task)) && !this.input.value) this.input.value = typed;
      this.renderPreview();
    });
    this.renderPreview();
  }

  private renderPreview(): void {
    const task = parseQuickAdd(this.input.value, this.today());
    if (!task.name) {
      this.preview.textContent = "Optional: !high  fri  2p  #project";
      return;
    }
    const rest = [taskDetails(task, this.today()), task.project && `in ${task.project}`].filter(Boolean).join(" · ");
    this.preview.replaceChildren(text("strong", "", task.name), rest ? ` · ${rest}` : "");
  }
}
