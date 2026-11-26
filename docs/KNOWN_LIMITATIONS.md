# Known limitations and verification gaps

- **Sample data only:** the organizations, listings, claims, and dashboard figures are seeded or demo-created examples. They do not represent real users, food volume, partnerships, or measured impact.
- **Synthetic predictor:** the claim-likelihood model is trained and evaluated on generated data. Its accuracy is not a real-world performance claim and should not drive food-distribution decisions.
- **Demo identity, not authentication:** visitors choose a sample donor or NGO identity. There are no real user accounts or production authorization identities.
- **Hosted cold starts and resets:** the free hosted demo may take about a minute to wake up. Its SQLite sample data resets when the server restarts or redeploys.
- **SQLite persistence:** SQLite is adequate for this demonstration, but the hosted file is not managed durable production storage and is not a multi-instance database.
- **No automated visual checks:** Playwright and Chromium were unavailable in the earlier sandbox attempt, so viewport, console, keyboard, and accessibility checks require manual browser review.
- **Sandbox route verification gaps:** the G1 temporary clone could not be created because the sandbox denied Git's directory-object operation; the literal `start:render` command also invokes `prisma db push`, which was prohibited for this work. The post-fix local smoke check started Next but could not fetch localhost in the sandbox. Check `TESTING.md` for the run records.
- **Dependency audit unavailable:** `npm audit --omit=dev` could not reach the npm registry from the sandbox, so the dependency advisory report is unverified.

These limits describe the current prototype and the checks available in this environment. They are not evidence of deployment readiness.
