## C3 — visual browser check

`npx --yes playwright --version` was attempted on 2026-11-15. It produced no output for approximately 60 seconds and was interrupted; the command exited with code 1. No Playwright package or Chromium browser became available, so the viewport/console/accessibility checks and screenshots were not run. Per the C3 best-effort instruction, no `scripts/visual-check.ts` was added. Retry when npm registry access and Chromium installation are available.
