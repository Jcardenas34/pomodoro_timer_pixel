import type { Backend } from "../bridge";
import { addDays, dayOf } from "../core/days";
import { dayOfSession, formatDuration, NO_TASK, rangeOf, startOf, summarize, type Period, type ProjectTotal, type Range } from "../core/history";
import type { Session } from "../core/types";
import type { Guard } from "../errors";
import type { TaskStore } from "../task-store";
import { confirmIn } from "./confirm";
import { button, el, field, text } from "./dom";
import { Panel } from "./panel";
import { dayText } from "./task-text";

const PERIODS: Period[] = ["day", "week", "month"];
const MAX_MINUTES = 24 * 60;
const pad = (n: number) => String(n).padStart(2, "0");
const timeText = (s: Session) => {
  const d = new Date(s.startedAt * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Where the time went: total, a bar per project, and the sessions behind them, which can be corrected. */
export class HistoryPanel extends Panel {
  private period: Period = "week";
  private day = "";
  private sessions: Session[] = [];
  private request = 0;
  private listView = el("div");
  private editView = el("div");

  constructor(
    private api: Pick<Backend, "list_sessions" | "save_session" | "delete_session">,
    private store: TaskStore,
    private guard: Guard,
    private today: () => string,
  ) {
    super("History");
    this.editView.hidden = true;
    this.body.append(this.listView, this.editView);
  }

  async openHistory(): Promise<void> {
    this.day = this.today();
    this.showList();
    this.open();
    await this.load();
  }

  override back(): boolean {
    if (this.editView.hidden) return false;
    this.showList();
    return true;
  }

  private showList(): void {
    this.editView.hidden = true;
    this.listView.hidden = false;
  }

  async load(): Promise<void> {
    const request = ++this.request;
    const { from, to } = rangeOf(this.period, this.day);
    const got = await this.guard("load your history", () => this.api.list_sessions(startOf(from), startOf(to)));
    if (request !== this.request || !got) return; // the user has moved on to another period
    this.sessions = got;
    this.render();
  }

  render(): void {
    const range = rangeOf(this.period, this.day);
    const { seconds, projects } = summarize(this.sessions, this.store.tasks);
    const focused = document.activeElement?.getAttribute("data-focus");
    const opened = new Set([...this.listView.querySelectorAll<HTMLDetailsElement>("details[open]")].map((d) => d.dataset.key));

    const total = el("p", "history-total");
    total.append(text("strong", "", formatDuration(seconds)), " of focus");
    this.listView.replaceChildren(this.periodSwitch(), this.navigation(range), total);
    if (projects.length) this.listView.append(...projects.map((p) => this.bar(p, projects[0].seconds)));
    else this.listView.append(text("p", "empty", "No focus sessions here yet."));
    this.listView.append(this.sessionList());

    const row = el("div", "button-row");
    row.append(button("ctl", "Add a session", () => this.edit(null)), button("ctl", "Close", () => this.close()));
    this.listView.append(row);
    for (const d of this.listView.querySelectorAll("details")) d.open = opened.has(d.dataset.key);
    if (focused) this.listView.querySelector<HTMLElement>(`[data-focus="${focused}"]`)?.focus();
  }

  private periodSwitch(): HTMLElement {
    const row = el("div", "chips");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "Period");
    for (const p of PERIODS) {
      const chip = button("chip", p[0].toUpperCase() + p.slice(1), () => {
        this.period = p;
        void this.load();
      });
      chip.dataset.focus = p;
      chip.setAttribute("aria-pressed", String(p === this.period));
      row.append(chip);
    }
    return row;
  }

  private navigation(range: Range): HTMLElement {
    const nav = el("div", "history-nav");
    const go = (day: string) => {
      this.day = day;
      void this.load();
    };
    const previous = button("ctl", "<", () => go(addDays(range.from, -1)));
    previous.dataset.focus = "previous";
    previous.setAttribute("aria-label", `Previous ${this.period}`);
    const next = button("ctl", ">", () => go(range.to));
    next.dataset.focus = "next";
    next.setAttribute("aria-label", `Next ${this.period}`);
    next.disabled = range.to > this.today();
    nav.append(previous, text("span", "", this.rangeText(range)), next);
    return nav;
  }

  private rangeText({ from, to }: Range): string {
    const today = this.today();
    if (this.period === "day") return from === today ? "Today" : dayText(from, today);
    if (this.period === "week") return `${dayText(from, today)} - ${dayText(addDays(to, -1), today)}`;
    return new Date(`${from}T00:00:00`).toLocaleDateString("en", { month: "long", year: "numeric" });
  }

  /** One measure, so one color; the length is the comparison and the text says the value. */
  private bar(p: ProjectTotal, longest: number): HTMLElement {
    const details = el("details", "project-bar");
    details.dataset.key = `project ${p.name}`;
    const summary = el("summary");
    summary.dataset.focus = details.dataset.key.replace(/["\\]/g, "");
    const track = el("span", "bar-track");
    const fill = el("span", "bar-fill");
    fill.style.width = `${longest ? (100 * p.seconds) / longest : 0}%`;
    track.append(fill);
    summary.append(text("span", "bar-name", p.name), text("span", "bar-value", formatDuration(p.seconds)), track);
    const ul = el("ul");
    for (const t of p.tasks) {
      const li = el("li");
      li.append(text("span", "bar-name", t.name), text("span", "bar-value", formatDuration(t.seconds)));
      ul.append(li);
    }
    details.append(summary, ul);
    return details;
  }

  private sessionList(): HTMLElement {
    const details = el("details", "session-list");
    details.dataset.key = "sessions";
    const summary = text("summary", "", `Sessions (${this.sessions.length})`);
    summary.dataset.focus = "sessions";
    details.append(summary);
    const byDay = new Map<string, Session[]>();
    for (const s of [...this.sessions].reverse()) {
      const day = dayOfSession(s);
      byDay.set(day, [...(byDay.get(day) ?? []), s]);
    }
    for (const [day, sessions] of byDay) {
      if (this.period !== "day") details.append(text("h3", "", dayText(day, this.today())));
      const ul = el("ul");
      for (const s of sessions) {
        const li = el("li", "session-row");
        const name = this.store.byId(s.taskId)?.name ?? NO_TASK;
        const edit = button("ctl small", "Edit", () => this.edit(s));
        edit.setAttribute("aria-label", `Edit ${timeText(s)}, ${name}`);
        const length = formatDuration(s.seconds) + (s.completed ? "" : ", stopped early");
        const what = el("span", "session-what");
        what.append(text("span", "task-name", name), text("span", "task-details", `${timeText(s)} · ${length}`));
        li.append(what, edit);
        ul.append(li);
      }
      details.append(ul);
    }
    return details;
  }

  private edit(s: Session | null): void {
    const now = new Date();
    const start = s ? new Date(s.startedAt * 1000) : new Date(now.getTime() - 25 * 60_000);
    const form = el("form");
    form.append(text("h3", "", s ? "Correct a session" : "Add a session you didn't time"));
    const grid = el("div", "settings-grid wide");
    const task = field(grid, "session-task", "Task", el("select"));
    task.add(new Option(NO_TASK, ""));
    const tasks = [...this.store.tasks].sort((a, b) => Number(a.doneAt !== null) - Number(b.doneAt !== null) || b.createdAt - a.createdAt);
    for (const t of tasks) task.add(new Option(`${t.name}${t.project ? ` (${t.project})` : ""}${t.doneAt ? " - done" : ""}`, String(t.id)));
    task.value = s?.taskId ? String(s.taskId) : "";
    const day = field(grid, "session-day", "Day", el("input"));
    day.type = "date";
    day.required = true;
    day.value = s || this.period !== "day" ? dayOf(start) : this.day;
    day.max = this.today();
    const time = field(grid, "session-time", "Started", el("input"));
    time.type = "time";
    time.required = true;
    time.value = `${pad(start.getHours())}:${pad(start.getMinutes())}`;
    const minutes = field(grid, "session-minutes", "Minutes", el("input"));
    minutes.type = "number";
    minutes.min = "1";
    minutes.max = String(MAX_MINUTES);
    minutes.required = true;
    const shown = s ? String(Math.max(1, Math.round(s.seconds / 60))) : "25";
    minutes.value = shown;
    const original = { day: day.value, time: time.value };

    const footer = el("div", "edit-footer");
    const row = el("div", "button-row");
    if (s) {
      row.append(button("ctl danger", "Delete", () =>
        confirmIn(footer, "Delete this session? Its time is removed from your totals.", "Delete", async () => {
          const ok = await this.guard("delete the session", async () => (await this.api.delete_session(s.id), true));
          if (ok) await this.saved();
        }),
      ));
    }
    const save = text("button", "ctl primary", "Save");
    save.type = "submit";
    row.append(button("ctl", "Back", () => this.back()), save);
    footer.append(row);
    form.append(grid, footer);
    let saving = false;
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (saving) return;
      const moved = day.value !== original.day || time.value !== original.time;
      // Untouched fields keep the seconds the inputs can't show.
      const startedAt = s && !moved ? s.startedAt : new Date(`${day.value}T${time.value}`).getTime() / 1000;
      const seconds = s && minutes.value === shown ? s.seconds : Number(minutes.value) * 60;
      saving = true;
      const ok = await this.guard("save the session", () =>
        this.api.save_session({
          ...(s && { id: s.id }),
          taskId: task.value ? Number(task.value) : null,
          startedAt,
          seconds,
          completed: s?.completed ?? true,
        }),
      );
      saving = false;
      if (ok) await this.saved();
    });
    this.editView.replaceChildren(form);
    this.listView.hidden = true;
    this.editView.hidden = false;
    this.box.scrollTop = 0;
    task.focus();
  }

  private async saved(): Promise<void> {
    await this.store.load(); // time spent per task has changed
    this.showList();
    this.focusTitle();
    await this.load();
  }
}
