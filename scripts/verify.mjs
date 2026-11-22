import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = process.cwd();
const npmCli = process.env.npm_execpath;
const isWindows = process.platform === "win32";

function runNpm(args, env) {
  if (npmCli) {
    return spawnSync(process.execPath, [npmCli, ...args], {
      cwd: root,
      env,
      stdio: "inherit"
    });
  }

  return spawnSync(isWindows ? "npm.cmd" : "npm", args, {
    cwd: root,
    env,
    stdio: "inherit",
    shell: isWindows
  });
}

const steps = [
  ["tsc --noEmit", () => spawnSync(
    process.execPath,
    [resolve(root, "node_modules/typescript/bin/tsc"), "--noEmit"],
    { cwd: root, env: process.env, stdio: "inherit" }
  )],
  ["npm test (TZ=UTC)", () => runNpm(["test"], { ...process.env, TZ: "UTC" })],
  ["npm test (TZ=Asia/Kolkata)", () => runNpm(["test"], { ...process.env, TZ: "Asia/Kolkata" })],
  ["npm run test:db", () => runNpm(["run", "test:db"], process.env)],
  ["npm run check:docs", () => runNpm(["run", "check:docs"], process.env)],
  ["npm run build", () => runNpm(["run", "build"], process.env)]
];

for (const [name, run] of steps) {
  console.log(`\n[verify] Running ${name}`);
  const result = run();
  if (result.error || result.status !== 0) {
    if (result.error) console.error(result.error.message);
    const code = result.status ?? 1;
    console.error(`[verify] FAILED: ${name} (exit ${code})`);
    process.exit(code > 0 ? code : 1);
  }
  console.log(`[verify] Passed: ${name}`);
}

console.log("\n[verify] All pre-merge checks passed.");
