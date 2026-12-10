# SecondServe — Buildathon draft

**Live demo:** [SecondServe](https://secondserve-i4r1.onrender.com)  
**Repository:** [hafeza-zainab/SecondServe](https://github.com/hafeza-zainab/SecondServe)

## Problem and goal

Campus canteens and hostel messes may have surplus food with a short pickup window, while nearby community organizations need a way to see and claim it. SecondServe is a sample workflow for posting a listing, claiming it as an NGO, and confirming pickup as the donor.

Research context: a survey of 57 U.S. university foodservice representatives reported labor, perceived liability, infrastructure, and recipient-partnership barriers to donation. This is background from a U.S. sample, not local validation. A 2026 paper describes a similar donor-NGO web workflow, so this submission does not claim the basic platform idea is novel. The prototype focuses on recording the claim-to-pickup handoff and uncollected outcomes. See [research notes](../RESEARCH_CONTEXT.md).

## Core demo

Click **Start guided demo** for a 7-step captioned walkthrough with Back and Next, or open `/?record=1` for a version that plays by itself in about 2.5 minutes. It posts a temporary sample listing, claims it as a sample NGO, confirms pickup as the donor, and moves through Donate, My activity, Listings, Dashboard, Model, and About while captions explain each step. Closing the tour removes only the tour listing and claim. The dashboard reports sample-data measures including kg picked up, kg claimed but not collected, kg with a final outcome, and rescue rate.

## What was built and tested

The app has home, donate, listings, dashboard, my activity, model, and about pages, plus a health endpoint. The isolated flow test posts a 6.25 kg sample listing, checks NGO claim and owner-only pickup, verifies the dashboard changes by exactly 6.25 kg, and confirms reset restores 5 organizations, 19 listings, and 14 claims. Additional guided-tour tests cover cleanup, reset, and owner checks. The current suites contain 25 pure tests and 37 isolated database tests.

Testing also recorded real failures: the initial Turbopack build hit a CSS worker error and the build command was switched to webpack; inside the Codex sandbox, `prisma db push` failed with an empty schema-engine error. `npm run db:init` creates the tables from the checked-in prisma/schema.sql without Prisma's schema engine; the automated tests use it. `npx prisma db push` also works.

## Tools and contribution

Next.js App Router, React, TypeScript, Tailwind CSS, Prisma 7, SQLite through `@prisma/adapter-libsql`, and a TypeScript logistic-regression predictor trained on synthetic data. Built solo. Codex and Kiro were used for code generation in small reviewed steps; Claude was used for code review and drafting documentation. I reviewed and tested the result.

AI tools used: Codex, Kiro and Claude. All code was reviewed and tested by me.

**Demo video:** [TODO: demo video link]  
**Screenshots:** [TODO: Buildathon screenshots]  
**Discord question date:** [TODO: Buildathon Discord question date]
