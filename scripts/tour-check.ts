import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { GUIDED_DEMO_STEPS, type GuidedDemoFocus } from "../lib/guided-demo-steps";

// Runs the guided demo in Chromium on the production build and, at every step,
// measures the caption panel against the page elements it must not cover (the
// tour listing's title and badge, or the step's main content), horizontal
// overflow and console errors. It uses its own disposable database, reseeded
// before each run, so dev.db is never touched. Run `npm run build` first.
//
//   npx tsx scripts/tour-check.ts                      all runs in defaultRuns (about 7 minutes)
//   npx tsx scripts/tour-check.ts --only=keys:1280x800,manual:360x800 --no-screenshots
//
// It exits 1 if the panel covers a measured element, a page overflows horizontally, the
// browser logs an error, or the tour leaves rows behind.

const root = process.cwd();
const databaseName = "tour-check-test.db";
const databasePath = resolve(root, databaseName);
const databaseUrl = `file:./${databaseName}`;
process.env.DATABASE_URL = databaseUrl;

// manual: click through with Back and Next. record: let /?record=1 play in real time.
// keys: record mode driven by Space, the arrows and Esc.
type Mode = "manual" | "record" | "keys";
type RunConfig = { mode: Mode; width: number; height: number };
type Box = { top: number; bottom: number; left: number; right: number };
type Target = { name: string; box: Box | null };
type StopResult = {
  label: string;
  path: string;
  panel: Box;
  targets: { name: string; box: Box | null; covered: boolean; onScreen: boolean }[];
  scrollWidth: number;
  innerWidth: number;
  shownAt: number;
};
type RunResult = { config: RunConfig; stops: StopResult[]; consoleErrors: string[]; problems: string[]; notes: string[] };

const defaultRuns: RunConfig[] = [
  { mode: "record", width: 1280, height: 800 },
  { mode: "record", width: 360, height: 800 },
  { mode: "manual", width: 639, height: 800 },
  { mode: "manual", width: 412, height: 915 },
  { mode: "keys", width: 1280, height: 800 }
];
// Record runs at these widths also save each step's first view to docs/screenshots.
const screenshotWidths = new Set([1280, 360]);
const saveScreenshots = !process.argv.includes("--no-screenshots");

function parseRuns(): RunConfig[] {
  const only = process.argv.find((argument) => argument.startsWith("--only="));
  if (!only) return defaultRuns;
  return only.slice("--only=".length).split(",").map((entry) => {
    const match = /^(manual|record|keys):(\d+)x(\d+)$/.exec(entry);
    if (!match) throw new Error(`Bad run "${entry}"; use mode:WIDTHxHEIGHT, for example manual:360x800.`);
    return { mode: match[1] as Mode, width: Number(match[2]), height: Number(match[3]) };
  });
}

function getFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not allocate a local TCP port."));
        return;
      }
      const { port } = address;
      server.close((error) => error ? reject(error) : resolvePort(port));
    });
  });
}

function delay(milliseconds: number) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}

function runNode(args: string[]) {
  const result = spawnSync(process.execPath, args, { cwd: root, env: process.env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`node ${args.join(" ")} exited with ${result.status}.`);
}

// Windows can keep the file locked for a moment after the server exits, so retry briefly.
async function removeDatabase() {
  for (const suffix of ["", "-journal", "-shm", "-wal"]) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        rmSync(`${databasePath}${suffix}`, { force: true });
        break;
      } catch (error) {
        if (attempt === 10) {
          console.warn(`Could not remove ${databaseName}${suffix}:`, error);
          break;
        }
        await delay(300);
      }
    }
  }
}

async function waitForServer(origin: string, server: ChildProcess) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`next start exited early with code ${server.exitCode}.`);
    try {
      const response = await fetch(origin);
      if (response.status >= 200 && response.status < 500) return;
    } catch {
      // The server is still starting; retry until the bounded deadline.
    }
    await delay(250);
  }
  throw new Error("next start did not answer within 60 seconds.");
}

async function stopServer(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((resolveStop) => {
    const timeout = setTimeout(resolveStop, 3000);
    timeout.unref();
    child.once("exit", () => {
      clearTimeout(timeout);
      resolveStop();
    });
    child.kill();
  });
}

const panelSelector = 'aside[aria-label="Guided demo"]';

// Waits until the panel shows this step's counter and this view's caption, which the
// tour does only after the view's page has loaded and been scrolled into place.
async function waitForStop(page: Page, step: number, view: number, timeout: number) {
  await page.waitForFunction(
    ({ selector, counter, caption }) => {
      const text = document.querySelector(selector)?.textContent?.replace(/\s+/g, " ") ?? "";
      return text.includes(counter) && text.includes(caption);
    },
    { selector: panelSelector, counter: `Step ${step + 1} of ${GUIDED_DEMO_STEPS.length}`, caption: GUIDED_DEMO_STEPS[step].views[view].caption },
    { timeout, polling: 50 }
  );
  return Date.now();
}

// Finds the page elements a view must keep clear of the panel. These selectors are
// written independently of the tour component so the check does not trust its choice.
function findTargets(page: Page, focus: GuidedDemoFocus, tourTitle: string): Promise<Target[]> {
  return page.evaluate(({ focus, tourTitle }) => {
    const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    const box = (element: Element | null | undefined) => {
      if (!element) return null;
      const { top, bottom, left, right } = element.getBoundingClientRect();
      return { top, bottom, left, right };
    };
    const main = document.querySelector("main");
    if (!main) return [{ name: "main", box: null }];
    const byText = (selector: string, value: string) => [...main.querySelectorAll(selector)].find((element) => text(element) === value);
    switch (focus) {
      case "homeIntro":
        return [
          { name: "h1", box: box(main.querySelector("h1")) },
          { name: "intro paragraph", box: box(main.querySelector("h1 + p")) }
        ];
      case "donateForm":
        return [
          { name: "h1", box: box(main.querySelector("h1")) },
          { name: "Posting as line", box: box([...main.querySelectorAll("form p")].find((paragraph) => text(paragraph).startsWith("Posting as"))) },
          { name: "Food item field", box: box(main.querySelector('input[name="title"]')) }
        ];
      case "tourListing": {
        const card = [...main.querySelectorAll("li")].find((item) => text(item.querySelector("h2")) === tourTitle);
        return [
          { name: "listing title", box: box(card?.querySelector("h2")) },
          { name: `listing badge ${text(card?.querySelector(".status-badge"))}`, box: box(card?.querySelector(".status-badge")) }
        ];
      }
      case "expiredListings":
        return [...main.querySelectorAll("li")]
          .filter((item) => item.querySelector(".status-expired"))
          .flatMap((item, index) => [
            { name: `expired ${index + 1} title`, box: box(item.querySelector("h2")) },
            ...[...item.querySelectorAll(".status-badge")].map((badge, badgeIndex) => ({ name: `expired ${index + 1} badge ${badgeIndex + 1}`, box: box(badge) }))
          ]);
      case "impactFigures":
        return ["kg picked up", "kg claimed, awaiting pickup"].map((label) => ({ name: label, box: box(byText("article h2", label)?.closest("article")) }));
      case "modelScores":
        return [
          { name: "held-out accuracy", box: box(byText("article h3", "Held-out accuracy")?.closest("article")) },
          { name: "majority baseline", box: box(byText("article h3", "Majority-class baseline")?.closest("article")) },
          { name: "synthetic-data note", box: box(byText("p", "synthetic data; no real-world accuracy claim")) }
        ];
      case "aiDisclosure":
        return [{ name: "AI disclosure", box: box(byText("section h2", "AI disclosure")?.closest("section")) }];
    }
  }, { focus, tourTitle });
}

async function measureStop(page: Page, step: number, view: number, tourTitle: string, shownAt: number): Promise<StopResult> {
  const stepInfo = GUIDED_DEMO_STEPS[step];
  const viewInfo = stepInfo.views[view];
  const [panel, layout, targets] = await Promise.all([
    page.$eval(panelSelector, (element) => {
      const { top, bottom, left, right } = element.getBoundingClientRect();
      return { top, bottom, left, right };
    }),
    page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      path: window.location.pathname
    })),
    findTargets(page, viewInfo.focus, tourTitle)
  ]);
  return {
    label: `${step + 1}${stepInfo.views.length > 1 ? String.fromCharCode(97 + view) : ""}`,
    path: layout.path,
    panel,
    scrollWidth: layout.scrollWidth,
    innerWidth: layout.innerWidth,
    shownAt,
    targets: targets.map(({ name, box }) => ({
      name,
      box,
      covered: box !== null && box.bottom > panel.top && box.top < panel.bottom && box.right > panel.left && box.left < panel.right,
      onScreen: box !== null && box.top >= 0 && box.bottom <= layout.innerHeight
    }))
  };
}

type RowCounts = { organizations: number; listings: number; claims: number; tourListings: number };

// Counts rows in a child process (this file with --count-rows), so this process never
// holds the SQLite file open and can delete it at the end.
function countDatabase(): RowCounts {
  const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/tour-check.ts", "--count-rows"], {
    cwd: root,
    env: process.env,
    encoding: "utf8"
  });
  const line = result.stdout.trim().split(/\r?\n/).pop() ?? "";
  if (result.status !== 0 || !line.startsWith("{")) throw new Error(`Row count failed: ${result.stderr || result.stdout}`);
  return JSON.parse(line) as RowCounts;
}

async function printRowCounts() {
  const [{ prisma }, { GUIDED_DEMO_TITLE_PREFIX }] = await Promise.all([
    import("../lib/db"),
    import("../lib/services/guided-demo")
  ]);
  try {
    const [organizations, listings, claims, tourListings] = await Promise.all([
      prisma.organization.count(),
      prisma.listing.count(),
      prisma.claim.count(),
      prisma.listing.count({ where: { title: { startsWith: GUIDED_DEMO_TITLE_PREFIX } } })
    ]);
    console.log(JSON.stringify({ organizations, listings, claims, tourListings } satisfies RowCounts));
  } finally {
    await prisma.$disconnect();
  }
}

async function runManual(page: Page, origin: string, result: RunResult, tourTitle: string) {
  await page.goto(new URL("/", origin).toString(), { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Start guided demo" }).click();
  const panelButton = (name: string) => page.locator(panelSelector).getByRole("button", { name, exact: true });
  for (let step = 0; step < GUIDED_DEMO_STEPS.length; step += 1) {
    for (let view = 0; view < GUIDED_DEMO_STEPS[step].views.length; view += 1) {
      const shownAt = await waitForStop(page, step, view, 30_000);
      result.stops.push(await measureStop(page, step, view, tourTitle, shownAt));
      if (step === 0) {
        // Only record mode takes keys. (Space is not pressed here: focus is still on the
        // Start button, and Space on a focused button presses it.)
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("Escape");
        await delay(1000);
        if ((await panelState(page)).text.includes("Step 1 of")) result.notes.push("ok: manual mode ignores → and Esc");
        else result.problems.push("manual mode reacted to → or Esc");
      }
      if (GUIDED_DEMO_STEPS[step].id === "pickup" && view === 0) {
        // Back to the NGO's claim must switch identity again without undoing the pickup,
        // and Next must not confirm the pickup a second time.
        await panelButton("Back").click();
        const backAt = await waitForStop(page, step - 1, 0, 30_000);
        const back = await measureStop(page, step - 1, 0, tourTitle, backAt);
        result.stops.push({ ...back, label: `${back.label} (Back)` });
        if (!back.targets.some((target) => target.name === "listing badge PICKED_UP")) {
          result.problems.push(`Back to step ${step}: the tour listing does not show PICKED_UP`);
        }
        await panelButton("Next").click();
        await waitForStop(page, step, view, 30_000);
      }
      const isLast = step === GUIDED_DEMO_STEPS.length - 1 && view === GUIDED_DEMO_STEPS[step].views.length - 1;
      await panelButton(isLast ? "Finish" : "Next").click();
    }
  }
  await page.locator(panelSelector).getByText("Walkthrough complete").waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "Close guided demo and remove its temporary data" }).click();
  await page.locator(panelSelector).waitFor({ state: "detached", timeout: 15_000 });
  await page.waitForURL(new URL("/", origin).toString(), { timeout: 15_000 });
}

type PanelState = { text: string; progress: number };

function panelState(page: Page): Promise<PanelState> {
  return page.$eval(panelSelector, (panel) => ({
    text: panel.textContent?.replace(/\s+/g, " ") ?? "",
    progress: Number(panel.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow") ?? "-1")
  }));
}

// Plays record mode in real time and measures every view as it appears.
async function runRecord(page: Page, origin: string, result: RunResult, tourTitle: string) {
  await page.goto(new URL("/?record=1", origin).toString(), { waitUntil: "networkidle" });
  await waitForStop(page, 0, 0, 30_000);
  await delay(2000);
  const opened = await panelState(page);
  if (!opened.text.includes("Paused") || opened.progress !== 0) {
    result.problems.push(`record mode did not open paused on step 1 (progress ${opened.progress})`);
  }
  await page.keyboard.press("Space");
  const startedAt = Date.now();
  let previousDuration = 0;
  for (let step = 0; step < GUIDED_DEMO_STEPS.length; step += 1) {
    const { views, durationMs } = GUIDED_DEMO_STEPS[step];
    for (let view = 0; view < views.length; view += 1) {
      const shownAt = step === 0 ? startedAt : await waitForStop(page, step, view, previousDuration + 30_000);
      result.stops.push(await measureStop(page, step, view, tourTitle, shownAt));
      if (view === 0 && saveScreenshots && screenshotWidths.has(result.config.width)) {
        const file = `docs/screenshots/tour-${step + 1}-${result.config.width}.png`;
        await page.screenshot({ path: resolve(root, file) });
        result.notes.push(`saved ${file}`);
      }
      previousDuration = durationMs / views.length;
    }
  }
  await page.locator(panelSelector).getByText("Walkthrough complete").waitFor({ timeout: previousDuration + 30_000 });
  const completeAt = Date.now();
  result.stops.push({ ...result.stops[result.stops.length - 1], label: "end", shownAt: completeAt, targets: [] });
  result.notes.push(`Space to "Walkthrough complete": ${((completeAt - startedAt) / 1000).toFixed(1)} s (target ${GUIDED_DEMO_STEPS.reduce((total, step) => total + step.durationMs, 0) / 1000} s)`);
  await page.keyboard.press("Escape");
  await page.locator(panelSelector).waitFor({ state: "detached", timeout: 15_000 });
  await page.waitForURL(new URL("/", origin).toString(), { timeout: 15_000 });
}

// Checks Space, the arrows and Esc in record mode, and that keys typed into a form field
// are ignored. Moving back and forward must not post the tour listing twice.
async function runKeys(page: Page, origin: string, result: RunResult) {
  const expect = (ok: boolean, what: string) => {
    if (ok) result.notes.push(`ok: ${what}`);
    else result.problems.push(`keys: ${what}`);
  };
  await page.goto(new URL("/?record=1", origin).toString(), { waitUntil: "networkidle" });
  await waitForStop(page, 0, 0, 30_000);
  await page.keyboard.press("Space");
  await delay(1500);
  const playing = await panelState(page);
  expect(!playing.text.includes("Paused") && playing.progress > 0, `Space starts the clock (progress ${playing.progress}%)`);
  await page.keyboard.press("Space");
  const pausedAt = await panelState(page);
  await delay(2500);
  const stillPaused = await panelState(page);
  expect(stillPaused.text.includes("Paused") && stillPaused.text.includes("Step 1 of") && stillPaused.progress === pausedAt.progress,
    `Space pauses: progress stays at ${pausedAt.progress}% for 2.5 s`);
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await waitForStop(page, 1, 0, 30_000);
  expect(countDatabase().tourListings === 1, "→ moves to step 2 and posts one tour listing");
  await page.keyboard.press("ArrowLeft");
  await waitForStop(page, 0, 0, 30_000);
  expect(true, "← moves back to step 1");
  await page.keyboard.press("ArrowRight");
  await waitForStop(page, 1, 0, 30_000);
  expect(countDatabase().tourListings === 1, "→ again shows step 2 without posting a second listing");
  await page.keyboard.press("Space");
  await page.locator('input[name="title"]').focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await delay(1500);
  const typing = await panelState(page);
  expect(typing.text.includes("Step 2 of") && typing.text.includes("Paused"), "→ and Space typed in the Food item field are ignored");
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

  // Reset demo (shown while paused) asks for confirmation, restores the sample data and
  // starts the tour again at step 1, still paused.
  let confirmText = "";
  page.once("dialog", (dialog) => {
    confirmText = dialog.message();
    void dialog.accept();
  });
  await page.locator(panelSelector).getByRole("button", { name: "Reset demo", exact: true }).click();
  await waitForStop(page, 0, 0, 30_000);
  await page.locator(panelSelector).getByText("Demo data reset to the sample starting state.").waitFor({ timeout: 10_000 });
  const afterReset = countDatabase();
  expect(confirmText.startsWith("Reset all demo data"), `Reset demo asks first ("${confirmText.slice(0, 40)}…")`);
  expect((await panelState(page)).text.includes("Paused"), "after Reset demo the tour is back on step 1, paused");
  expect(
    afterReset.tourListings === 0 && afterReset.organizations === 5 && afterReset.listings === 19 && afterReset.claims === 14,
    `Reset demo leaves the seeded rows only (${JSON.stringify(afterReset)})`
  );

  await page.keyboard.press("Escape");
  await page.locator(panelSelector).waitFor({ state: "detached", timeout: 15_000 });
  await page.waitForURL(new URL("/", origin).toString(), { timeout: 15_000 });
  expect(true, "Esc closes the tour and returns to Home");
}

async function runOne(browser: Browser, origin: string, config: RunConfig, tourTitle: string): Promise<RunResult> {
  runNode(["--import", "tsx", "scripts/reseed.ts"]);
  const result: RunResult = { config, stops: [], consoleErrors: [], problems: [], notes: [] };
  const context = await browser.newContext({ viewport: { width: config.width, height: config.height } });
  // tsx keeps function names by wrapping them in an esbuild `__name` helper, which does
  // not exist inside the page where Playwright runs evaluate callbacks.
  await context.addInitScript({ content: "globalThis.__name = (target) => target;" });
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") result.consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => result.consoleErrors.push(error.message));
  try {
    if (config.mode === "manual") await runManual(page, origin, result, tourTitle);
    else if (config.mode === "record") await runRecord(page, origin, result, tourTitle);
    else await runKeys(page, origin, result);
  } catch (error) {
    result.problems.push(`run stopped: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  } finally {
    await context.close();
  }
  const counts = countDatabase();
  if (counts.tourListings !== 0 || counts.organizations !== 5 || counts.listings !== 19 || counts.claims !== 14) {
    result.problems.push(`database after the run: ${JSON.stringify(counts)}; expected 5 organizations, 19 listings, 14 claims and 0 tour listings`);
  }
  for (const stop of result.stops) {
    if (stop.label === "end") continue;
    if (stop.scrollWidth > stop.innerWidth) result.problems.push(`step ${stop.label}: horizontal overflow ${stop.scrollWidth} > ${stop.innerWidth}`);
    for (const target of stop.targets) {
      if (!target.box) result.problems.push(`step ${stop.label}: ${target.name} not found`);
      else if (target.covered) result.problems.push(`step ${stop.label}: panel covers ${target.name}`);
    }
  }
  for (const text of result.consoleErrors) result.problems.push(`console error: ${text}`);
  return result;
}

function formatRange(box: Box | null) {
  return box ? `${Math.round(box.top)}–${Math.round(box.bottom)}` : "missing";
}

function printRun({ config, stops, problems, notes }: RunResult) {
  console.log(`\n== ${config.mode} mode at ${config.width}x${config.height}`);
  stops.forEach((stop, index) => {
    if (stop.label === "end") return;
    const next = stops[index + 1];
    const seconds = next ? ` · shown ${((next.shownAt - stop.shownAt) / 1000).toFixed(1)} s` : "";
    console.log(`step ${stop.label} ${stop.path} · panel y ${formatRange(stop.panel)} · scrollWidth ${stop.scrollWidth}/${stop.innerWidth}${seconds}`);
    for (const target of stop.targets) {
      const state = !target.box ? "NOT FOUND" : target.covered ? "COVERED" : target.onScreen ? "clear" : "clear, off screen";
      console.log(`    ${target.name}: y ${formatRange(target.box)} ${state}`);
    }
  });
  for (const note of notes) console.log(note);
  console.log(problems.length ? `problems:\n${problems.map((problem) => `  - ${problem}`).join("\n")}` : "no problems");
}

async function main() {
  if (!existsSync(resolve(root, ".next/BUILD_ID"))) {
    throw new Error("No production build found. Run npm run build first.");
  }
  const runs = parseRuns();
  await removeDatabase();
  runNode(["--import", "tsx", "scripts/apply-schema.ts"]);
  mkdirSync(resolve(root, "docs/screenshots"), { recursive: true });
  // Importing the module creates a Prisma client, but it opens the file only on a query.
  const { GUIDED_DEMO_TITLE } = await import("../lib/services/guided-demo");

  const port = await getFreePort();
  const origin = `http://127.0.0.1:${port}`;
  const nextCli = resolve(root, "node_modules/next/dist/bin/next");
  const server = spawn(process.execPath, [nextCli, "start", "-p", String(port)], { cwd: root, env: process.env, stdio: "inherit" });
  const results: RunResult[] = [];
  let browser: Browser | null = null;
  try {
    await waitForServer(origin, server);
    browser = await chromium.launch();
    for (const config of runs) {
      results.push(await runOne(browser, origin, config, GUIDED_DEMO_TITLE));
    }
  } finally {
    await browser?.close();
    await stopServer(server);
    await removeDatabase();
  }
  results.forEach(printRun);
  const failed = results.filter((result) => result.problems.length > 0);
  console.log(failed.length ? `\n${failed.length} of ${results.length} run(s) found problems.` : `\nAll ${results.length} run(s) passed.`);
  if (failed.length) process.exitCode = 1;
}

(process.argv.includes("--count-rows") ? printRowCounts() : main()).catch((error: unknown) => {
  console.error("Tour check failed:", error);
  process.exitCode = 1;
});
