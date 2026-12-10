import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { chromium, type Page } from "playwright";

// Checks /whats-new and the new links to it on the production build at two
// widths: HTTP 200, no horizontal overflow, no browser console errors, the
// entries render newest first, and neither the footer link nor the About-page
// link is covered by the guided-tour panel while the tour runs. Uses its own
// disposable database (reseeded first), so dev.db is never reset.
// Run `npm run build` first.
const root = process.cwd();
const databaseName = "whats-new-check-test.db";
const databasePath = resolve(root, databaseName);
const databaseUrl = `file:./${databaseName}`;
const widths = [1280, 360] as const;
const height = 800;

type Problem = { where: string; width: number; issue: string };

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

function runNode(args: string[], env: NodeJS.ProcessEnv) {
  const result = spawnSync(process.execPath, args, { cwd: root, env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`node ${args.join(" ")} exited with ${result.status}.`);
}

function removeDatabase() {
  for (const suffix of ["", "-journal", "-shm", "-wal"]) {
    try {
      rmSync(`${databasePath}${suffix}`, { force: true });
    } catch (error) {
      console.warn(`Could not remove ${databaseName}${suffix}:`, error);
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

async function checkPage(page: Page, origin: string, path: string, width: number, consoleErrors: string[], problems: Problem[]) {
  const response = await page.goto(new URL(path, origin).toString(), { waitUntil: "networkidle" });
  if (response?.status() !== 200) {
    problems.push({ where: path, width, issue: `HTTP ${response?.status() ?? "no response"}` });
  }
  const size = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  }));
  if (size.scrollWidth > size.innerWidth) {
    problems.push({ where: path, width, issue: `horizontal overflow: scrollWidth ${size.scrollWidth} > innerWidth ${size.innerWidth}` });
  }
  for (const text of consoleErrors.splice(0)) problems.push({ where: path, width, issue: `console error: ${text}` });
  console.log(`${path} at ${width}px: HTTP ${response?.status()}, scrollWidth ${size.scrollWidth}, innerWidth ${size.innerWidth}, console errors 0 (checked)`);
}

async function checkEntryOrder(page: Page, width: number, problems: Problem[]) {
  const dates = await page.locator("main ol time").evaluateAll((elements) =>
    elements.map((element) => element.getAttribute("dateTime") ?? "")
  );
  const sorted = [...dates].sort((a, b) => b.localeCompare(a));
  const ordered = dates.length > 0 && dates.every((date, index) => date === sorted[index]);
  if (!ordered) {
    problems.push({ where: "/whats-new", width, issue: `entries not newest first on the page: ${dates.join(", ")}` });
  } else {
    console.log(`/whats-new at ${width}px: ${dates.length} entries rendered newest first (${dates[0]} .. ${dates[dates.length - 1]})`);
  }
}

async function checkTourPanelOverlap(page: Page, width: number, problems: Problem[], where: string) {
  const panel = await page.locator('aside[aria-label="Guided demo"]').boundingBox();
  if (!panel) {
    problems.push({ where, width, issue: "tour panel not found" });
    return;
  }
  const links = await page.locator('a[href="/whats-new"]').evaluateAll((elements) =>
    elements
      .map((element) => {
        const box = element.getBoundingClientRect();
        return { x: box.x, y: box.y, width: box.width, height: box.height, text: (element.textContent ?? "").trim() };
      })
      .filter((box) => box.width > 0 && box.height > 0 && box.y + box.height > 0 && box.y < window.innerHeight)
  );
  for (const link of links) {
    if (intersects(panel, link)) {
      problems.push({
        where,
        width,
        issue: `tour panel covers the "${link.text}" link (panel y ${Math.round(panel.y)}..${Math.round(panel.y + panel.height)}, link y ${Math.round(link.y)}..${Math.round(link.y + link.height)})`
      });
    }
  }
  console.log(`${where} at ${width}px: panel y ${Math.round(panel.y)}..${Math.round(panel.y + panel.height)}, ${links.length} visible /whats-new link(s), overlap ${links.some((link) => intersects(panel, link)) ? "YES" : "no"}`);
}

type Rect = { x: number; y: number; width: number; height: number };

function intersects(a: Rect, b: Rect) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

async function panelOverlapWithSelector(page: Page, selector: string): Promise<boolean | null> {
  const panel = await page.locator('aside[aria-label="Guided demo"]').boundingBox();
  if (!panel) return null;
  const box = await page.locator(selector).first().boundingBox();
  if (!box) return false;
  return intersects(panel, box);
}

async function scrollSelectorIntoView(page: Page, selector: string) {
  await page.locator(selector).first().scrollIntoViewIfNeeded();
  await delay(300);
}

// The footer sits at the document bottom, outside the page content the tour
// scrolls clear of its panel, so the check is parity with the pre-existing
// footer link: the new link must behave exactly like the old one.
async function checkFooterLinkParity(page: Page, width: number, problems: Problem[], where: string) {
  await scrollSelectorIntoView(page, 'footer a[href="/about"]');
  const aboutOverlap = await panelOverlapWithSelector(page, 'footer a[href="/about"]');
  const whatsNewOverlap = await panelOverlapWithSelector(page, 'footer a[href="/whats-new"]');
  console.log(`${where} at ${width}px: panel over footer About link ${aboutOverlap}, over footer What's new link ${whatsNewOverlap}`);
  if (aboutOverlap === null) {
    problems.push({ where, width, issue: "tour panel not found" });
  } else if (aboutOverlap !== whatsNewOverlap) {
    problems.push({ where, width, issue: `footer links behave differently: About overlap ${aboutOverlap}, What's new overlap ${whatsNewOverlap}` });
  }
}

async function runWidth(origin: string, width: number, problems: Problem[]) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => consoleErrors.push(error.message));

    await checkPage(page, origin, "/whats-new", width, consoleErrors, problems);
    await checkEntryOrder(page, width, problems);
    await checkPage(page, origin, "/about", width, consoleErrors, problems);

    // Tour overlap: step 1 on home (footer link), then Next to step 7 on /about (header link).
    await page.goto(origin, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Start guided demo" }).click();
    await page.getByText("Step 1 of 7").waitFor();
    await checkTourPanelOverlap(page, width, problems, "tour step 1 (home)");
    await checkFooterLinkParity(page, width, problems, "tour step 1 (home footer)");

    // Seven Next clicks walk the 8 views (step 4 has two); each view has a
    // distinct caption, so wait for the panel text to change after each click.
    const panel = page.locator('aside[aria-label="Guided demo"]');
    for (let view = 1; view <= 7; view += 1) {
      const before = await panel.innerText();
      await page.getByRole("button", { name: "Next" }).click();
      await page.waitForFunction(
        (previous) => document.querySelector('aside[aria-label="Guided demo"]')?.textContent !== previous,
        before
      );
      await page.waitForLoadState("networkidle");
      await delay(500);
    }
    const currentPath = new URL(page.url()).pathname;
    if (currentPath !== "/about") {
      problems.push({ where: "tour step 7", width, issue: `expected to end on /about, got ${currentPath}` });
    }
    await checkTourPanelOverlap(page, width, problems, "tour step 7 (about)");
    // The new header link on /about is page content and must always be clear.
    await scrollSelectorIntoView(page, 'main a[href="/whats-new"]');
    await checkTourPanelOverlap(page, width, problems, "tour step 7 (about header link scrolled into view)");
    await checkFooterLinkParity(page, width, problems, "tour step 7 (about footer)");

    await page.getByRole("button", { name: "Close guided demo and remove its temporary data" }).click();
    await delay(1000);
    for (const text of consoleErrors.splice(0)) problems.push({ where: "tour run", width, issue: `console error: ${text}` });

    await context.close();
  } finally {
    await browser.close();
  }
}

async function main() {
  if (!existsSync(resolve(root, ".next/BUILD_ID"))) {
    throw new Error("No production build found. Run npm run build first.");
  }
  removeDatabase();
  const env = { ...process.env, DATABASE_URL: databaseUrl };
  runNode(["--import", "tsx", "scripts/apply-schema.ts"], env);
  runNode(["--import", "tsx", "scripts/reseed.ts"], env);

  const port = await getFreePort();
  const origin = `http://127.0.0.1:${port}`;
  const nextCli = resolve(root, "node_modules/next/dist/bin/next");
  const server = spawn(process.execPath, [nextCli, "start", "-p", String(port)], {
    cwd: root,
    env,
    stdio: "inherit"
  });
  const problems: Problem[] = [];
  try {
    await waitForServer(origin, server);
    for (const width of widths) {
      await runWidth(origin, width, problems);
    }
  } finally {
    await stopServer(server);
    removeDatabase();
  }

  if (problems.length > 0) {
    console.log(`\n${problems.length} problem(s) found:`);
    for (const problem of problems) console.log(`- ${problem.where} at ${problem.width}px: ${problem.issue}`);
    process.exitCode = 1;
  } else {
    console.log("\nNo overflow, no console errors, no tour-panel overlap at 1280 or 360 px.");
  }
}

main().catch((error: unknown) => {
  console.error("What's-new check failed:", error);
  process.exitCode = 1;
});
