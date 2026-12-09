# Submission facts

Facts below are verifiable in this repository.

## Stack

- Next.js App Router, React, and TypeScript.
- Tailwind CSS.
- Prisma 7.10.1 with SQLite through `@prisma/adapter-libsql`.
- Claim-likelihood model: logistic regression implemented in TypeScript; model weights and metadata are in `lib/model.json`.

## Routes

- Pages: `/`, `/donate`, `/listings`, `/dashboard`, `/my`, `/model`, and `/about`.
- Health endpoint: `/api/health`.

## Sample seed

- 5 organizations, 19 listings, and 14 claims.
- Listing statuses: 10 `PICKED_UP`, 3 `CLAIMED`, 3 `OPEN`, 2 `EXPIRED`, and 1 `UNCOLLECTED`.

## Dashboard metric definitions

- `kg picked up`: sum of `quantityKg` for `PICKED_UP` listings.
- `kg with a final outcome`: sum of `quantityKg` for `PICKED_UP`, `EXPIRED`, and `UNCOLLECTED` listings.
- `Rescue rate`: picked-up kg divided by kg with a final outcome; `UNCOLLECTED` is denominator-only, and a zero denominator is shown as unavailable.
- `kg claimed but not collected`: sum of `quantityKg` for `UNCOLLECTED` listings.
- `Meals equivalent`: picked-up kg divided by `MEAL_KG` (0.4 kg); labelled “estimate, assumption not measured”.
- Claim rate: `CLAIMED`, `PICKED_UP`, and `UNCOLLECTED` listing count divided by counts in `CLAIMED`, `PICKED_UP`, `EXPIRED`, and `UNCOLLECTED` states.
- Expiry: overdue `OPEN` listings become `EXPIRED`; `CLAIMED` listings more than two hours past `pickupEnd` become `UNCOLLECTED`, retaining their claim row and rejecting pickup confirmation.
- Median time to claim: median duration from `Listing.createdAt` to `Claim.claimedAt`.
- Seven-day pickup totals: `PICKED_UP` kg bucketed by Asia/Kolkata calendar day using `Claim.pickedUpAt`.

## Verification counts

- Pure Node test suite: 21 tests (`npm test`).
- Isolated Prisma service test suite: 37 tests (`npm run test:db`); it initializes `test.db` through `npm run db:init`.
- The pure suite was run with both `TZ=UTC` and `TZ=Asia/Kolkata`.

## Demo mode

- The acting-as selector uses sample organizations and is not authentication.
- The guided demo creates a temporary “Guided demo: canteen lunch trays (sample)” listing, uses the selected sample NGO to claim it and the owning sample donor to confirm pickup, then cleans up that listing and its claim when closed.
- Reset removes abandoned tour rows; starting another tour cleans up the previous tour for that browser and any tour rows older than 30 minutes. A per-tour token prevents stale controls from mutating a replacement tour.
- Reset controls are available in the footer and on `/about`, ask for confirmation, and enforce a 30-second per-process cooldown.
- On the hosted demo, sample data resets when the server restarts or redeploys; the first load can take about a minute.

## Research context

- A 2022 U.S. university foodservice survey included 57 respondents. Reported food-donation barriers included labor (44%), liability concerns (30%), infrastructure (26%), and lack of recipient partnerships (21%). The study notes measurement inconsistency and does not validate conditions in SecondServe's target setting.
- A 2026 paper describes a related donor-to-NGO platform with listings, requests, and status tracking. Its high-level workflow is prior art; it is not evidence of SecondServe's novelty or effectiveness.
- See [`docs/RESEARCH_CONTEXT.md`](RESEARCH_CONTEXT.md) for source descriptions and limitations.
- The supplied file named as a ReFED DOCX is plain text rather than a valid DOCX package and was not used as a source.

## Synthetic predictor

- Dataset: 2,400 generated rows, including a 480-row held-out set.
- Held-out accuracy: 64.17%.
- Majority-class baseline accuracy: 55.21%.
- Both data and training generation use fixed seeds. These are synthetic-data measurements, not a real-world accuracy claim.
