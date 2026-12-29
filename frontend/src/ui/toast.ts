import { button, el, text } from "./dom";

const SHOW_MS = 6000;

/** A short message at the top of the screen that goes away by itself and blocks nothing. */
export class Toast {
  readonly el = el("div", "toast");
  private timer = 0;

  constructor() {
    this.el.setAttribute("role", "status");
    this.el.hidden = true;
  }

  show(message: string, action?: { label: string; run: () => void }): void {
    this.el.replaceChildren(text("span", "", message));
    if (action) {
      this.el.append(button("ctl", action.label, () => {
        this.hide();
        action.run();
      }));
    }
    this.el.hidden = false;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.hide(), SHOW_MS);
  }

  hide(): void {
    this.el.hidden = true;
  }
}
