import { button, el, text } from "./dom";

/** Replaces `host`'s content with a question until the user answers. */
export function confirmIn(host: HTMLElement, question: string, yes: string, onYes: () => void): void {
  const before = [...host.childNodes];
  const restore = () => host.replaceChildren(...before);
  const row = el("div", "button-row");
  const no = button("ctl", "Cancel", restore);
  row.append(no, button("ctl danger", yes, () => {
    restore();
    onYes();
  }));
  host.replaceChildren(text("p", "confirm-text", question), row);
  no.focus();
}
