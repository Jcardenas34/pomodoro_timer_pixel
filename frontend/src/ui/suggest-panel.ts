import { suggest, type Suggestion } from "../core/suggest";
import type { Task } from "../core/types";
import type { TaskStore } from "../task-store";
import { button, el, text } from "./dom";
import { Panel } from "./panel";
import { QuickAddForm } from "./quick-add";

export interface SuggestPanelHooks {
  today: () => string;
  /** The selected preset's length: the default for "time you have". */
  presetMinutes: () => number;
  focusMinutes: () => number;
  onStart: (task: Task) => void;
  onDone: (task: Task) => void;
}

const SNOOZE_S = 2 * 3600;
const nowS = () => Date.now() / 1000;

/** "Do now": one task, why it was picked, and three answers. */
export class SuggestPanel extends Panel {
  private minutes: number | null = null;
  private busy = false;

  constructor(
    private store: TaskStore,
    private hooks: SuggestPanelHooks,
  ) {
    super("Do now");
  }

  openNow(): void {
    this.minutes = this.hooks.presetMinutes();
    this.render();
    this.open(this.body.querySelector<HTMLElement>(".primary, .quick-add input") ?? undefined);
  }

  render(): void {
    const open = this.store.tasks.filter((t) => t.doneAt === null);
    const got = suggest(open, {
      today: this.hooks.today(),
      now: nowS(),
      availableMinutes: this.minutes,
      focusMinutes: this.hooks.focusMinutes(),
    });
    if (got) this.body.replaceChildren(this.timeChips(), this.card(got));
    else if (open.length) this.body.replaceChildren(...this.allSnoozed(open));
    else this.body.replaceChildren(...this.noTasks());
    this.body.append(button("ctl panel-action", "Close", () => this.close()));
  }

  private timeChips(): HTMLElement {
    const row = el("div", "chips");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "Time you have");
    row.append(text("span", "chips-label", "I have"));
    const own = this.hooks.presetMinutes();
    const choices: (number | null)[] = [...new Set([15, 30, 60, own])].sort((a, b) => a - b);
    for (const m of [...choices, null]) {
      const chip = button("chip", m === null ? "Any" : `${m}m`, () => {
        this.minutes = m;
        this.render();
        this.body.querySelector<HTMLElement>('.chip[aria-pressed="true"]')?.focus();
      });
      chip.setAttribute("aria-pressed", String(m === this.minutes));
      row.append(chip);
    }
    return row;
  }

  private card({ task, reason }: Suggestion): HTMLElement {
    const card = el("div", "suggestion");
    card.append(text("p", "suggestion-name", task.name));
    if (task.project) card.append(text("p", "suggestion-project", task.project));
    card.append(text("p", "suggestion-reason", reason));
    const row = el("div", "button-row");
    row.append(
      button("ctl", "Done", () => this.once(async () => this.hooks.onDone(task))),
      button("ctl", "Not now", () => this.once(async () => {
        await this.store.save({ id: task.id, snoozedUntil: Math.floor(nowS()) + SNOOZE_S });
        this.body.querySelector<HTMLElement>(".primary")?.focus();
      })),
      button("ctl primary", "Start", () => {
        this.close();
        this.hooks.onStart(task);
      }),
    );
    card.append(row);
    return card;
  }

  /** A double tap must not also answer for the next suggestion. */
  private async once(action: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    await action();
    setTimeout(() => (this.busy = false), 300);
  }

  private allSnoozed(open: Task[]): HTMLElement[] {
    return [
      text("p", "empty", `You said "not now" to everything. Take a break, or look again.`),
      button("ctl primary", "Bring them back", async () => {
        for (const t of open) if (!(await this.store.save({ id: t.id, snoozedUntil: null }))) break;
        this.body.querySelector<HTMLElement>(".primary")?.focus();
      }),
    ];
  }

  private noTasks(): HTMLElement[] {
    const add = new QuickAddForm(this.hooks.today, async (t) => (await this.store.save(t)) !== undefined);
    return [text("p", "empty", "Nothing on your list. What's on your mind?"), add.el];
  }
}
