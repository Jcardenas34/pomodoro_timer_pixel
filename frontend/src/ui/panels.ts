import type { Settings } from "../bridge";
import type { Backup } from "../core/types";
import { isNative } from "../local";
import { PRESET_MINUTES_MAX, PRESET_NAME_MAX, type Preset } from "../presets";
import { confirmIn } from "./confirm";
import { button, el, field } from "./dom";
import { Panel } from "./panel";

/** Form for a new preset timer. */
export class PresetPanel extends Panel {
  private form = el("form");
  private name = el("input");

  constructor(onSubmit: (values: Omit<Preset, "id">) => void) {
    super("New timer");
    this.name.type = "text";
    this.name.maxLength = PRESET_NAME_MAX;
    this.name.placeholder = "e.g. Tea";
    const minutes = el("input");
    minutes.type = "number";
    minutes.min = "1";
    minutes.max = String(PRESET_MINUTES_MAX);
    minutes.defaultValue = "10";
    const breaks = el("input");
    breaks.type = "checkbox";

    const grid = el("div", "settings-grid");
    const fields: [string, string, HTMLInputElement][] = [
      ["name", "Name", this.name],
      ["minutes", "Minutes", minutes],
      ["breaks", "Follow with a break", breaks],
    ];
    for (const [key, text, input] of fields) {
      const label = el("label", "", text);
      input.id = `preset-${key}`;
      label.htmlFor = input.id;
      input.required = input !== breaks;
      grid.append(label, input);
    }
    this.name.addEventListener("input", () => this.name.setCustomValidity(""));
    const hint = el("p", "hint", "With a break, it counts as work and is logged like Focus.");
    const save = el("button", "ctl panel-action", "Add");
    save.type = "submit";
    this.form.append(grid, hint, save);
    this.form.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = this.name.value.trim();
      if (!name) { // `required` accepts spaces
        this.name.setCustomValidity("Give the timer a name");
        this.name.reportValidity();
        return;
      }
      onSubmit({ name, minutes: Number(minutes.value), breaks: breaks.checked });
      this.close();
    });
    this.body.append(this.form);
  }

  openWith(): void {
    this.form.reset();
    this.open(this.name);
  }
}

export interface BackgroundChoice {
  id: string;
  name: string;
  src: string;
}

/** A sprite sheet; the thumbnail shows its first frame (standing, facing the viewer). */
export interface SpriteChoice {
  id: string;
  name: string;
  src: string;
  /** Clean-shaven sheet, when the sprite has a mustache to remove. */
  shavenSrc?: string;
  frameWidth: number;
  frameHeight: number;
}

/** A row of pixel thumbnails with the selected item's name in the heading. */
class Picker {
  readonly head: HTMLDivElement;
  readonly grid: HTMLDivElement;
  private name: HTMLSpanElement;
  private buttons = new Map<string, HTMLButtonElement>();

  constructor(
    label: string,
    private choices: { id: string; name: string }[],
    gridClass: string,
    thumb: (choice: { id: string; name: string }) => HTMLElement,
    onPick: (id: string) => void,
  ) {
    this.head = el("div", "bg-head", `${label}: `);
    this.name = el("span", "bg-name");
    this.head.append(this.name);
    this.grid = el("div", gridClass);
    for (const choice of choices) {
      const b = el("button", "bg-thumb");
      b.type = "button";
      b.title = choice.name;
      b.append(thumb(choice));
      b.addEventListener("click", () => {
        this.select(choice.id);
        onPick(choice.id);
      });
      this.grid.append(b);
      this.buttons.set(choice.id, b);
    }
  }

  select(id: string): void {
    for (const [choiceId, b] of this.buttons) b.classList.toggle("selected", choiceId === id);
    this.name.textContent = this.choices.find((c) => c.id === id)?.name ?? "";
  }
}

/** What the Data section's buttons do. */
export interface DataActions {
  backUp: () => void;
  /** Reads and checks the file; undefined if it can't be used (the user has been told). */
  readBackup: (file: File) => Promise<Backup | undefined>;
  restore: (backup: Backup) => void;
  exportCsv: () => void;
  saveLog: () => void;
}

type NumberKey = "frameWidth" | "workMinutes" | "shortMinutes" | "longMinutes" | "longEvery";
type BoolKey = "autoStartBreaks" | "autoStartWork" | "sound" | "mustache";

export class SettingsPanel extends Panel {
  private inputs = new Map<keyof Settings, HTMLInputElement>();

  private bgPicker: Picker;
  private spritePicker: Picker;
  private spriteThumbs = new Map<SpriteChoice, HTMLElement>();

  /** onChange fires live on every edit so the border, background and sprite preview instantly. */
  constructor(
    private onChange: (values: Partial<Settings>) => void,
    private data: DataActions,
    backgrounds: BackgroundChoice[] = [],
    sprites: SpriteChoice[] = [],
  ) {
    super("Settings");

    // Background picker: pixel thumbnails, tap to switch.
    this.bgPicker = new Picker("Background", backgrounds, "bg-grid", (choice) => {
      const img = el("img");
      img.src = (choice as BackgroundChoice).src;
      img.alt = choice.name;
      return img;
    }, (id) => this.onChange({ background: id }));
    if (backgrounds.length > 1) this.body.append(this.bgPicker.head, this.bgPicker.grid);

    // Sprite picker: the first frame of each sheet, scaled up crisply.
    this.spritePicker = new Picker("Sprite", sprites, "sprite-grid", (choice) => {
      const { src, frameWidth, frameHeight } = choice as SpriteChoice;
      const face = el("div", "sprite-thumb");
      face.style.backgroundImage = `url("${src}")`;
      this.spriteThumbs.set(choice as SpriteChoice, face);
      face.style.setProperty("--fw", String(frameWidth));
      face.style.setProperty("--fh", String(frameHeight));
      face.setAttribute("role", "img");
      face.setAttribute("aria-label", choice.name);
      return face;
    }, (id) => this.onChange({ sprite: id }));
    if (sprites.length > 1) this.body.append(this.spritePicker.head, this.spritePicker.grid);
    if (sprites.some((s) => s.shavenSrc)) {
      const row = el("div", "settings-grid sprite-options");
      const mustache = this.field(row, "mustache", "Mustache", "checkbox");
      mustache.addEventListener("change", () => {
        this.showMustache(mustache.checked);
        this.onChange({ mustache: mustache.checked });
      });
      this.body.append(row);
    }

    const grid = el("div", "settings-grid");

    const color = this.field(grid, "frameColor", "Border color", "color");
    color.addEventListener("input", () => this.onChange({ frameColor: color.value }));

    const presets = el("div", "swatches");
    for (const c of ["#000000", "#f4f4f4", "#7e2553", "#1d2b53", "#b8860b", "#2e5e3e"]) {
      const b = el("button", "swatch");
      b.type = "button";
      b.style.background = c;
      b.title = c;
      b.addEventListener("click", () => {
        color.value = c;
        this.onChange({ frameColor: c });
      });
      presets.append(b);
    }
    grid.append(el("span"), presets);

    const numbers: [NumberKey, string, number, number][] = [
      ["frameWidth", "Border width (px)", 0, 40],
      ["workMinutes", "Focus (min)", 1, 180],
      ["shortMinutes", "Short break (min)", 1, 60],
      ["longMinutes", "Long break (min)", 1, 120],
      ["longEvery", "Long break every", 2, 12],
    ];
    for (const [key, label, min, max] of numbers) {
      const input = this.field(grid, key, label, "number");
      input.min = String(min);
      input.max = String(max);
      input.addEventListener("change", () => {
        const v = Math.min(max, Math.max(min, Number(input.value) || min));
        input.value = String(v);
        this.onChange({ [key]: v });
      });
    }

    const bools: [BoolKey, string][] = [
      ["autoStartBreaks", "Auto-start breaks"],
      ["autoStartWork", "Auto-start work after a break"],
      ["sound", "Chime at phase end"],
    ];
    for (const [key, label] of bools) {
      const input = this.field(grid, key, label, "checkbox");
      input.addEventListener("change", () => this.onChange({ [key]: input.checked }));
    }

    if (isNative()) {
      const on = this.field(grid, "reminderOn", "Morning reminder", "checkbox");
      const time = this.field(grid, "reminderTime", "Reminder time", "time");
      on.addEventListener("change", () => this.onChange({ reminderOn: on.checked }));
      time.addEventListener("change", () => {
        if (time.value) this.onChange({ reminderTime: time.value });
      });
    }

    const done = button("ctl panel-action", "Done", () => this.close());
    this.body.append(grid, el("p", "hint", "Changes save automatically<span class=\"keys-hint\"> &middot; Esc to close</span>"), this.dataSection(), done);
  }

  private dataSection(): HTMLElement {
    const section = el("section", "data-section");
    const file = el("input");
    file.type = "file";
    file.accept = ".json,application/json";
    file.hidden = true;
    const actions = el("div");
    file.addEventListener("change", async () => {
      const picked = file.files?.[0];
      file.value = ""; // so the same file can be picked again
      const backup = picked && (await this.data.readBackup(picked));
      if (!backup) return;
      const when = new Date(backup.exportedAt * 1000).toLocaleString();
      confirmIn(
        actions,
        `Replace everything with the backup from ${when}? It has ${backup.tasks.length} tasks and ${backup.sessions.length} sessions. What is in the app now will be gone.`,
        "Replace",
        () => this.data.restore(backup),
      );
      actions.scrollIntoView({ block: "nearest" });
    });
    const row = el("div", "button-row start");
    row.append(
      button("ctl", "Back up", this.data.backUp),
      button("ctl", "Restore", () => file.click()),
      button("ctl", "Export CSV", this.data.exportCsv),
      button("ctl", "Save error log", this.data.saveLog),
    );
    actions.append(row);
    section.append(el("h3", "", "Data"), actions, file);
    return section;
  }

  private field(grid: HTMLElement, key: keyof Settings, label: string, type: string): HTMLInputElement {
    const input = field(grid, `setting-${key}`, label, el("input"));
    input.type = type;
    this.inputs.set(key, input);
    return input;
  }

  /** Point each sprite thumbnail at its mustache or clean-shaven sheet. */
  private showMustache(on: boolean): void {
    for (const [choice, face] of this.spriteThumbs) {
      face.style.backgroundImage = `url("${on || !choice.shavenSrc ? choice.src : choice.shavenSrc}")`;
    }
  }

  openWith(settings: Settings): void {
    this.bgPicker.select(settings.background);
    this.spritePicker.select(settings.sprite);
    this.showMustache(settings.mustache);
    for (const [key, input] of this.inputs) {
      const v = settings[key];
      if (input.type === "checkbox") input.checked = Boolean(v);
      else input.value = String(v);
    }
    this.open();
  }
}
