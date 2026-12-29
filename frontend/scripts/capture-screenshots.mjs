// Captures the README screenshots from the browser-only build (src/local.ts backend).
//
//   cd backend && python -m pomodoro --export-demo ../frontend/public/demo
//   cd ../frontend && npm run build && npm run screenshots
//
// Writes PNGs to docs/screenshots/ and raw GIF frames to docs/screenshots/.frames/,
// which scripts/make-hero-gif.py turns into hero.gif.
import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const FRONTEND = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(FRONTEND, "../docs/screenshots");
const FRAMES = join(OUT, ".frames");
const PORT = Number(process.env.PORT ?? 4189);
const URL = `http://localhost:${PORT}/`;
const TASK = "Polish the README";
const HERO_CITIES = ["fuji", "london", "uppsala", "paris"];
const HERO_SECONDS_PER_CITY = 3;
const HERO_FPS = 12;

const manifest = JSON.parse(await readFile(join(FRONTEND, "dist/demo/manifest.json"), "utf8"));
const backgrounds = manifest.filter((a) => a.kind === "background");
const nameOf = (city) => backgrounds.find((b) => b.id === `builtin:${city}`).name;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startServer() {
  const proc = spawn(process.execPath, [join(FRONTEND, "node_modules/vite/bin/vite.js"), "preview", "--port", String(PORT), "--strictPort"], {
    cwd: FRONTEND,
    stdio: "ignore",
  });
  // If the port is taken this process exits, and whatever answers there is not this build.
  for (let i = 0; i < 60; i++) {
    await sleep(250);
    if (proc.exitCode !== null) break;
    try {
      if ((await fetch(URL)).ok) return proc;
    } catch {
      /* not up yet */
    }
  }
  proc.kill();
  throw new Error("vite preview did not start");
}

/** Opens the app with `settings` seeded into the local backend's store. */
async function openApp(context, settings = {}, data = null) {
  await context.addInitScript(([s, d]) => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("settings", JSON.stringify(s));
      if (d) localStorage.setItem("data", JSON.stringify(d));
      sessionStorage.setItem("seeded", "1");
    }
  }, [settings, data]);
  const page = await context.newPage();
  await page.goto(URL);
  // The label is drawn by the first frame, when the page is ready for key presses.
  await page.waitForFunction(() => document.querySelector(".phase-name")?.textContent);
  await page.evaluate(() => document.fonts.ready);
  await sleep(800); // first sprite steps + effect particles
  return page;
}

/** Made-up tasks and a week of sessions, for the shots of Do now and History. */
function sampleData() {
  const now = Math.floor(Date.now() / 1000);
  const tomorrow = new Date(Date.now() + 86_400_000);
  const due = [tomorrow.getFullYear(), tomorrow.getMonth() + 1, tomorrow.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  const names = [["Draft chapter 3", "Book"], ["Fix the garden gate", "Home"], ["Practice scales", "Piano"], ["Outline chapter 4", "Book"]];
  const tasks = names.map(([name, project], i) => ({
    id: i + 1, name, project, priority: i === 0 ? 1 : 0, due: i === 0 ? due : null, estimate: i === 0 ? 8 : null,
    createdAt: now - 6 * 86400, doneAt: null, snoozedUntil: null,
  }));
  const sessions = [1, 1, 2, 3, 1, 4, 1, 2, 1, 4, 3, 1].map((taskId, i) => {
    const startedAt = now - 600 - (i + 1) * 1800;
    return { id: i + 1, taskId, startedAt, endedAt: startedAt + 1500, seconds: 1500, completed: true };
  });
  return { tasks, sessions };
}

async function setTask(page, task) {
  await page.keyboard.press("a");
  await page.keyboard.type(task);
  await page.keyboard.press("Enter");
  await page.click(".task-pick"); // work on it, which closes the panel
}

async function pickBackground(page, city) {
  await page.keyboard.press("s");
  await page.click(`.bg-thumb[title="${nameOf(city)}"]`);
  await page.keyboard.press("Escape");
}

/** Waits for the control bar to auto-hide so the shot is clean. */
async function waitIdle(page) {
  await page.waitForSelector("#frame.idle", { timeout: 10_000 });
  await sleep(400); // fade-out transition
}

const server = await startServer();
const browser = await chromium.launch();
try {
  await rm(FRAMES, { recursive: true, force: true });
  await mkdir(FRAMES, { recursive: true });

  // --- desktop gallery: one still per scene ------------------------------
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await openApp(desktop);
  await setTask(page, TASK);
  await page.keyboard.press(" ");
  await sleep(2500); // let the clock tick off a couple of seconds
  for (const bg of backgrounds) {
    const city = bg.id.replace("builtin:", "");
    await pickBackground(page, city);
    await page.mouse.move(5, 5);
    await waitIdle(page);
    await page.screenshot({ path: join(OUT, `scene-${city}.png`) });
    console.log("scene", city);
  }

  // Settings panel over London.
  await pickBackground(page, "london");
  await page.keyboard.press("s");
  await sleep(300);
  await page.screenshot({ path: join(OUT, "settings.png") });
  await page.keyboard.press("Escape");

  // Controls visible.
  await pickBackground(page, "fuji");
  await page.mouse.click(640, 60); // empty sky
  await sleep(300);
  await page.screenshot({ path: join(OUT, "controls.png") });
  await desktop.close();

  // --- hero GIF frames: cycle cities while the clock runs ----------------
  const hero = await browser.newContext({ viewport: { width: 960, height: 540 } });
  const hp = await openApp(hero);
  await setTask(hp, TASK);
  await hp.keyboard.press(" ");
  await hp.mouse.move(5, 5);
  const frames = [];
  for (const city of HERO_CITIES) {
    await pickBackground(hp, city);
    await waitIdle(hp);
    const end = Date.now() + HERO_SECONDS_PER_CITY * 1000;
    while (Date.now() < end) {
      const t0 = Date.now();
      const file = `f${String(frames.length).padStart(4, "0")}.png`;
      await hp.screenshot({ path: join(FRAMES, file) });
      const wait = 1000 / HERO_FPS - (Date.now() - t0);
      if (wait > 0) await sleep(wait);
      frames.push({ file, ms: Date.now() - t0 });
    }
    console.log("hero", city, frames.length);
  }
  await writeFile(join(FRAMES, "frames.json"), JSON.stringify(frames));
  await hero.close();

  // --- phone: Android-sized landscape with tap controls shown ------------
  const phone = await browser.newContext({
    viewport: { width: 915, height: 412 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const pp = await openApp(phone, { background: "builtin:la" });
  await setTask(pp, TASK);
  await pp.keyboard.press(" ");
  // The APK is always immersive, so it has no full-screen button.
  await pp.evaluate(() => document.querySelector(".ctl-full")?.remove());
  await sleep(2500);
  await pp.touchscreen.tap(457, 120);
  await sleep(300);
  await pp.screenshot({ path: join(OUT, "phone.png") });
  await phone.close();

  // --- Do now and History, on a phone held upright -----------------------
  const upright = await browser.newContext({ viewport: { width: 412, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const up = await openApp(upright, { background: "builtin:paris" }, sampleData());
  await up.keyboard.press("d");
  await sleep(300);
  await up.screenshot({ path: join(OUT, "do-now.png") });
  await up.keyboard.press("Escape");
  await up.keyboard.press("h");
  await up.locator(".project-bar summary").first().click();
  await sleep(300);
  await up.screenshot({ path: join(OUT, "history.png") });
  await upright.close();
} finally {
  await browser.close();
  server.kill();
}
