// Drives the built app through its main flows at desktop and phone sizes.
//
//   npm run build && node scripts/e2e.mjs            starts its own preview server
//   node scripts/e2e.mjs http://localhost:5173/      tests a server that is already running
//
// --shots DIR also writes screenshots. Exits non-zero on the first failure.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const FRONTEND = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const shotsAt = args.indexOf("--shots");
const shots = shotsAt >= 0 ? resolve(args.splice(shotsAt, 2)[1]) : null;
const PORT = 4188;
const url = args[0] ?? `http://localhost:${PORT}/`;

const SCREENS = {
  desktop: { viewport: { width: 1280, height: 720 } },
  landscape: { viewport: { width: 915, height: 412 }, isMobile: true, hasTouch: true },
  portrait: { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true },
};

async function startServer() {
  const vite = join(FRONTEND, "node_modules/vite/bin/vite.js");
  const server = spawn(process.execPath, [vite, "preview", "--port", String(PORT), "--strictPort"], { cwd: FRONTEND, stdio: "ignore" });
  for (let i = 0; i < 100 && server.exitCode === null; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return server;
    await new Promise((r) => setTimeout(r, 200));
  }
  server.kill();
  throw new Error(`vite preview did not start on port ${PORT}`);
}

async function flow(browser, name, options) {
  const context = await browser.newContext({ ...options, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (what) => shots && page.screenshot({ path: join(shots, `${name}-${what}.png`) });
  const button = (label) => page.getByRole("button", { name: label, exact: true });
  const dialog = (title) => page.getByRole("dialog", { name: title });
  const input = (label) => page.locator(".panel:not([hidden])").getByLabel(label, { exact: true });
  /** Waits, because the page draws the caption on its next frame. */
  const captionIs = (name) =>
    page.waitForFunction((n) => document.querySelector(".task-caption").textContent === n, name);
  /** Everything visible in the main view must be on screen and, for buttons, not covered. */
  const reachable = async (selectors) => {
    for (const s of selectors) {
      const ok = await page.locator(s).first().evaluate((e) => {
        const r = e.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && (!e.matches("button") || e.contains(hit));
      });
      assert.ok(ok, `${name}: ${s} is off screen or covered`);
    }
  };
  const open = async () => {
    await page.goto(url);
    await page.waitForFunction(() => document.querySelector(".phase-name")?.textContent, null, { timeout: 15000 });
  };
  const openBar = async (label) => {
    await page.mouse.click(20, 20); // empty sky
    await page.locator(".bar-open").waitFor();
    await page.locator(".controls").getByText(label).click();
  };

  await open();
  await reachable([".flipclock", ".ctl-play", ".phase-name", ".ctl-reset", ".ctl-now", ".ctl-tasks", ".ctl-history", ".ctl-settings"]);
  await shot("start");

  // Nothing to do yet: "Do now" takes the first task right there and suggests it.
  await button("Do now").click();
  await dialog("Do now").getByLabel("Add a task").fill("Fix resume !high tomorrow 1p #Jobs");
  assert.match(await page.locator(".quick-preview").last().textContent(), /Fix resume.*due tomorrow.*high priority.*1 session.*in Jobs/);
  await page.keyboard.press("Enter");
  await page.getByText("Due tomorrow, fits your 25 minutes").waitFor();
  await shot("do-now");

  // Not now -> everything snoozed -> bring back -> start.
  await button("Not now").click();
  await button("Bring them back").click();
  await page.waitForTimeout(350); // answers are ignored for a moment after each one
  await dialog("Do now").getByRole("button", { name: "Start", exact: true }).click();
  await page.getByRole("button", { name: /^Pause/ }).waitFor();
  await captionIs("Fix resume");
  await reachable([".ctl-play", ".ctl-reset", ".ctl-now", ".task-caption"]);
  await shot("running");

  // One tap and typing adds a task. Shortcut letters and markup in the name are only text.
  await button("+ Task").click();
  await page.keyboard.type("<b>rs nd</b> #Home");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Buy milk");
  await page.keyboard.press("Enter");
  await page.getByText("<b>rs nd</b>").waitFor();
  await page.getByText("Buy milk").waitFor();
  assert.equal(await page.locator(".task-pick").count(), 3);
  await shot("tasks");

  // Edit, with Escape going back to the list before it closes the panel.
  await button("Edit Buy milk").click();
  await input("Name").fill("Buy oat milk");
  await input("Project").fill("Home");
  await shot("edit");
  await dialog("Tasks").getByRole("button", { name: "Save" }).click();
  await button("Edit Buy oat milk").click();
  await page.keyboard.press("Escape");
  await dialog("Tasks").getByText("Buy oat milk").waitFor();

  // Pick another task mid-session: the session moves with it. Then stop, which logs it.
  await page.locator(".task-pick", { hasText: "Buy oat milk" }).click();
  await captionIs("Buy oat milk");
  await page.waitForTimeout(1100);
  await page.locator(".ctl-reset").click();

  // Done offers the next task; undo brings it back.
  await button("Done").click();
  await dialog("Do now").getByText("Fix resume").waitFor();
  await button("Undo").click();
  await page.keyboard.press("Escape");
  await captionIs("Buy oat milk");

  // Finished mid-session: the time stays with that task when another one is picked.
  await page.locator(".ctl-play").click();
  await page.waitForTimeout(1100);
  await button("Done").click();
  await page.keyboard.press("Escape");
  await openBar("Tasks");
  await page.locator(".task-pick", { hasText: "Fix resume" }).click();
  await captionIs("Fix resume");
  const owner = await page.evaluate(() => {
    const { tasks, sessions } = JSON.parse(localStorage.getItem("data"));
    return tasks.find((t) => t.id === sessions.at(-1).taskId)?.name;
  });
  assert.equal(owner, "Buy oat milk");
  await page.locator(".ctl-reset").click();

  // Delete asks first.
  await openBar("Tasks");
  await button("Edit <b>rs nd</b>").click();
  await button("Delete").click();
  await page.getByText("Delete this task?").waitFor();
  await button("Delete").click();
  await page.getByText("<b>rs nd</b>").waitFor({ state: "detached" });
  await page.keyboard.press("Escape");

  // History: the short session is there; add one that wasn't timed, then correct it.
  await openBar("History");
  await page.getByText("<1m of focus").waitFor();
  await button("Day").click();
  await button("Add a session").click();
  await input("Task").selectOption({ label: "Fix resume (Jobs)" });
  await input("Started").fill("00:00");
  await input("Minutes").fill("90");
  await shot("session");
  await button("Save").click();
  await page.locator(".history-total", { hasText: "1h 30m" }).waitFor();
  await page.locator(".project-bar summary", { hasText: "Jobs" }).click();
  await page.locator(".project-bar[open]").getByText("Fix resume").waitFor();
  await page.locator(".session-list summary").click();
  await shot("history");
  await button("Edit 00:00, Fix resume").click();
  await input("Minutes").fill("60");
  await button("Save").click();
  await page.locator(".history-total", { hasText: "1h 00m" }).waitFor();
  await page.keyboard.press("Escape");

  // Back up, change something, restore, and the change is gone.
  await openBar("Settings");
  const save = async (label) => {
    const [download] = await Promise.all([page.waitForEvent("download"), button(label).click()]);
    return { name: download.suggestedFilename(), path: await download.path() };
  };
  const csv = await save("Export CSV");
  assert.match(await readFile(csv.path, "utf8"), /^\ufeffDate,Start,Minutes,Task,Project,Completed\r\n/);
  const backup = await save("Back up");
  assert.match(backup.name, /^pixel-pomodoro-\d{4}-\d\d-\d\d\.json$/);
  const restore = page.locator('.data-section input[type="file"]');
  await restore.setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from('{"app":"other"}') });
  await page.getByText("This is not a Pixel Pomodoro backup").waitFor();
  await input("Focus (min)").fill("50");
  await input("Focus (min)").blur();
  await restore.setInputFiles(backup.path);
  await page.getByText(/Replace everything with the backup/).waitFor();
  await shot("restore");
  await Promise.all([page.waitForEvent("load"), button("Replace").click()]);
  await page.waitForFunction(() => document.querySelector(".phase-name")?.textContent, null, { timeout: 15000 });
  await openBar("Settings");
  assert.equal(await input("Focus (min)").inputValue(), "25");
  await shot("settings");

  // Tab stays inside an open panel, and Space starts the timer again once it is closed.
  for (let i = 0; i < 45; i++) await page.keyboard.press("Tab");
  assert.ok(await page.evaluate(() => document.activeElement.closest('[role="dialog"]')), "focus left the panel");
  await page.keyboard.press("Escape");
  await page.keyboard.press(" ");
  await page.getByRole("button", { name: /^Pause/ }).waitFor();

  // On a phone, every button is big enough to hit.
  if (options.hasTouch) {
    for (const label of ["Tasks", "History", "Settings"]) {
      await openBar(label);
      await page.waitForTimeout(150);
      const small = await page.evaluate(() =>
        [...document.querySelectorAll("button, input:not([type=checkbox]), summary")]
          .filter((e) => e.offsetParent && !e.matches(".swatch"))
          .map((e) => [e.textContent || e.id, e.getBoundingClientRect()])
          .filter(([, r]) => r.height < 43.5 || r.width < 43.5)
          .map(([n, r]) => `${n} ${Math.round(r.width)}x${Math.round(r.height)}`));
      assert.deepEqual(small, [], `${name}: too small to tap in ${label}`);
      await page.keyboard.press("Escape");
    }
  }
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  assert.ok(!wide, "the page scrolls sideways");
  assert.deepEqual(errors, [], "errors on the page");
  await context.close();
  console.log(`ok  ${name}`);
}

/** With reduced motion the digits change without flipping. */
async function reducedMotion(browser) {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector(".phase-name")?.textContent, null, { timeout: 15000 });
  await page.evaluate(() => {
    window.flips = 0;
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => (window.flips += n.classList?.contains("flap") ? 1 : 0))))
      .observe(document.querySelector(".flipclock"), { childList: true, subtree: true });
  });
  await page.keyboard.press(" ");
  await page.waitForFunction(() => /^24 minutes/.test(document.querySelector(".flipclock").ariaLabel));
  assert.equal(await page.evaluate(() => window.flips), 0, "digits still flip");
  await context.close();
  console.log("ok  reduced motion");
}

if (shots) await mkdir(shots, { recursive: true });
const server = args[0] ? null : await startServer();
const browser = await chromium.launch();
try {
  const checks = Object.entries(SCREENS).map(([name, options]) => flow(browser, name, options));
  const results = await Promise.allSettled([...checks, reducedMotion(browser)]);
  [...Object.keys(SCREENS), "reduced motion"].forEach((name, i) => {
    if (results[i].status === "rejected") {
      console.error(`FAIL  ${name}\n`, results[i].reason);
      process.exitCode = 1;
    }
  });
} finally {
  await browser.close();
  server?.kill();
}
