# SecondServe working rules

- Diagnose first.
- Make one scoped change at a time.
- Verify after each step, and commit after each step.
- Do not do anything the task does not list.
- Do not push or merge.
- Always disclose AI tools used (Codex, Kiro, Claude).

## Do not touch

- Prisma schema (`prisma/schema.prisma`, `prisma/schema.sql`)
- Claim flow (`claimListing` and `markPickedUp` in `lib/services/listings.ts`, and the pages that call them)
- Predictor (`lib/predict.ts`) and `lib/model.json`
- Seed quantities in `prisma/seed.ts`
- CI workflow (`.github/workflows/ci.yml`)
