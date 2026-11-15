# SecondServe — Arbiter draft

## What it does

SecondServe demonstrates a way for campus canteens and hostel messes to post sample surplus-food listings, for an NGO to claim a listing, and for its donor to confirm pickup. Its dashboard distinguishes picked-up kilograms from food claimed but not collected and reports sample-data outcome measures.

## How it was built

The web app uses Next.js App Router, React, TypeScript, and Tailwind CSS. Prisma 7 and SQLite store organizations, listings, and claims. A TypeScript logistic-regression model estimates claim likelihood from generated synthetic data; it is not evidence of real-world accuracy. The demo uses sample organizations and has no real authentication.

The isolated database walkthrough test creates a sample listing, claims it as an NGO, rejects pickup by another donor, confirms pickup by the owner, checks that dashboard kilograms change by the listing quantity, and verifies reset restores the seed. Current test counts are 18 pure tests and 24 database tests.

## Theme: food waste and measuring success

Surplus food can go unused when donors and nearby organizations cannot coordinate before a pickup window closes. A future deployment should measure whether listings reach pickup, how many kilograms are picked up, how much claimed food is not collected, and the rescue rate (picked-up kg divided by kg with a final outcome). The current figures describe sample data only and do not claim measured community impact.

## What’s next and possible deployment

Next steps are real authentication and organization onboarding, managed persistence, and evaluation of a future predictor against suitable real-world data. A campus deployment could give each participating canteen or hostel mess a donor account, onboard local NGOs, and operate the listing and pickup workflow on a maintained host with persistent storage. That would require privacy, food-safety, and operational procedures before use; no such deployment or pilot is claimed here.

**Demo video:** [TODO: demo video link]  
**Screenshots:** [TODO: screenshots]  
**Discord question date:** [TODO: Arbiter Discord question date]
