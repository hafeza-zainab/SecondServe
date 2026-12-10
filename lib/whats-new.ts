// Recent changes to the project, written only from facts recorded in
// TESTING.md, README.md and the git history. Dates are in IST, newest first.
export type WhatsNewEntry = {
  // ISO calendar date (YYYY-MM-DD) in IST; ISO strings also sort lexicographically.
  date: string;
  title: string;
  sentence: string;
};

export const WHATS_NEW_ENTRIES: readonly WhatsNewEntry[] = [
  {
    date: "2026-12-09",
    title: "A 7-step guided tour with record mode",
    sentence:
      "The guided demo is now seven captioned steps moved with Back and Next, and record mode at /?record=1 plays them automatically after Space, pausing on Space again and closing on Esc."
  },
  {
    date: "2026-12-09",
    title: "Reset demo inside the tour",
    sentence:
      "The tour panel now has a Reset demo control that restores the sample starting state (5 organizations, 19 listings, 14 claims) for a clean retake."
  },
  {
    date: "2026-12-08",
    title: "Tour captions stay clear of page content",
    sentence:
      "Captions are now larger and high-contrast, and below 640 px the caption panel moves to the top of the screen in a compact form so it no longer covers what it explains."
  },
  {
    date: "2026-12-08",
    title: "Pages fit a 360 px screen again",
    sentence:
      "A header grid fix stopped pages rendering 400 px wide on a 360 px screen, verified by the automated screenshot check at both widths."
  },
  {
    date: "2026-12-04",
    title: "CI runs the same gate as local verification",
    sentence:
      "The GitHub Actions workflow now runs npm run verify, matching the local pre-merge check."
  },
  {
    date: "2026-11-22",
    title: "One pre-merge command",
    sentence:
      "npm run verify runs the TypeScript check, the pure tests under UTC and Asia/Kolkata, the isolated database tests, the docs-number check, and the production build, stopping at the first failure."
  },
  {
    date: "2026-11-15",
    title: "Documented numbers are checked automatically",
    sentence:
      "npm run check:docs seeds a disposable database and verifies the documented sample counts, metrics, test counts, and model figures against the repository."
  }
];
