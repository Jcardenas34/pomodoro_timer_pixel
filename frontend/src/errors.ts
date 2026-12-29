/** Runs a backend call; on failure logs it, tells the user and returns undefined. */
export type Guard = <T>(what: string, run: () => Promise<T>) => Promise<T | undefined>;

const MAX_PER_MINUTE = 5;

/** Forwards errors to the on-device log, without letting a repeating one flood it. */
export class ErrorReporter {
  private recent: { at: number; text: string }[] = [];

  constructor(
    private write: (message: string) => Promise<void>,
    private now: () => number = () => Date.now(),
  ) {}

  report(where: string, error: unknown): void {
    const e = error instanceof Error ? error : null;
    // Only the first stack line: enough to find the place, and the page's data stays out of it.
    const at = e?.stack?.split("\n").find((l) => l.trim().startsWith("at "))?.trim() ?? "";
    const text = `${where}: ${e ? `${e.name}: ${e.message}` : String(error)} ${at}`.trim().slice(0, 400);
    this.recent = this.recent.filter((r) => this.now() - r.at < 60_000);
    if (this.recent.length >= MAX_PER_MINUTE || this.recent.some((r) => r.text === text)) return;
    this.recent.push({ at: this.now(), text });
    void this.write(text).catch(() => {}); // nowhere left to report to
  }

  /** Also catch what nothing else handles. */
  install(): void {
    window.addEventListener("error", (e) => this.report("page", e.error ?? e.message));
    window.addEventListener("unhandledrejection", (e) => this.report("promise", e.reason));
  }

  guard(tellUser: (message: string) => void): Guard {
    return async (what, run) => {
      try {
        return await run();
      } catch (error) {
        this.report(`could not ${what}`, error);
        tellUser(`Could not ${what}`);
        return undefined;
      }
    };
  }
}
