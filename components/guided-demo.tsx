"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  claimGuidedDemoAction,
  cleanUpGuidedDemoAction,
  pickUpGuidedDemoAction,
  startGuidedDemoAction,
  switchGuidedDemoToDonorAction,
  switchGuidedDemoToNgoAction
} from "../app/actions/guided-demo";
import { CLAIMED, OPEN, PICKED_UP } from "../lib/constants";
import {
  GUIDED_DEMO_FIRST_POSITION,
  GUIDED_DEMO_STEPS,
  GUIDED_DEMO_TOTAL_MS,
  guidedDemoElapsedBeforeMs,
  guidedDemoKeyCommand,
  guidedDemoView,
  guidedDemoViewDurationMs,
  isGuidedDemoRecordSearch,
  nextGuidedDemoPosition,
  previousGuidedDemoPosition,
  type GuidedDemoAction,
  type GuidedDemoFocus,
  type GuidedDemoIdentity,
  type GuidedDemoKeyInput,
  type GuidedDemoMode,
  type GuidedDemoPosition,
  type GuidedDemoView
} from "../lib/guided-demo-steps";

type DemoListing = Awaited<ReturnType<typeof startGuidedDemoAction>>;
type Phase = "idle" | "running" | "complete" | "error";
type ListingStatus = typeof OPEN | typeof CLAIMED | typeof PICKED_UP;

const STEP_COUNT = GUIDED_DEMO_STEPS.length;
// A cold free host can take a while to render a page; after this the tour shows the step anyway.
const PAGE_WAIT_MS = 15_000;
const RECORD_TICK_MS = 250;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function keyTarget(target: EventTarget | null): GuidedDemoKeyInput["target"] {
  if (!(target instanceof HTMLElement)) return "other";
  if (target.isContentEditable || target.closest("input, textarea, select")) return "field";
  if (target.closest("button, [role='button']")) return "button";
  return "other";
}

function textOf(element: Element | null | undefined) {
  return element?.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

function present(elements: (Element | null | undefined)[]) {
  return elements.filter((element): element is Element => Boolean(element));
}

function findListingCard(title: string) {
  return [...document.querySelectorAll("main li")].find((item) => textOf(item.querySelector("h2")) === title) ?? null;
}

// The page is ready when it has replaced the loading screen with the view's heading,
// and a tour listing card (where the view shows one) has the expected status.
function isViewReady(view: GuidedDemoView, listing: DemoListing | null, status: ListingStatus) {
  if (window.location.pathname !== view.path) return false;
  const main = document.querySelector("main");
  if (!main || main.getAttribute("aria-busy") === "true") return false;
  if (textOf(main.querySelector("h1")) !== view.heading) return false;
  if (view.focus === "tourListing" && listing) {
    return textOf(findListingCard(listing.title)?.querySelector(".status-badge")) === status;
  }
  return true;
}

// The page elements each view keeps clear of the caption panel, most important first.
function focusElements(focus: GuidedDemoFocus, listing: DemoListing | null): Element[] {
  const main = document.querySelector("main");
  if (!main) return [];
  const withText = (selector: string, text: string) =>
    [...main.querySelectorAll(selector)].filter((element) => textOf(element) === text);
  switch (focus) {
    case "homeIntro": {
      const heading = main.querySelector("h1");
      return present([heading, heading?.nextElementSibling]);
    }
    case "donateForm":
      return present([
        main.querySelector("h1"),
        [...main.querySelectorAll("form p")].find((paragraph) => textOf(paragraph).startsWith("Posting as")),
        main.querySelector('input[name="title"]')
      ]);
    case "tourListing": {
      const card = listing ? findListingCard(listing.title) : null;
      return present([card?.querySelector("h2"), card?.querySelector(".status-badge")]);
    }
    case "expiredListings":
      return [...main.querySelectorAll("li")]
        .filter((item) => item.querySelector(".status-expired"))
        .flatMap((item) => present([item.querySelector("h2"), ...item.querySelectorAll(".status-badge")]));
    case "impactFigures":
      return ["kg picked up", "kg claimed, awaiting pickup"]
        .flatMap((label) => withText("article h2", label).map((heading) => heading.closest("article") ?? heading));
    case "modelScores":
      return [
        ...["Held-out accuracy", "Majority-class baseline"]
          .flatMap((label) => withText("article h3", label).map((heading) => heading.closest("article") ?? heading)),
        ...withText("p", "synthetic data; no real-world accuracy claim")
      ];
    case "aiDisclosure":
      return withText("section h2", "AI disclosure").map((heading) => heading.closest("section") ?? heading);
  }
}

// Scrolls so the focus elements sit in the part of the screen the panel does not cover.
// If they cannot all fit, the first (most important) one is placed at the top of that area.
function placeFocusClearOfPanel(elements: Element[], panel: HTMLElement | null) {
  window.scrollTo({ top: 0, behavior: "instant" });
  if (elements.length === 0 || !panel) return;
  const margin = 16;
  const panelBox = panel.getBoundingClientRect();
  const panelAtTop = panelBox.top < window.innerHeight / 2;
  const clearTop = panelAtTop ? panelBox.bottom + margin : margin;
  const clearBottom = panelAtTop ? window.innerHeight - margin : panelBox.top - margin;
  const boxes = elements.map((element) => element.getBoundingClientRect());
  const top = Math.min(...boxes.map((box) => box.top));
  const bottom = Math.max(...boxes.map((box) => box.bottom));
  const offset = bottom - top > clearBottom - clearTop || top < clearTop
    ? top - clearTop
    : Math.max(0, bottom - clearBottom);
  if (offset > 0) window.scrollTo({ top: window.scrollY + offset, behavior: "instant" });
}

export function GuidedDemo() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("idle");
  const [position, setPosition] = useState<GuidedDemoPosition>(GUIDED_DEMO_FIRST_POSITION);
  // Bumped once each view's page has loaded, so the panel and page are placed together.
  const [placedView, setPlacedView] = useState(0);
  const [listing, setListing] = useState<DemoListing | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [listingStatus, setListingStatus] = useState<ListingStatus>(OPEN);
  const [mode, setMode] = useState<GuidedDemoMode>("manual");
  const [paused, setPaused] = useState(false);
  // Record mode: time spent on the current view so far.
  const [viewElapsedMs, setViewElapsedMs] = useState(0);
  const panelRef = useRef<HTMLElement>(null);
  const phaseRef = useRef<Phase>("idle");
  const modeRef = useRef<GuidedDemoMode>("manual");
  const pausedRef = useRef(false);
  // Record mode: the view's elapsed time is the time banked before the last pause plus
  // the time since the clock last started. The clock is not running while paused or
  // while the next page is loading.
  const bankedMsRef = useRef(0);
  const clockStartedAt = useRef<number | null>(null);
  const positionRef = useRef<GuidedDemoPosition>(GUIDED_DEMO_FIRST_POSITION);
  const busyRef = useRef(false);
  const activeListing = useRef<DemoListing | null>(null);
  const activeRunToken = useRef<string | null>(null);
  const statusRef = useRef<ListingStatus>(OPEN);
  const identityRef = useRef<GuidedDemoIdentity | null>(null);
  const completedActions = useRef(new Set<GuidedDemoAction>());

  function changePhase(next: Phase) {
    phaseRef.current = next;
    setPhase(next);
  }

  function changeStatus(next: ListingStatus) {
    statusRef.current = next;
    setListingStatus(next);
  }

  function elapsedOnView() {
    const started = clockStartedAt.current;
    return bankedMsRef.current + (started === null ? 0 : performance.now() - started);
  }

  function stopClock() {
    bankedMsRef.current = elapsedOnView();
    clockStartedAt.current = null;
  }

  function startViewClock() {
    bankedMsRef.current = 0;
    clockStartedAt.current = pausedRef.current ? null : performance.now();
    setViewElapsedMs(0);
  }

  function changePaused(next: boolean) {
    pausedRef.current = next;
    setPaused(next);
  }

  function togglePause() {
    if (phaseRef.current !== "running") return;
    if (pausedRef.current) {
      changePaused(false);
      // While the next page is still loading, the clock starts once it has been placed.
      if (!busyRef.current) clockStartedAt.current = performance.now();
    } else {
      stopClock();
      changePaused(true);
      setViewElapsedMs(bankedMsRef.current);
    }
  }

  function forgetTour() {
    activeListing.current = null;
    activeRunToken.current = null;
    identityRef.current = null;
    completedActions.current.clear();
    setListing(null);
    changeStatus(OPEN);
  }

  async function ensureIdentity(identity: GuidedDemoIdentity | null) {
    const runToken = activeRunToken.current;
    if (!identity || !runToken || identityRef.current === identity) return;
    if (identity === "ngo") await switchGuidedDemoToNgoAction(runToken);
    else await switchGuidedDemoToDonorAction(runToken);
    identityRef.current = identity;
  }

  async function runAction(action: GuidedDemoAction) {
    if (action === "post") {
      const created = await startGuidedDemoAction();
      activeListing.current = created;
      activeRunToken.current = created.runToken;
      identityRef.current = "donor";
      setListing(created);
      changeStatus(OPEN);
      return;
    }
    const runToken = activeRunToken.current;
    if (!runToken) throw new Error("The guided demo listing has not been posted.");
    if (action === "claim") {
      await claimGuidedDemoAction(runToken);
      changeStatus(CLAIMED);
    } else {
      await pickUpGuidedDemoAction(runToken);
      changeStatus(PICKED_UP);
    }
  }

  async function goTo(target: GuidedDemoPosition) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    clockStartedAt.current = null;
    try {
      const identityBefore = identityRef.current;
      const actionsBefore = completedActions.current.size;
      // Post, claim and pickup each run once, in order, the first time the tour reaches them.
      for (const step of GUIDED_DEMO_STEPS.slice(0, target.step + 1)) {
        if (step.action && !completedActions.current.has(step.action)) {
          await ensureIdentity(step.identity);
          await runAction(step.action);
          completedActions.current.add(step.action);
        }
      }
      await ensureIdentity(GUIDED_DEMO_STEPS[target.step].identity);
      const view = guidedDemoView(target);
      const changed = identityRef.current !== identityBefore || completedActions.current.size !== actionsBefore;
      if (window.location.pathname !== view.path) router.push(view.path, { scroll: false });
      else if (changed) router.refresh();
      const deadline = Date.now() + PAGE_WAIT_MS;
      while (!isViewReady(view, activeListing.current, statusRef.current) && Date.now() < deadline) {
        await wait(50);
      }
      positionRef.current = target;
      setPosition(target);
      setPlacedView((count) => count + 1);
      startViewClock();
    } catch {
      changePhase("error");
      setError("The demo stopped before completing. It will try to remove its temporary listing.");
      if (activeRunToken.current) {
        try {
          await cleanUpGuidedDemoAction(activeRunToken.current);
          forgetTour();
          router.push("/");
        } catch {
          setError("Automatic cleanup failed. The demo listing may still be present; Reset demo data also removes all user-added rows.");
        }
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function startDemo(nextMode: GuidedDemoMode) {
    // As before, a new start is ignored only while a tour is running; it replaces a
    // stopped or completed one (its listing is removed when the new one is posted).
    if (phaseRef.current === "running" || busyRef.current) return;
    forgetTour();
    setError("");
    modeRef.current = nextMode;
    setMode(nextMode);
    // Record mode opens paused on step 1, so the screen recorder can be started first.
    changePaused(nextMode === "record");
    bankedMsRef.current = 0;
    clockStartedAt.current = null;
    setViewElapsedMs(0);
    positionRef.current = GUIDED_DEMO_FIRST_POSITION;
    setPosition(GUIDED_DEMO_FIRST_POSITION);
    changePhase("running");
    void goTo(GUIDED_DEMO_FIRST_POSITION);
  }

  function goNext() {
    if (phaseRef.current !== "running" || busyRef.current) return;
    const next = nextGuidedDemoPosition(positionRef.current);
    if (next) {
      void goTo(next);
    } else {
      clockStartedAt.current = null;
      changePhase("complete");
    }
  }

  function goBack() {
    if (busyRef.current) return;
    if (phaseRef.current === "complete") {
      // The last view is still on screen; show it again for its full time.
      changePhase("running");
      startViewClock();
      return;
    }
    const previous = previousGuidedDemoPosition(positionRef.current);
    if (phaseRef.current === "running" && previous) void goTo(previous);
  }

  async function finishDemo() {
    if (busyRef.current) return;
    const runToken = activeRunToken.current;
    busyRef.current = true;
    setBusy(true);
    try {
      if (runToken) {
        await cleanUpGuidedDemoAction(runToken);
        router.push("/");
      }
      forgetTour();
      setError("");
      changePhase("idle");
    } catch {
      setError("Could not remove the tour listing. Reset demo data also removes all user-added rows.");
      changePhase("error");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const startDemoRef = useRef(startDemo);
  startDemoRef.current = startDemo;
  const keyCommandRef = useRef((_event: KeyboardEvent) => {});
  keyCommandRef.current = (event: KeyboardEvent) => {
    const command = guidedDemoKeyCommand(modeRef.current, {
      key: event.key,
      altKey: event.altKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
      repeat: event.repeat,
      target: keyTarget(event.target)
    });
    if (!command) return;
    event.preventDefault();
    if (command === "togglePause") togglePause();
    else if (command === "next") goNext();
    else if (command === "previous") goBack();
    else void finishDemo();
  };
  const tickRef = useRef(() => {});
  tickRef.current = () => {
    if (clockStartedAt.current === null) return;
    const elapsed = elapsedOnView();
    setViewElapsedMs(elapsed);
    if (elapsed >= guidedDemoViewDurationMs(positionRef.current)) goNext();
  };

  useEffect(() => {
    const start = () => startDemoRef.current("manual");
    window.addEventListener("secondserve:start-guided-demo", start);
    // Record mode: open Home with ?record=1.
    if (window.location.pathname === "/" && isGuidedDemoRecordSearch(window.location.search)) {
      startDemoRef.current("record");
    }
    return () => window.removeEventListener("secondserve:start-guided-demo", start);
  }, []);

  const recording = mode === "record" && phase !== "idle";
  useEffect(() => {
    if (!recording) return;
    const onKeyDown = (event: KeyboardEvent) => keyCommandRef.current(event);
    window.addEventListener("keydown", onKeyDown);
    const timer = window.setInterval(() => tickRef.current(), RECORD_TICK_MS);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.clearInterval(timer);
    };
  }, [recording]);

  // Runs after the new caption has rendered, so the panel's final size is known.
  useLayoutEffect(() => {
    if (placedView === 0 || phaseRef.current !== "running") return;
    placeFocusClearOfPanel(
      focusElements(guidedDemoView(positionRef.current).focus, activeListing.current),
      panelRef.current
    );
  }, [placedView]);

  if (phase === "idle") return null;
  const step = GUIDED_DEMO_STEPS[position.step];
  const view = step.views[position.view];
  const running = phase === "running";
  const isLastView = nextGuidedDemoPosition(position) === null;
  // Record mode shows only the captions while it plays; controls appear when paused.
  const showControls = mode === "manual" || paused || !running;
  const progress = mode === "record"
    ? (guidedDemoElapsedBeforeMs(position) + Math.min(viewElapsedMs, guidedDemoViewDurationMs(position))) / GUIDED_DEMO_TOTAL_MS
    : (position.step + 1) / STEP_COUNT;

  return (
    // Below 640 px the stacked header pushes page content to the lower part of the
    // screen, so the compact panel sits at the top, where it covers only the header.
    <aside ref={panelRef} aria-label="Guided demo" className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-3xl rounded-2xl border border-gray-700 bg-gray-950 p-4 text-white shadow-2xl sm:inset-x-6 sm:bottom-6 sm:p-5 narrow:inset-x-2 narrow:top-2 narrow:bottom-auto narrow:max-h-[30svh] narrow:overflow-y-auto narrow:p-3" aria-live="polite" aria-atomic="true">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-widest text-green-300">SecondServe · guided sample demo</p>
          <h2 className="mt-1 text-lg font-bold sm:text-xl narrow:text-base">
            {running ? `Step ${position.step + 1} of ${STEP_COUNT} · ${step.title}` : phase === "complete" ? "Walkthrough complete" : "Walkthrough stopped"}
          </h2>
        </div>
        {showControls && (
          <button
            type="button"
            className="grid size-10 shrink-0 place-items-center rounded-full border border-red-400 bg-red-950 text-2xl font-bold leading-none text-red-100 hover:bg-red-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-300 disabled:opacity-50"
            onClick={() => void finishDemo()}
            disabled={busy}
            aria-label="Close guided demo and remove its temporary data"
            title="Close demo"
          >
            ×
          </button>
        )}
      </div>

      {running && (
        <>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-gray-200 sm:text-base narrow:mt-1 narrow:text-[0.8125rem] narrow:leading-5">{view.caption}</p>
          <div
            className="mt-3 h-1.5 overflow-hidden rounded-full bg-gray-700 narrow:mt-2"
            role="progressbar"
            aria-label="Guided demo progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            aria-valuetext={`Step ${position.step + 1} of ${STEP_COUNT}`}
          >
            <div className="h-full rounded-full bg-green-400 transition-[width]" style={{ width: `${progress * 100}%` }} />
          </div>
          {mode === "record" && paused && (
            <p className="mt-2 text-sm text-gray-200 narrow:text-xs">
              Paused. Space starts or resumes, ← and → go back or forward, Esc ends the tour.
            </p>
          )}
        </>
      )}
      {phase === "complete" && (
        <p className="mt-2 max-w-2xl text-sm leading-6 text-gray-200 sm:text-base narrow:mt-1 narrow:text-[0.8125rem] narrow:leading-5">
          {mode === "record" ? "Press Esc" : "Close the tour"} to remove only its sample listing and claim and return to Home.
        </p>
      )}
      {phase === "error" && <p className="mt-2 text-sm text-red-200" role="alert">{error}</p>}

      {running && step.showsListing && listing && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-gray-700 pt-3 text-sm narrow:mt-2 narrow:pt-2 narrow:text-xs">
          <span className="font-semibold">{listing.quantityKg} kg · {listing.title}</span>
          <span className="rounded-full bg-green-900 px-2.5 py-1 text-xs font-bold text-green-100">{listingStatus.replace("_", " ")}</span>
        </div>
      )}
      {(running || phase === "complete") && showControls && (
        <div className="mt-3 flex flex-wrap gap-2 narrow:mt-2">
          <button
            type="button"
            className="rounded-lg border border-gray-500 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 disabled:opacity-50"
            onClick={goBack}
            disabled={busy || (running && previousGuidedDemoPosition(position) === null)}
          >
            Back
          </button>
          {running && (
            <button
              type="button"
              className="rounded-lg border border-green-300 bg-green-800 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
              onClick={goNext}
              disabled={busy}
            >
              {isLastView ? "Finish" : "Next"}
            </button>
          )}
        </div>
      )}
    </aside>
  );
}

export function GuidedDemoButton() {
  return (
    <button
      type="button"
      className="button-primary"
      onClick={() => window.dispatchEvent(new Event("secondserve:start-guided-demo"))}
    >
      Start guided demo
    </button>
  );
}
