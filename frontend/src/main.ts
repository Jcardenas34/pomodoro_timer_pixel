import "@fontsource/oswald/700.css";
import "@fontsource/press-start-2p/400.css";
import "./styles.css";

import { AndroidShell } from "./android";
import { connect, type Asset, type BackgroundMeta, type Settings, type SpriteMeta } from "./bridge";
import { parseBackup } from "./core/backup";
import { sessionsCsv } from "./core/csv";
import { dayOf } from "./core/days";
import type { Task } from "./core/types";
import { ErrorReporter } from "./errors";
import { FlipClock } from "./flipclock";
import { isNative } from "./local";
import { onTasksChanged } from "./native";
import { Scene } from "./scene";
import { chime } from "./sound";
import { activePreset, FOCUS_ID } from "./presets";
import { SessionLog } from "./session-log";
import { TaskStore } from "./task-store";
import { BREAK_NAME, PomodoroTimer, TOGGLE_LABEL } from "./timer";
import { button, el, keyboardFocus } from "./ui/dom";
import { HistoryPanel } from "./ui/history-panel";
import { PresetMenu } from "./ui/preset-menu";
import { PresetPanel, SettingsPanel, type DataActions } from "./ui/panels";
import { SuggestPanel } from "./ui/suggest-panel";
import { TaskPanel } from "./ui/task-panel";
import { Toast } from "./ui/toast";

const CONTROLS_HIDE_MS = 3000;

/** After any date the app will see; for "all sessions". */
const END_OF_TIME = 1e11;

async function boot(): Promise<void> {
  const api = await connect();
  const reporter = new ErrorReporter((message) => api.log_error(message));
  reporter.install();
  const toast = new Toast();
  const guard = reporter.guard((message) => toast.show(message));
  const state = await api.get_state();
  let settings: Settings = state.settings;
  /** What the user is working on. The name is kept for the widget and for when the list isn't loaded. */
  let task: Pick<Task, "id" | "name"> | null = null;
  const today = () => dayOf(new Date());
  const store = new TaskStore(api, guard);
  const log = new SessionLog(api, guard, () => android?.save());

  // --- DOM -------------------------------------------------------------
  const app = document.getElementById("app")!;
  const frame = document.createElement("div");
  frame.id = "frame";
  const scene = new Scene();
  const clock = new FlipClock();
  const center = document.createElement("div");
  center.className = "center";
  // Start/pause and reset are always on screen; everything else lives in the auto-hiding bar.
  const transport = document.createElement("div");
  transport.className = "transport";
  const taskBar = el("div", "task-bar");
  const caption = el("span", "task-caption");
  const doneButton = button("ctl", "Done", () => {
    const current = task && store.byId(task.id);
    if (current) void finishTask(current);
  });
  const doNowButton = button("ctl ctl-now", "Do now", () => suggestPanel.openNow());
  doNowButton.title = "Suggest what to work on (D)";
  const addButton = button("ctl", "+ Task", () => taskPanel.openList(true));
  addButton.title = "Add a task (A)";
  taskBar.append(caption, doneButton, doNowButton, addButton);
  center.append(clock.el, transport, taskBar);
  const announcer = el("div", "sr-only");
  announcer.setAttribute("aria-live", "polite");

  const controls = document.createElement("div");
  controls.className = "controls";
  type ButtonSpec = [id: string, title: string, key: string, action: () => void];
  const transportButtons: ButtonSpec[] = [
    ["play", "Start / pause", "Space", () => timer.toggle()],
    ["reset", "Reset", "R", () => timer.reset()],
  ];
  const barButtons: ButtonSpec[] = [
    ["skip", "Skip phase", "N", () => timer.skip()],
    ["tasks", "Tasks", "T", () => openTasks()],
    ["history", "History", "H", () => void historyPanel.openHistory()],
    ["settings", "Settings", "S", () => settingsPanel.openWith(settings)],
    ["full", "Full screen", "F", () => void api.toggle_fullscreen()],
  ];
  // Android is always immersive full screen, so there is nothing to toggle.
  if (isNative()) barButtons.pop();
  function makeButton([id, title, key, action]: ButtonSpec): HTMLButtonElement {
    const b = document.createElement("button");
    b.className = `ctl ctl-${id}`;
    b.title = `${title} (${key})`;
    b.innerHTML = `<span class="ctl-label">${title}</span><kbd>${key}</kbd>`;
    b.addEventListener("click", () => {
      if (!keyboardFocus(b)) b.blur(); // or Space would press it again instead of starting the timer
      action();
    });
    return b;
  }
  const [playButton, resetButton] = transportButtons.map(makeButton);
  const playLabel = playButton.querySelector(".ctl-label")!;
  const presetMenu = new PresetMenu({
    onPick: (id) => {
      if (id === activePreset(settings).id && timer.phase === "work") return; // already there
      selectPreset({ preset: id });
    },
    onRemove: (id) => {
      const presets = settings.presets.filter((p) => p.id !== id);
      if (id === settings.preset) selectPreset({ presets, preset: FOCUS_ID });
      else saveSettings({ presets });
      presetMenu.render(settings);
    },
    onOpen: () => presetMenu.openWith(settings),
    onAdd: () => presetPanel.openWith(),
  });
  const presetPanel = new PresetPanel((values) => {
    const added = { id: `p${Date.now().toString(36)}`, ...values };
    selectPreset({ presets: [...settings.presets, added], preset: added.id });
  });
  transport.append(playButton, presetMenu.el, resetButton);
  controls.append(...barButtons.map(makeButton));

  const taskPanel = new TaskPanel(store, {
    today,
    currentId: () => task?.id ?? null,
    onPick: setTask,
    onDone: (t) => void finishTask(t),
  });
  const suggestPanel = new SuggestPanel(store, {
    today,
    presetMinutes: () => activePreset(settings).minutes,
    focusMinutes: () => (activePreset(settings).breaks ? activePreset(settings).minutes : settings.workMinutes),
    onStart: startTask,
    onDone: (t) => void finishTask(t),
  });
  const historyPanel = new HistoryPanel(api, store, guard, today);
  const backgrounds = state.assets.filter((a) => a.kind === "background") as Asset<BackgroundMeta>[];
  const allSprites = state.assets.filter((a) => a.kind === "sprite" && a.active) as Asset<SpriteMeta>[];
  const sprites = allSprites.filter((s) => !s.meta.base); // variants are reached through their base
  const shavenOf = (id: string) => allSprites.find((s) => s.meta.base === id && s.meta.mustache === false);
  const chosenSprite = (id: string) => {
    const base = sprites.find((s) => s.id === id) ?? sprites[0];
    return base && !settings.mustache ? (shavenOf(base.id) ?? base) : base;
  };
  const settingsPanel = new SettingsPanel(
    (values) => {
      settings = { ...settings, ...values };
      applySettings();
      if (values.background) {
        const picked = backgrounds.find((b) => b.id === values.background);
        if (picked) void scene.setBackground(picked);
      }
      if (values.sprite !== undefined || values.mustache !== undefined) {
        const picked = chosenSprite(settings.sprite);
        if (picked) void scene.setSprites([picked]);
      }
      storeSettings(values);
    },
    dataActions(),
    backgrounds,
    sprites.map((s) => ({
      id: s.id,
      name: s.name,
      src: s.src,
      shavenSrc: shavenOf(s.id)?.src,
      frameWidth: s.meta.frameWidth,
      frameHeight: s.meta.frameHeight,
    })),
  );

  const panels = [taskPanel, suggestPanel, historyPanel, settingsPanel, presetPanel];
  const overlays = [...panels, presetMenu];
  /** Escape or Android back: leave a sub-view or close what is open; false if nothing was. */
  function closeOverlays(): boolean {
    if (panels.some((p) => p.isOpen && p.back())) return true;
    const wasOpen = overlays.some((o) => o.isOpen);
    for (const o of overlays) o.close();
    return wasOpen;
  }

  frame.append(scene.canvas, center, controls, ...panels.map((p) => p.el), toast.el, announcer);
  app.append(frame);

  // --- timer -----------------------------------------------------------
  const timerConfig = () => ({
    workMinutes: activePreset(settings).minutes,
    breaks: activePreset(settings).breaks,
    shortMinutes: settings.shortMinutes,
    longMinutes: settings.longMinutes,
    longEvery: settings.longEvery,
    autoStartBreaks: settings.autoStartBreaks,
    autoStartWork: settings.autoStartWork,
  });
  // performance.now() stops while an Android phone sleeps; wall-clock time keeps the deadline honest.
  const timer = new PomodoroTimer(timerConfig(), isNative() ? () => Date.now() : undefined);
  const android = await AndroidShell.setup({
    timer,
    getSession: () => ({ sessionId: log.id, taskId: task?.id ?? null, task: task?.name ?? "" }),
    setSession: (s) => {
      log.adopt(s.sessionId);
      task = s.taskId === null ? null : { id: s.taskId, name: s.task };
    },
    onResume: () => void store.load(),
    closePanel: closeOverlays,
  });
  const playChime = (kind: "work" | "break") => {
    if (settings.sound) chime(kind);
  };

  function storeSettings(values: Partial<Settings>): void {
    void guard("save your settings", () => api.save_settings(values)).then(() => android?.refreshWidget());
  }

  function saveSettings(values: Partial<Settings>): void {
    settings = { ...settings, ...values };
    storeSettings(values);
  }

  /** Save a change of preset and put its timer on the clock, ready to start. */
  function selectPreset(values: Partial<Settings>): void {
    saveSettings(values);
    timer.select(timerConfig());
  }

  // --- tasks -----------------------------------------------------------
  function openTasks(): void {
    // Typing is the likely next step at a desk; on a phone it would hide the list behind the keyboard.
    taskPanel.openList(!window.matchMedia("(pointer: coarse)").matches);
  }

  /** The session being timed belongs to a task finished meanwhile, so it stays there. */
  let sessionSettled = false;

  /** Work on another task. A session already being timed moves to it as a whole. */
  function setTask(t: Task | null): void {
    if (t?.id === task?.id) return;
    task = t && { id: t.id, name: t.name };
    if (timer.phase === "work" && !sessionSettled) log.reassign(task?.id ?? null, timer.elapsedMs());
    android?.save();
  }

  /** "Do now" said yes: end what was running, then start a focus session on this task. */
  function startTask(t: Task): void {
    if (t.id === task?.id && timer.phase === "work" && timer.status !== "idle" && activePreset(settings).breaks) {
      timer.start(); // already on it: just make sure it isn't paused
      return;
    }
    if (!activePreset(settings).breaks) selectPreset({ preset: FOCUS_ID });
    else timer.select(timerConfig());
    task = { id: t.id, name: t.name };
    timer.start();
  }

  async function finishTask(t: Task): Promise<void> {
    if (!(await store.save({ id: t.id, doneAt: Math.floor(Date.now() / 1000) }))) return;
    const wasCurrent = task?.id === t.id;
    if (wasCurrent) {
      task = null;
      sessionSettled = true;
      android?.save();
    }
    toast.show("Done. Nice work.", {
      label: "Undo",
      run: () => {
        void store.save({ id: t.id, doneAt: null });
        if (wasCurrent && !task) {
          task = { id: t.id, name: t.name };
          sessionSettled = false;
          android?.save();
        }
      },
    });
    if (wasCurrent && !panels.some((p) => p.isOpen)) suggestPanel.openNow();
  }

  store.onChange = () => {
    if (task) {
      const current = store.byId(task.id);
      if (!current) setTask(null); // deleted
      else if (current.name !== task.name) {
        task = { id: current.id, name: current.name };
        android?.save();
      }
    }
    for (const p of [taskPanel, suggestPanel, historyPanel]) if (p.isOpen) p.render();
    android?.refreshWidget(); // it shows a suggestion
  };
  onTasksChanged(() => void store.load());

  // --- backup and export -------------------------------------------------
  function dataActions(): DataActions {
    const saveFile = async (what: string, name: string, mime: string, make: () => Promise<string>) => {
      const saved = await guard(what, async () => api.save_file(name, mime, await make()));
      if (saved) toast.show(`Saved ${name}`);
    };
    return {
      backUp: () => void saveFile("make a backup", `pixel-pomodoro-${today()}.json`, "application/json", async () => {
        await log.settled();
        return JSON.stringify(await api.export_backup(), null, 1);
      }),
      exportCsv: () => void saveFile("export your sessions", `pixel-pomodoro-${today()}.csv`, "text/csv", async () =>
        sessionsCsv(await api.list_sessions(0, END_OF_TIME), await api.list_tasks())),
      saveLog: () => void saveFile("save the error log", `pixel-pomodoro-log-${today()}.txt`, "text/plain", async () =>
        (await api.get_log()) || "No errors logged."),
      readBackup: async (file) => {
        toast.hide(); // it may be about the previous file
        try {
          return parseBackup(await file.text());
        } catch (error) {
          toast.show(error instanceof Error ? error.message : "Could not read this file");
          return undefined;
        }
      },
      restore: async (backup) => {
        await log.settled();
        const ok = await guard("restore the backup", async () => (await api.import_backup(backup), true));
        if (!ok) return;
        // The running session's id means something else in the restored data, so forget it.
        log.adopt(null);
        task = null;
        timer.select(timerConfig());
        await guard("reset the timer", async () => android?.flush());
        location.reload();
      },
    };
  }

  // Only work phases are logged, and not one-off timers: that is the time spent on a task.
  timer.on((e) => {
    if (e.type === "complete") {
      playChime(e.phase === "work" ? "break" : "work");
      if (e.phase === "work" && !timerConfig().breaks) announcer.textContent = `${activePreset(settings).name} done`;
    }
    if (e.phase !== "work") return;
    sessionSettled = false;
    if (e.type === "start") {
      if (activePreset(settings).breaks) log.start(task?.id ?? null);
      return;
    }
    log.end(e.elapsedMs, e.type === "complete");
    if (task) void log.settled().then(() => store.load()); // its time so far has grown
  });

  let rendered = "";
  /** Runs every frame, so it leaves the DOM alone unless something it shows has changed. */
  function renderTransport(): void {
    const next = [timer.phase, timer.status, task?.id, task?.name, activePreset(settings).name].join("|");
    if (next === rendered) return;
    rendered = next;
    playLabel.textContent = TOGGLE_LABEL[timer.status];
    const label = timer.phase === "work" ? activePreset(settings).name : BREAK_NAME[timer.phase];
    presetMenu.setLabel(label);
    if (transport.dataset.phase && transport.dataset.phase !== timer.phase) announcer.textContent = label.toLowerCase();
    transport.dataset.phase = timer.phase;
    resetButton.disabled = timer.status === "idle";
    caption.textContent = task?.name ?? "";
    caption.hidden = doneButton.hidden = !task;
  }

  function applySettings(): void {
    frame.style.setProperty("--frame-color", settings.frameColor);
    frame.style.setProperty("--frame-width", `${settings.frameWidth}px`);
    timer.configure(timerConfig());
  }

  // --- scene assets ----------------------------------------------------
  const bg = backgrounds.find((b) => b.id === settings.background) ?? backgrounds[0];
  if (bg) await scene.setBackground(bg);
  const sprite = chosenSprite(settings.sprite);
  await scene.setSprites(sprite ? [sprite] : []);

  applySettings();
  await store.load();

  // --- layout ----------------------------------------------------------
  /** Panels fill the part of the window the on-screen keyboard leaves free. */
  function fitWindow(): void {
    const view = window.visualViewport;
    frame.style.setProperty("--view-height", `${view?.height ?? window.innerHeight}px`);
    frame.style.setProperty("--view-top", `${view?.offsetTop ?? 0}px`);
    scene.fit(window.innerWidth, window.innerHeight);
  }
  window.addEventListener("resize", fitWindow);
  window.visualViewport?.addEventListener("resize", () => {
    fitWindow();
    const field = document.activeElement;
    if (field instanceof HTMLInputElement) field.scrollIntoView({ block: "nearest" });
  });
  window.visualViewport?.addEventListener("scroll", fitWindow);
  fitWindow();

  // --- input -----------------------------------------------------------
  let hideTimer = 0;
  /** Show the cursor, and keep the bar up if it is already open. */
  function wake(): void {
    frame.classList.remove("idle");
    clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      frame.classList.add("idle");
      frame.classList.remove("bar-open");
    }, CONTROLS_HIDE_MS);
  }
  function showBar(): void {
    frame.classList.add("bar-open");
    wake();
  }
  window.addEventListener("mousemove", wake);
  // click, not pointerdown: revealing the bar mid-tap would let the same tap press a button in it.
  window.addEventListener("click", (e) => {
    const path = e.composedPath();
    if (presetMenu.isOpen && !path.includes(presetMenu.el)) {
      presetMenu.close();
      return;
    }
    if ([transport, taskBar, toast.el, ...panels.map((p) => p.el)].some((el) => path.includes(el))) return;
    showBar();
  });
  controls.addEventListener("focusin", showBar); // reached with Tab
  showBar(); // once at launch, so new users see what is there

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeOverlays();
      return;
    }
    if (overlays.some((o) => o.isOpen) || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.key === " " || e.key === "Enter") && keyboardFocus()) return; // presses the focused button
    const actions: Record<string, () => void> = {
      " ": () => timer.toggle(),
      r: () => timer.reset(),
      n: () => timer.skip(),
      p: () => presetMenu.openWith(settings),
      t: openTasks,
      a: () => taskPanel.openList(true),
      d: () => suggestPanel.openNow(),
      h: () => void historyPanel.openHistory(),
      s: () => settingsPanel.openWith(settings),
      f: () => void api.toggle_fullscreen(),
    };
    const action = actions[e.key.toLowerCase()];
    if (action) {
      e.preventDefault();
      action();
    }
  });

  // --- main loop -------------------------------------------------------
  // The scene advances by real elapsed time in fixed sub-steps, so a slow renderer
  // makes motion choppier but never slower. Only gaps over MAX_FRAME_S (a hidden or
  // sleeping window) are clamped, so sprites don't teleport on wake.
  const SIM_STEP_S = 1 / 30;
  const MAX_FRAME_S = 0.5;
  let last = performance.now();
  function frameLoop(now: number): void {
    let dt = Math.min(MAX_FRAME_S, Math.max(0, (now - last) / 1000));
    last = now;
    if (!android || android.mayTick) timer.tick();
    clock.show(timer.remainingMs());
    renderTransport();
    while (dt > 0) {
      const step = Math.min(SIM_STEP_S, dt);
      scene.update(step);
      dt -= step;
    }
    scene.draw();
    android?.sync();
    requestAnimationFrame(frameLoop);
  }
  requestAnimationFrame(frameLoop);
}

void boot();
