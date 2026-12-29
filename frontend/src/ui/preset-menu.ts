import type { Settings } from "../bridge";
import { activePreset, allPresets, FOCUS_ID } from "../presets";
import { el, rememberFocus } from "./dom";

export interface PresetMenuHooks {
  onOpen: () => void;
  onPick: (id: string) => void;
  onRemove: (id: string) => void;
  onAdd: () => void;
}

/** The box between Start and Reset: names the current phase and drops the list of timers. */
export class PresetMenu {
  readonly el = el("div", "preset-menu");
  private button = el("button", "phase-name");
  private list = el("div", "preset-list");
  private restoreFocus = () => {};

  constructor(private hooks: PresetMenuHooks) {
    this.button.type = "button";
    this.button.title = "Choose a timer (P)";
    this.button.setAttribute("aria-expanded", "false");
    this.button.addEventListener("click", () => {
      if (this.isOpen) this.close();
      else hooks.onOpen();
    });
    this.list.hidden = true;
    this.el.append(this.button, this.list);
  }

  get isOpen(): boolean {
    return !this.list.hidden;
  }

  setLabel(text: string): void {
    this.button.textContent = text;
  }

  openWith(settings: Settings): void {
    if (!this.isOpen) this.restoreFocus = rememberFocus();
    this.render(settings);
    this.list.hidden = false;
    this.button.setAttribute("aria-expanded", "true");
    this.list.querySelector<HTMLElement>(".selected .preset-pick")?.focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.list.hidden = true;
    this.button.setAttribute("aria-expanded", "false");
    this.restoreFocus(); // so Space goes back to starting the timer
  }

  render(settings: Settings): void {
    const selected = activePreset(settings).id;
    const rows = allPresets(settings).map((p) => {
      const row = el("div", p.id === selected ? "preset-row selected" : "preset-row");
      // textContent: names are typed by the user.
      const name = el("span");
      name.textContent = p.name;
      const time = el("span");
      time.textContent = `${p.minutes}m`;
      const pick = this.item("preset-pick", () => {
        this.close();
        this.hooks.onPick(p.id);
      });
      pick.append(name, time);
      row.append(pick);
      if (p.id !== FOCUS_ID) {
        const remove = this.item("preset-remove", () => this.hooks.onRemove(p.id));
        remove.textContent = "x";
        remove.title = `Remove ${p.name}`;
        remove.setAttribute("aria-label", remove.title);
        row.append(remove);
      }
      return row;
    });
    const add = this.item("preset-add", () => {
      this.close();
      this.hooks.onAdd();
    });
    add.textContent = "+ Add timer";
    this.list.replaceChildren(...rows, add);
  }

  private item(className: string, action: () => void): HTMLButtonElement {
    const b = el("button", className);
    b.type = "button";
    b.addEventListener("click", action);
    return b;
  }
}
