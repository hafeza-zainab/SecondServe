# SecondServe — GenHacks project page draft

**Live demo:** [SecondServe](https://secondserve-i4r1.onrender.com)  
**Repository:** [hafeza-zainab/SecondServe](https://github.com/hafeza-zainab/SecondServe)

SecondServe is a campus food-sharing demo for coordinating sample surplus-food listings from canteens and hostel messes with nearby community organizations. A donor posts a listing with its pickup window; an NGO claims it; the donor confirms pickup. The dashboard shows sample kg picked up, kg claimed but not collected, final-outcome kilograms, and rescue rate. The project uses Next.js, TypeScript, Tailwind CSS, Prisma, and SQLite. Its claim-likelihood estimate comes from a logistic-regression model trained on synthetic data, with no real-world accuracy claim. The acting-as selector is a demo identity control, not authentication, and the sample database resets when the hosted server restarts or redeploys.

Research grounding is qualified: a survey of 57 U.S. university foodservice representatives reported labor and liability barriers to donation, but it is not local validation. A related 2026 paper describes a similar donor-NGO workflow, so this project does not claim to be the first such platform. See [research notes](../RESEARCH_CONTEXT.md).

Built solo. Codex and Kiro were used for code generation in small reviewed steps; Claude was used for code review and drafting documentation. I reviewed and tested the result. The current repository has 25 pure tests and 37 isolated database tests.

AI tools used: Codex, Kiro and Claude. All code was reviewed and tested by me.

**Track:** [TODO: choose track]  
**Demo video:** [TODO: demo video link]  
**Screenshots:** [TODO: GenHacks screenshots]  
**Discord question date:** [TODO: GenHacks Discord question date]
