import { el, rememberFocus, text } from "./dom";

let nextId = 0;

/** A centered modal panel. Only one is open at a time. */
export class Panel {
  readonly el = el("div", "panel");
  protected box = el("div", "panel-box");
  protected body = el("div", "panel-body");
  private title: HTMLHeadingElement;
  private restoreFocus = () => {};

  constructor(title: string) {
    this.el.hidden = true;
    this.title = text("h2", "", title);
    this.title.id = `panel-title-${nextId++}`;
    this.title.tabIndex = -1;
    this.box.setAttribute("role", "dialog");
    this.box.setAttribute("aria-modal", "true");
    this.box.setAttribute("aria-labelledby", this.title.id);
    this.box.append(this.title, this.body);
    this.el.append(this.box);
    // Close on click, not pointerdown: the panel must still be there when the tap ends, or the tap
    // lands on the timer buttons underneath. The press has to start on the backdrop too, so
    // dragging a text selection out of the input doesn't close the panel.
    let pressedBackdrop = false;
    this.el.addEventListener("pointerdown", (e) => {
      pressedBackdrop = e.target === this.el;
    });
    this.el.addEventListener("click", (e) => {
      if (e.target === this.el && pressedBackdrop) this.close();
    });
    this.el.addEventListener("keydown", (e) => {
      if (e.key === "Tab") this.trapTab(e);
    });
  }

  get isOpen(): boolean {
    return !this.el.hidden;
  }

  /** Show the panel and focus `first`, or the title so screen readers announce it. */
  open(first?: HTMLElement): void {
    if (!this.isOpen) this.restoreFocus = rememberFocus();
    this.el.hidden = false;
    this.box.scrollTop = 0;
    (first ?? this.title).focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.el.hidden = true;
    this.restoreFocus();
  }

  /** Escape or Android back: leave a sub-view and return true, or false to have the panel closed. */
  back(): boolean {
    return false;
  }

  protected focusTitle(): void {
    this.title.focus();
  }

  private trapTab(e: KeyboardEvent): void {
    const items = [...this.box.querySelectorAll<HTMLElement>("button, input, select, summary, a[href]")].filter(
      (i) => !(i as HTMLButtonElement).disabled && i.offsetParent !== null,
    );
    const first = items[0];
    const last = items[items.length - 1];
    if (!first) return;
    const at = document.activeElement;
    if (e.shiftKey ? at === first || at === this.title : at === last) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  }
}
