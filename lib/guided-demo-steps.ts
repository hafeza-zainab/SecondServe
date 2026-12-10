import model from "./model.json";

// The guided demo's steps in order. This file has no React or database code, so
// the order, captions and durations can be tested directly. A step shows one or
// more views (pages); its duration is shared evenly between its views.

export type GuidedDemoPath = "/" | "/donate" | "/my" | "/listings" | "/dashboard" | "/model" | "/about";
export type GuidedDemoIdentity = "donor" | "ngo";
export type GuidedDemoAction = "post" | "claim" | "pickUp";
// What the tour keeps clear of the caption panel on each view.
export type GuidedDemoFocus =
  | "homeIntro"
  | "donateForm"
  | "tourListing"
  | "expiredListings"
  | "impactFigures"
  | "modelScores"
  | "aiDisclosure";

export type GuidedDemoView = {
  path: GuidedDemoPath;
  // The page's h1 once it has loaded for this view.
  heading: string;
  caption: string;
  focus: GuidedDemoFocus;
};

export type GuidedDemoStep = {
  id: "problem" | "post" | "claim" | "pickup" | "dashboard" | "predictor" | "built";
  title: string;
  durationMs: number;
  // The acting identity the step's pages need; null keeps the current one.
  identity: GuidedDemoIdentity | null;
  // Runs once, the first time the tour reaches the step. Going back does not undo it.
  action: GuidedDemoAction | null;
  // Whether the caption panel shows the tour listing and its status.
  showsListing: boolean;
  views: readonly GuidedDemoView[];
};

export type GuidedDemoPosition = { step: number; view: number };
// Manual mode (the Home button) waits for Back and Next. Record mode (/?record=1)
// advances on its own using each step's duration and takes keyboard commands.
export type GuidedDemoMode = "manual" | "record";

function percent(value: number) {
  return `${(value * 100).toFixed(2)}%`;
}

export const GUIDED_DEMO_HELD_OUT_ACCURACY = percent(model.metadata.heldOutAccuracy);
export const GUIDED_DEMO_MAJORITY_BASELINE = percent(model.metadata.majorityClassBaselineAccuracy);

export const GUIDED_DEMO_STEPS: readonly GuidedDemoStep[] = [
  {
    id: "problem",
    title: "Good food gets thrown away",
    durationMs: 15_000,
    identity: null,
    action: null,
    showsListing: false,
    views: [{
      path: "/",
      heading: "Good food deserves a second serve.",
      caption: "Campus canteens and hostel messes can be left with surplus food that ends up in the bin. SecondServe helps them pass it to nearby NGOs before it goes to waste.",
      focus: "homeIntro"
    }]
  },
  {
    id: "post",
    title: "A donor posts surplus food",
    durationMs: 25_000,
    identity: "donor",
    action: "post",
    showsListing: true,
    views: [{
      path: "/donate",
      heading: "Post a food listing",
      caption: "Here a donor enters what the food is, how much there is and when it can be collected. The tour has just posted a sample listing as the donor, shown in this panel.",
      focus: "donateForm"
    }]
  },
  {
    id: "claim",
    title: "An NGO claims it",
    durationMs: 25_000,
    identity: "ngo",
    action: "claim",
    showsListing: true,
    views: [{
      path: "/my",
      heading: "My claims",
      caption: "Acting as a sample NGO, the tour claims the listing. The app checks it is still open and records the claim in one all-or-nothing step, so two NGOs can never claim the same food.",
      focus: "tourListing"
    }]
  },
  {
    id: "pickup",
    title: "Pickup and expired listings",
    durationMs: 20_000,
    identity: "donor",
    action: "pickUp",
    showsListing: true,
    views: [
      {
        path: "/my",
        heading: "My listings",
        caption: "Back as the donor, the tour confirms the food was collected, and the listing now shows PICKED_UP.",
        focus: "tourListing"
      },
      {
        path: "/listings",
        heading: "Available listings",
        caption: "On the listings page, food whose pickup time has passed is marked EXPIRED and sorted last, after food that can still be claimed.",
        focus: "expiredListings"
      }
    ]
  },
  {
    id: "dashboard",
    title: "The dashboard counts rescued food",
    durationMs: 25_000,
    identity: null,
    action: null,
    showsListing: true,
    views: [{
      path: "/dashboard",
      heading: "Impact dashboard",
      caption: "“kg picked up” is the food actually rescued, and it now includes this tour’s listing. “kg claimed, awaiting pickup” is food an NGO has claimed but not collected, so it is not counted yet.",
      focus: "impactFigures"
    }]
  },
  {
    id: "predictor",
    title: "A claim-likelihood estimate",
    durationMs: 20_000,
    identity: null,
    action: null,
    showsListing: false,
    views: [{
      path: "/model",
      heading: "Claim-likelihood model",
      caption: `A small model estimates how likely a listing is to be claimed: ${GUIDED_DEMO_HELD_OUT_ACCURACY} correct on held-out rows, against a ${GUIDED_DEMO_MAJORITY_BASELINE} majority-class baseline. It was trained only on synthetic data, so it makes no real-world accuracy claim.`,
      focus: "modelScores"
    }]
  },
  {
    id: "built",
    title: "How it was built and tested",
    durationMs: 20_000,
    identity: null,
    action: null,
    showsListing: false,
    views: [{
      path: "/about",
      heading: "About SecondServe",
      caption: "SecondServe is built with Next.js and Prisma, and its test runs are logged in TESTING.md. Codex and Kiro generated code in small reviewed steps and Claude helped with review and docs, as the AI disclosure on this page says.",
      focus: "aiDisclosure"
    }]
  }
];

export const GUIDED_DEMO_FIRST_POSITION: GuidedDemoPosition = { step: 0, view: 0 };

export function guidedDemoView({ step, view }: GuidedDemoPosition) {
  return GUIDED_DEMO_STEPS[step].views[view];
}

export function nextGuidedDemoPosition({ step, view }: GuidedDemoPosition): GuidedDemoPosition | null {
  if (view + 1 < GUIDED_DEMO_STEPS[step].views.length) return { step, view: view + 1 };
  return step + 1 < GUIDED_DEMO_STEPS.length ? { step: step + 1, view: 0 } : null;
}

export function previousGuidedDemoPosition({ step, view }: GuidedDemoPosition): GuidedDemoPosition | null {
  if (view > 0) return { step, view: view - 1 };
  return step > 0 ? { step: step - 1, view: GUIDED_DEMO_STEPS[step - 1].views.length - 1 } : null;
}

// How long a view stays on screen in record mode.
export function guidedDemoViewDurationMs({ step }: GuidedDemoPosition) {
  const { durationMs, views } = GUIDED_DEMO_STEPS[step];
  return durationMs / views.length;
}

// Audio may extend a view when its clip is longer than the target. Missing or
// muted audio leaves the target unchanged.
export function effectiveGuidedDemoDurationMs(targetMs: number, clipDurationMs: number | null, audioEnabled: boolean) {
  return audioEnabled && clipDurationMs !== null
    ? Math.max(targetMs, clipDurationMs + 1_000)
    : targetMs;
}

export type GuidedDemoAudioKeyEffect = "toggle-pause" | "stop";

export function guidedDemoAudioKeyEffect(command: GuidedDemoKeyCommand): GuidedDemoAudioKeyEffect {
  return command === "togglePause" ? "toggle-pause" : "stop";
}

export const GUIDED_DEMO_TOTAL_MS = GUIDED_DEMO_STEPS.reduce((total, step) => total + step.durationMs, 0);

// Record-mode time spent on the views before this one.
export function guidedDemoElapsedBeforeMs(position: GuidedDemoPosition) {
  let elapsed = 0;
  for (let current: GuidedDemoPosition | null = GUIDED_DEMO_FIRST_POSITION; current; current = nextGuidedDemoPosition(current)) {
    if (current.step === position.step && current.view === position.view) return elapsed;
    elapsed += guidedDemoViewDurationMs(current);
  }
  throw new Error(`No guided demo view at step ${position.step}, view ${position.view}.`);
}

// Record mode starts from Home with ?record=1.
export function isGuidedDemoRecordSearch(search: string) {
  return new URLSearchParams(search).get("record") === "1";
}

export type GuidedDemoKeyCommand = "togglePause" | "next" | "previous" | "exit";
export type GuidedDemoKeyInput = {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  // Where focus is: a form field, a button, or anything else.
  target: "field" | "button" | "other";
};

// Space pauses or resumes, the arrows move one view, and Esc exits, in record mode only.
// Keys typed into a form field, held-down repeats and shortcuts with a modifier are left
// alone, and Space on a focused button keeps pressing that button.
export function guidedDemoKeyCommand(mode: GuidedDemoMode, input: GuidedDemoKeyInput): GuidedDemoKeyCommand | null {
  if (mode !== "record" || input.target === "field" || input.repeat) return null;
  if (input.altKey || input.ctrlKey || input.metaKey || input.shiftKey) return null;
  switch (input.key) {
    case " ":
      return input.target === "button" ? null : "togglePause";
    case "ArrowRight":
      return "next";
    case "ArrowLeft":
      return "previous";
    case "Escape":
      return "exit";
    default:
      return null;
  }
}
