# SecondServe

SecondServe coordinates sample surplus food listings between campus donors and nearby community organizations.

**Setting:** Campus canteens and hostel messes.  
**Live demo:** [SecondServe](https://secondserve-i4r1.onrender.com)  
**Repository:** [hafeza-zainab/SecondServe](https://github.com/hafeza-zainab/SecondServe)  
**Demo video:** [TODO: demo video link]  
**What to try in 60 seconds:** Switch to a donor, post a listing, switch to an NGO and claim it, then return as the donor to confirm pickup and view the Dashboard.

## The problem

Surplus food from campus kitchens can be difficult to coordinate with nearby community organizations before its pickup window closes. Donors and NGOs need a clear way to share available food, coordinate a claim, and confirm pickup. The project setting is campus canteens and hostel messes.

## Research context

A survey of 57 U.S. university foodservice representatives reported food-donation barriers: labor (44%), liability concerns (30%), infrastructure (26%), and lack of recipient partnerships (21%). Musicus et al. (2022), “Food Waste Management Practices and Barriers to Progress in U.S. University Foodservice,” *International Journal of Environmental Research and Public Health*, 19, 6512 ([DOI](https://doi.org/10.3390/ijerph19116512)). A related 2026 paper describes a similar donor-to-NGO listing and request workflow, so this project does not claim to be the first platform of its kind. Kukreja and Kumar (2026), “FoodConnect: A Smart Web Platform for Connecting Food Donors and NGOs to Reduce Institutional Food Waste,” *Innovation and Integrative Research Center Journal*, 4(5), 525–533 ([journal site](https://www.iircj.org/)). These sources provide context, not local validation or evidence of SecondServe's effectiveness; see [research notes](docs/RESEARCH_CONTEXT.md) for details. The supplied file named as a ReFED DOCX is plain text rather than a valid DOCX package; it was not used as a source.

## Routes

- **Home (`/`)** — project introduction, live sample totals, role shortcuts, and a 7-step guided demo with on-screen captions that moves through the live Donate, My activity, Listings, Dashboard, Model, and About pages.
- **Donate (`/donate`)** — post a listing as the selected donor, with food type, quantity, pickup window, and location; includes validation and a synthetic claim-likelihood preview.
- **Listings (`/listings`)** — view open and expired sample listings and synthetic-model estimates; a selected NGO can claim an open listing.
- **Dashboard (`/dashboard`)** — picked-up, awaiting-pickup, and claimed-but-not-collected kg; kg with a final outcome; rescue rate; estimated meal equivalents; claim rate; median claim time; seven-day pickup totals; participating organizations; and latest claims. The listing owner can confirm pickup here.
- **My activity (`/my`)** — the selected donor’s listings and pickup controls, or the selected NGO’s claims.
- **Model (`/model`)** — predictor features, generated-data description, held-out accuracy beside a majority-class baseline, and limitations.
- **About (`/about`)** — project setting, problem, metric definitions, limits, and AI disclosure.
- **Health (`/api/health`)** — a database-read health response with no database details in the response body.

## Demo mode

The guided demo is a 7-step sample workflow with on-screen captions: the problem, a donor posting surplus food, an NGO claiming it, the donor confirming pickup and expired listings sorting last, the dashboard, the claim-likelihood model, and how the app was built and tested. It posts a temporary canteen listing, switches to a sample NGO to claim it, and switches back to the donor to confirm pickup. The demo listing is named **Guided demo: canteen lunch trays (sample)**. The actions use the selected demo identity and the same role/ownership checks as the normal workflow. **Start guided demo** on Home opens manual mode, which moves only with **Back** and **Next**; going back does not undo the claim or pickup. Record mode, at `/?record=1`, opens paused on step 1, and after Space advances by itself through 2:30 of captions plus page loading; Space pauses or resumes, the arrow keys go back or forward, and Esc ends the tour. **Reset demo** in the tour restores the sample data for a clean retake. Closing the tour (**×**, or Esc in record mode) removes only that tour listing and its claim and restores the prior acting identity. Reset removes tour data; starting another tour also removes an abandoned tour and any tour data older than 30 minutes, and a per-tour token prevents stale tour controls from acting on its replacement. Closing a tour a second time, or after a reset, does nothing.

The **Use donor view** and **Use NGO view** shortcuts and the acting-as selector let visitors try the sample workflows without creating an account. They are demo identity controls, not authentication. The separate **Reset demo data** button in the footer or on `/about` restores the entire sample dataset and removes user-added rows; it asks for confirmation and has a 30-second per-process cooldown. On the hosted demo, data resets when the server restarts or redeploys, and the first load can take about a minute.

## Screenshots

Captured from the production build with the sample data by `npx tsx scripts/screenshots.ts` at 1280x800 and 360x800 (run `npm run build` first).

![Home at 1280 px](docs/screenshots/home-1280.png)

![Listings at 1280 px](docs/screenshots/listings-1280.png)

![Dashboard at 1280 px, full page](docs/screenshots/dashboard-1280-full.png)

| Page | 1280 px | 360 px |
| ---- | ------- | ------ |
| Home | [home-1280.png](docs/screenshots/home-1280.png) | [home-360.png](docs/screenshots/home-360.png) |
| Listings | [listings-1280.png](docs/screenshots/listings-1280.png) | [listings-360.png](docs/screenshots/listings-360.png) |
| Dashboard | [dashboard-1280.png](docs/screenshots/dashboard-1280.png) | [dashboard-360.png](docs/screenshots/dashboard-360.png) |
| Donate | [donate-1280.png](docs/screenshots/donate-1280.png) | [donate-360.png](docs/screenshots/donate-360.png) |
| My activity | [my-1280.png](docs/screenshots/my-1280.png) | [my-360.png](docs/screenshots/my-360.png) |
| Model | [model-1280.png](docs/screenshots/model-1280.png) | [model-360.png](docs/screenshots/model-360.png) |
| About | [about-1280.png](docs/screenshots/about-1280.png) | [about-360.png](docs/screenshots/about-360.png) |

Full-page captures at 1280 px: [listings-1280-full.png](docs/screenshots/listings-1280-full.png) and [dashboard-1280-full.png](docs/screenshots/dashboard-1280-full.png).

## Architecture

- Web: Next.js App Router, React, TypeScript, and Tailwind CSS.
- Persistence: Prisma 7 with SQLite through `@prisma/adapter-libsql`.
- `Organization`: name, string role (`DONOR`/`NGO`), area, and creation time.
- `Listing`: donor, title, food type, quantity in kg, pickup window, location, string status, and creation time.
- `Claim`: one listing, NGO, claim time, and optional pickup time.
- Listing states: `OPEN`, `CLAIMED`, `PICKED_UP`, `EXPIRED`, `UNCOLLECTED`; roles and states are strings.
- Expiry: overdue `OPEN` becomes `EXPIRED`; `CLAIMED` more than two hours past pickup end becomes `UNCOLLECTED` and retains its claim.
- Predictor: plain TypeScript logistic regression using food type, kg, time to pickup end, and pickup start hour.
- The model uses 2,400 generated rows of synthetic data; fixed-seed held-out accuracy is 64.17% versus a 55.21% majority baseline, with no real-world accuracy claim.

## Impact metric definitions

- **kg picked up** — total quantity of listings with status `PICKED_UP`.
- **kg with a final outcome** — total quantity of listings with status `PICKED_UP`, `EXPIRED`, or `UNCOLLECTED`.
- **Rescue rate** — picked-up kg divided by kg with a final outcome. It is shown as unavailable when the denominator is zero; `UNCOLLECTED` contributes to the denominator but not the numerator.
- **Meals equivalent** — picked-up kg divided by `MEAL_KG` (0.4 kg per assumed meal); estimate, assumption not measured.
- **Claim rate** — `CLAIMED`, `PICKED_UP`, and `UNCOLLECTED` listing count divided by counts in `CLAIMED`, `PICKED_UP`, `EXPIRED`, and `UNCOLLECTED` states.
- **Median time to claim** — median duration from listing creation to claim.
- **Seven-day pickup totals** — picked-up kg grouped by Asia/Kolkata calendar day.

## Run locally

Requirements: Node.js 24 and npm.

```sh
npm ci
npx prisma db push
npm run seed
npm run dev
```

`npm run db:init` creates the tables from the checked-in prisma/schema.sql without Prisma's schema engine; the automated tests use it. `npx prisma db push` also works.

`DATABASE_URL` defaults to `file:./dev.db`; `.env.example` contains that value. The seed creates 5 sample organizations and 19 sample listings (10 `PICKED_UP`, 3 `CLAIMED`, 3 `OPEN`, 2 `EXPIRED`, and 1 `UNCOLLECTED`) with 14 claims; it skips seeding when organizations already exist. Demo data resets when the hosted server restarts or redeploys.

## Scripts and tests

- `npm run seed` — idempotently add the sample data if organizations are absent.
- `npm run reseed` — clear and recreate the local sample data; requires a `file:` database URL.
- `npm run db:init` — initialize the local SQLite schema from `prisma/schema.sql` (used where the Prisma schema engine cannot run).
- `npm test` — run 25 pure Node tests; run with `TZ=UTC` and `TZ=Asia/Kolkata` to check both host time zones.
- `npm run test:db` — create a separate `test.db` with `db:init`, then run 37 database service tests; a guard refuses a configured database filename without `test`.
- `npm run check:docs` — seed a disposable `test-docs.db` and check documented sample, metric, test, and model numbers against the repository.
- `npm run verify` — run all pre-merge gates in order: TypeScript, pure tests under UTC and Asia/Kolkata, isolated DB tests, docs checks, and the production build. It stops at and names the first failing step; run it before every merge.
- `npx tsc --noEmit` — TypeScript check.
- `npm run build` — production build.
- `npm run smoke` — start the production build on a free local port, check all seven pages and `/api/health`, then stop the server.
- `npm run gen-data` — generate the disclosed synthetic predictor dataset.
- `npm run train` — train the TypeScript logistic regression and write model weights/metadata.

## Limits

- The hosted demo uses sample data that resets when the server restarts or redeploys.
- The free host may take about a minute to respond on first load.
- Listing title is limited to 80 characters, location to 120, quantity to 0.1–500 kg, and pickup end to 14 days ahead; pickup times are interpreted in Asia/Kolkata.
- A claimed listing becomes `UNCOLLECTED` after its pickup end has passed by more than two hours; its claim remains recorded and pickup cannot then be confirmed.
- The claim predictor is trained only on synthetic data and makes no real-world accuracy claim.
- The acting-as selector is a demo identity control, not real authentication.
- The sample workflow does not establish real-world food safety, availability, or impact results.

## AI disclosure

Built solo. Codex and Kiro were used for code generation in small reviewed steps; Claude was used for code review and drafting documentation. I reviewed and tested the result.

AI tools used: Codex, Kiro and Claude. All code was reviewed and tested by me.

## What's next

- Add real authentication and organization onboarding.
- Move hosted persistence to a managed database.
- Evaluate any future predictor against suitable real-world data before using it for decisions.

## Demo video

The recording run sheet is in [`docs/demo-script.md`](docs/demo-script.md). It uses the guided demo's record mode (`/?record=1`), which plays 2:30 of captions plus page loading; local runs took 2:32 to 2:33.

