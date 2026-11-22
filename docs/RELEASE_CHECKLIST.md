# SecondServe release checklist

This checklist is for the repository owner. No push, merge, Render change, rollback, recording, or submission has been performed in this work session. Complete the items in order.

## 1. Prepare and push the release branch

- [ ] Confirm `git status -sb` is clean and `git branch --show-current` prints `codex/release`.
- [ ] Push the branch: `git push -u origin codex/release`.
- [ ] Confirm the pushed branch is public/visible as intended and review its commits before merging.

## 2. Run the pre-merge verification

Before every merge, run the repository's complete verification command. In PowerShell or another terminal:

```powershell
npm ci
npm run verify
```

`npm run verify` checks TypeScript, the pure test suite in both timezones, isolated DB tests, documentation numbers, and the production build. It stops at the first failure and reports its name. The DB suites initialize their own disposable databases whose names contain `test`; never run DB tests against `dev.db`. The current recorded suite sizes are 18 pure tests and 32 isolated database tests. Run `npm run smoke` separately when local networking is available; it starts and stops its own production server.

## 3. Complete manual browser checks

- [ ] Open the deployed demo at 360px, 768px, and 1280px. Confirm no horizontal page overflow, stacked mobile navigation/acting-as controls, usable tables, and visible keyboard focus.
- [ ] Use the reset control and confirm the confirmation prompt and successful reset notice.
- [ ] Follow the click-through: sample donor posts a listing; sample NGO claims it; switch back to the owning donor; mark it picked up; inspect the dashboard.
- [ ] Confirm a different donor cannot see or complete the pickup action, and an NGO cannot post or mark pickup as a donor.
- [ ] Check the dashboard’s `kg picked up`, `kg claimed but not collected`, final-outcome kg, and rescue-rate labels; verify the page says the figures are sample data.
- [ ] Check the model page’s synthetic-data limitation, About page reset control, keyboard navigation, reduced-motion setting, and `/api/health` response.

## 4. Merge fast-forward only

After reviewing the branch and passing checks, update and fast-forward `main`:

```powershell
git fetch origin
git switch main
git pull --ff-only origin main
git merge --ff-only codex/release
git push origin main
```

If the fast-forward merge is unavailable, stop and resolve the branch history before release; do not force-push or rewrite commits.

## 5. Watch Render and verify the release

- [ ] Watch the Render deploy for the commit merged to `main`; inspect the build and start logs for errors.
- [ ] If the deploy is unhealthy, use Render’s deploy history to roll back to commit `1092bca561814015d7959776799287d977434f7e` (present in this repository’s history). Do not rewrite Git history.
- [ ] Open the live URL in a fresh browser session. Verify the host’s cold start, home page, donor/NGO workflow, dashboard, and health route. The free host may take about a minute on first load.

## 6. Record and submit

- [ ] Reset the sample data immediately before recording. Use the 2:30 timeline in [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md); capture real screenshots and replace the screenshot placeholders.
- [ ] Complete the author-only video, screenshot, and track fields in `docs/submissions/`.
- [ ] Submit the Buildathon entry first. Then complete any remaining Arbiter and GenHacks submissions, including the chosen track and required Discord question dates.

## Not verified in the sandbox

- Playwright/Chromium viewport, console, overflow, and accessibility automation; `npx --yes playwright --version` stalled without output and was interrupted, so C3 was skipped.
- Visual checks at 360px, 768px, and 1280px; keyboard focus and reduced-motion behavior in an actual browser.
- Current-branch smoke routing: repeated `npm run smoke` attempts timed out after the Next server reported ready because sandbox localhost requests did not connect. Routes did return HTTP 200 in prior recorded checks, but the current release branch’s browser layout was not visually verified.
- Pushing `codex/release`, merging to `main`, Render deployment/rollback, hosted cold start, video recording, and external submission.
