# SecondServe — Buildathon draft

## Problem and goal

Campus canteens and hostel messes may have surplus food with a short pickup window, while nearby community organizations need a way to see and claim it. SecondServe is a sample workflow for posting a listing, claiming it as an NGO, and confirming pickup as the donor.

## Core demo

Use the acting-as selector to switch to a sample donor and post a listing. Switch to a sample NGO and claim it, switch back to the listing’s donor, mark it picked up, then open the dashboard. The dashboard reports sample-data measures including kg picked up, kg claimed but not collected, kg with a final outcome, and rescue rate. The demo reset restores the seeded sample state.

## What was built and tested

The app has home, donate, listings, dashboard, my activity, model, and about pages, plus a health endpoint. The isolated flow test posts a 6.25 kg sample listing, checks NGO claim and owner-only pickup, verifies the dashboard changes by exactly 6.25 kg, and confirms reset restores 5 organizations, 19 listings, and 14 claims. The current suites contain 18 pure tests and 24 isolated database tests.

Testing also recorded real failures: the initial Turbopack build hit a CSS worker error and the build command was switched to webpack; Prisma `db push` produced an empty schema-engine error in this sandbox, so isolated database checks use the repository’s `db:init` schema initializer. Local smoke checks have timed out connecting to localhost in the sandbox; those route checks are marked unverified when they could not run.

## Tools and contribution

Next.js App Router, React, TypeScript, Tailwind CSS, Prisma 7, SQLite through `@prisma/adapter-libsql`, and a TypeScript logistic-regression predictor trained on synthetic data. Built solo with Codex-generated code in small reviewed steps; Claude was used for code review and documentation.

**Demo video:** [TODO: demo video link]  
**Screenshots:** [TODO: screenshots]  
**Discord question date:** [TODO: Buildathon Discord question date]
