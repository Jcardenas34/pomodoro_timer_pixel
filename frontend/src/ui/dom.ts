/** `html` is for fixed markup only. Anything the user typed goes through `text`. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", html = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (html) e.innerHTML = html;
  return e;
}

export function text<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, content: string): HTMLElementTagNameMap[K] {
  const e = el(tag, className);
  e.textContent = content;
  return e;
}

export function button(className: string, label: string, onClick: () => void): HTMLButtonElement {
  const b = text("button", className, label);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

/** A label and its input, added to a settings grid. */
export function field<T extends HTMLElement>(grid: HTMLElement, id: string, label: string, input: T): T {
  const l = text("label", "", label);
  l.htmlFor = input.id = id;
  grid.append(l, input);
  return input;
}

/** True if the user is on the keyboard, so focus should be managed for them. */
export function keyboardFocus(e: Element | null = document.activeElement): boolean {
  return e !== null && e !== document.body && e.matches(":focus-visible");
}

/**
 * Remembers what has focus, and returns a function that puts it back. Only for keyboard users:
 * after a mouse click, focus on a button would make Space press it instead of starting the timer.
 */
export function rememberFocus(): () => void {
  const from = document.activeElement;
  const keyboard = keyboardFocus(from);
  return () => {
    if (keyboard && from instanceof HTMLElement && from.isConnected) from.focus();
    else (document.activeElement as HTMLElement | null)?.blur();
  };
}
