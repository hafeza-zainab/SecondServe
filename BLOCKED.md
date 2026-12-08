# Blocked or unfinished tasks

## Tour panel on phones 401–639 px wide (resolved 2026-12-08)

- The compact, top-of-screen tour panel applied only at 400 px or less, but the header stays stacked until Tailwind's `sm` breakpoint (640 px). At 412x915 the full-size panel at the bottom (y 598–903) covered the tour card's title (y 578–634) and OPEN badge (y 646–676).
- Fixed in `app/globals.css` line 4: the `narrow` variant is now `@media (width < 40rem)`, so the compact panel applies below 640 px. After the fix, at 412x915 the panel spans y 8–221 and covers neither; it is also clear of the title and badge at 360x800, 639x800 and 640x800. The 7 pages have no horizontal overflow at 360, 412, 639 and 640 px.

## R5 screenshots (resolved 2026-12-08)

- Resolved in Run 3 (S2): `playwright@1.65.2` re-added as a devDependency, `scripts/screenshots.ts` restored from the draft, `npm run build` passed, and `npx tsx scripts/screenshots.ts` captured all 14 screenshots into `docs/screenshots/`. No console errors.

The original entry (stopped at the 20-minute cap, 2026-12-04) follows.

- `npm install --save-dev playwright` added `playwright@^1.65.2` (exit 0, 37 s).
- The first screenshot run reseeded its own `screenshots-test.db` and started `next start`, then failed: `browserType.launch: Executable doesn't exist at ...\ms-playwright\chromium_headless_shell-1255\...`. Only Chromium builds 1243 and 1248 were cached on this machine.
- `npx playwright install chromium` downloaded 123.8 MiB and exited 0 after 227 s (finished 15:10:44). A misread progress probe made the agent roll back `package.json` and `package-lock.json` at 15:10:59; the 20-minute cap ended at 15:12, so the task was not retried.
- No screenshots were captured and no overflow or console-error results exist. README has no screenshot references.
- To finish: the browser is now installed. Re-add `playwright` as a devDependency, restore the draft script (kept outside the repo at `%TEMP%\kiro-t1\screenshots.ts.r5-draft`) as `scripts/screenshots.ts`, run `npm run build`, then `npx tsx scripts/screenshots.ts`.
