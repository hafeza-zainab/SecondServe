import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { chromium } from "playwright";

// Captures each page at two widths from the production build and reports
// horizontal overflow and browser console errors. It uses its own disposable
// database (reseeded first), so dev.db is never reset. Run `npm run build` first.
const root = process.cwd();
const databaseName = "screenshots-test.db";
const databasePath = resolve(root, databaseName);
const databaseUrl = `file:./${databaseName}`;
const outputDir = resolve(root, "docs/screenshots");
const widths = [1280, 360] as const;
const height = 800;
// Pages also captured as full-page screenshots (<name>-1280-full.png) at this width.
const fullPageWidth = 1280;
const fullPagePaths = new Set<string>(["/listings", "/dashboard"]);
const routes = [
  ["home", "/"],
  ["listings", "/listings"],
  ["dashboard", "/dashboard"],
  ["donate", "/donate"],
  ["my", "/my"],
  ["model", "/model"],
  ["about", "/about"]
] as const;

type Problem = { path: string; width: number; issue: string };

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

async function capturePages(origin: string, problems: Problem[]) {
  const browser = await chromium.launch();
  try {
    for (const width of widths) {
      const context = await browser.newContext({ viewport: { width, height } });
      for (const [name, path] of routes) {
        const page = await context.newPage();
        const consoleErrors: string[] = [];
        page.on("console", (message) => {
          if (message.type() === "error") consoleErrors.push(message.text());
        });
        page.on("pageerror", (error) => consoleErrors.push(error.message));

        const response = await page.goto(new URL(path, origin).toString(), { waitUntil: "networkidle" });
        if (response?.status() !== 200) {
          problems.push({ path, width, issue: `HTTP ${response?.status() ?? "no response"}` });
        }
        const size = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth
        }));
        if (size.scrollWidth > size.innerWidth) {
          // Elements that end past both the viewport and their parent's right edge show
          // where the extra width starts.
          const stickingOut = await page.evaluate(() => [...document.body.querySelectorAll("*")]
            .filter((element) => {
              const parent = element.parentElement;
              const right = element.getBoundingClientRect().right;
              return parent !== null && right > window.innerWidth + 1 && right > parent.getBoundingClientRect().right + 1;
            })
            .slice(0, 5)
            .map((element) => {
              const box = element.getBoundingClientRect();
              const classes = typeof element.className === "string" ? element.className.trim().split(/\s+/).slice(0, 4).join(".") : "";
              const text = (element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
              return `${element.tagName.toLowerCase()}${classes ? `.${classes}` : ""} "${text}" width ${Math.round(box.width)} right ${Math.round(box.right)}`;
            }));
          problems.push({
            path,
            width,
            issue: `horizontal overflow: scrollWidth ${size.scrollWidth} > innerWidth ${size.innerWidth}; sticking out: ${stickingOut.join(" | ") || "none found"}`
          });
        }
        for (const text of consoleErrors) problems.push({ path, width, issue: `console error: ${text}` });

        const file = `docs/screenshots/${name}-${width}.png`;
        await page.screenshot({ path: resolve(root, file) });
        console.log(`${path} at ${width}px: scrollWidth ${size.scrollWidth}, innerWidth ${size.innerWidth}, console errors ${consoleErrors.length} -> ${file}`);
        if (width === fullPageWidth && fullPagePaths.has(path)) {
          const fullFile = `docs/screenshots/${name}-${width}-full.png`;
          await page.screenshot({ path: resolve(root, fullFile), fullPage: true });
          console.log(`${path} at ${width}px full page -> ${fullFile}`);
        }
        await page.close();
      }
      await context.close();
    }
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
  mkdirSync(outputDir, { recursive: true });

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
    await capturePages(origin, problems);
  } finally {
    await stopServer(server);
    removeDatabase();
  }

  if (problems.length > 0) {
    console.log(`\n${problems.length} problem(s) found:`);
    for (const problem of problems) console.log(`- ${problem.path} at ${problem.width}px: ${problem.issue}`);
    process.exitCode = 1;
  } else {
    console.log("\nNo horizontal overflow or console errors found.");
  }
}

main().catch((error: unknown) => {
  console.error("Screenshot check failed:", error);
  process.exitCode = 1;
});
