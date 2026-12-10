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
import { resetDemoDataAction, type DemoResetState } from "../app/actions/demo";
import { CLAIMED, OPEN, PICKED_UP } from "../lib/constants";
import { RESET_DEMO_CONFIRM_MESSAGE } from "./reset-demo-button";
import {
  GUIDED_DEMO_FIRST_POSITION,
  GUIDED_DEMO_STEPS,
  GUIDED_DEMO_TOTAL_MS,
  effectiveGuidedDemoDurationMs,
  guidedDemoElapsedBeforeMs,
  guidedDemoAudioKeyEffect,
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

function audioPath(position: GuidedDemoPosition) {
  const step = GUIDED_DEMO_STEPS[position.step];
  if (step.id === "pickup") return position.view === 0 ? "step-4" : "step-4b";
  return `step-${position.step + 1}`;
}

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
  const [muted, setMuted] = useState(false);
  // Record mode: time spent on the current view so far.
  const [viewElapsedMs, setViewElapsedMs] = useState(0);
  const [resetState, setResetState] = useState<DemoResetState>({ kind: "idle", message: "" });
  const panelRef = useRef<HTMLElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);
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
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioActivatedRef = useRef(false);
  const audioFailedRef = useRef(false);
  const audioClipDurationMsRef = useRef<number | null>(null);
  const currentAudioClipRef = useRef<string | null>(null);
  const mutedRef = useRef(false);

  function getAudioElement() {
    if (!audioRef.current) {
      const audio = new Audio();
      audio.preload = "none";
      audio.onloadedmetadata = () => {
        if (Number.isFinite(audio.duration)) audioClipDurationMsRef.current = audio.duration * 1000;
      };
      audio.onerror = () => {
        audioFailedRef.current = true;
        audioClipDurationMsRef.current = null;
        currentAudioClipRef.current = null;
      };
      audioRef.current = audio;
    }
    return audioRef.current;
  }

  function activateAudio() {
    audioActivatedRef.current = true;
    if (!audioFailedRef.current) getAudioElement();
  }

  function stopAudio(reset = true) {
    const audio = audioRef.current;
    currentAudioClipRef.current = null;
    audioClipDurationMsRef.current = null;
    if (!audio) return;
    audio.pause();
    if (reset && Number.isFinite(audio.duration)) audio.currentTime = 0;
  }

  function startAudioClip(clip: string) {
    if (!audioActivatedRef.current || mutedRef.current || audioFailedRef.current) return;
    const audio = getAudioElement();
    if (currentAudioClipRef.current === clip && !audio.paused) return;
    stopAudio();
    currentAudioClipRef.current = clip;
    audio.src = `/audio/tour/${clip}.mp3`;
    audio.muted = false;
    audio.play().catch((error: unknown) => {
      if ((error as { name?: unknown } | null)?.name === "AbortError") return;
      if (audioRef.current !== audio || currentAudioClipRef.current !== clip) return;
      audioFailedRef.current = true;
      audioClipDurationMsRef.current = null;
      currentAudioClipRef.current = null;
      audio.pause();
    });
  }

  function pauseAudio() {
    audioRef.current?.pause();
  }

  function resumeAudio() {
    const audio = audioRef.current;
    const clip = currentAudioClipRef.current;
    if (!audio || !clip || mutedRef.current || audioFailedRef.current) return;
    audio.play().catch((error: unknown) => {
      if ((error as { name?: unknown } | null)?.name === "AbortError") return;
      if (audioRef.current !== audio || currentAudioClipRef.current !== clip) return;
      audioFailedRef.current = true;
      audioClipDurationMsRef.current = null;
      currentAudioClipRef.current = null;
      audio.pause();
    });
  }

  function startCurrentViewAudio() {
    if (!pausedRef.current) startAudioClip(audioPath(positionRef.current));
  }

  function toggleMute() {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    if (audioRef.current) audioRef.current.muted = next;
    if (!next) {
      if (!currentAudioClipRef.current && phaseRef.current === "running" && clockStartedAt.current !== null) {
        startCurrentViewAudio();
      } else resumeAudio();
    }
  }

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
    if (pausedRef.current) stopAudio();
    else startCurrentViewAudio();
  }

  function changePaused(next: boolean) {
    pausedRef.current = next;
    setPaused(next);
  }

  function togglePause() {
    if (phaseRef.current !== "running") return;
    if (pausedRef.current) {
      changePaused(false);
      setResetState({ kind: "idle", message: "" });
      // While the next page is still loading, the clock starts once it has been placed.
      if (!busyRef.current) clockStartedAt.current = performance.now();
      if (!busyRef.current) {
        activateAudio();
        if (currentAudioClipRef.current) resumeAudio();
        else startCurrentViewAudio();
      }
    } else {
      stopClock();
      changePaused(true);
      setViewElapsedMs(bankedMsRef.current);
      pauseAudio();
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
    stopAudio();
    busyRef.current = true;
    setBusy(true);
    clockStartedAt.current = null;
    setResetState({ kind: "idle", message: "" });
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
    if (nextMode === "manual") activateAudio();
    stopAudio();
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
      startAudioClip("closing");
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
    stopAudio();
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

  // Reset demo, for a clean retake: the existing reset action (with the footer button's
  // confirm and 30-second cooldown) restores the sample data, which also removes this
  // tour's rows. The existing cleanup then clears the tour cookies, and the tour starts
  // again at step 1 (paused in record mode).
  async function resetDemo() {
    if (busyRef.current || !window.confirm(RESET_DEMO_CONFIRM_MESSAGE)) return;
    stopAudio();
    busyRef.current = true;
    setBusy(true);
    let result: DemoResetState = { kind: "error", message: "Could not reset demo data. Please try again later." };
    try {
      result = await resetDemoDataAction({ kind: "idle", message: "" }, new FormData());
      if (result.kind === "success" && activeRunToken.current) {
        await cleanUpGuidedDemoAction(activeRunToken.current).catch(() => undefined);
      }
    } catch {
      // The request failed; result keeps the error message.
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
    if (result.kind !== "success") {
      setResetState(result);
      return;
    }
    forgetTour();
    setError("");
    changePaused(modeRef.current === "record");
    changePhase("running");
    await goTo(GUIDED_DEMO_FIRST_POSITION);
    setResetState(result);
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
    if (command === "togglePause") {
      if (guidedDemoAudioKeyEffect(command) === "toggle-pause" && pausedRef.current) activateAudio();
      togglePause();
    } else if (command === "next") {
      activateAudio();
      goNext();
    } else if (command === "previous") {
      activateAudio();
      goBack();
    } else {
      stopAudio();
      void finishDemo();
    }
  };
  const tickRef = useRef(() => {});
  tickRef.current = () => {
    if (clockStartedAt.current === null) return;
    const elapsed = elapsedOnView();
    setViewElapsedMs(elapsed);
    const target = guidedDemoViewDurationMs(positionRef.current);
    const duration = effectiveGuidedDemoDurationMs(
      target,
      audioClipDurationMsRef.current,
      audioActivatedRef.current && !mutedRef.current && !audioFailedRef.current
    );
    if (elapsed >= duration) goNext();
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

  // The spacer is as tall as the bottom panel plus its 24 px offset and 16 px of margin.
  function sizeSpacer() {
    if (panelRef.current && spacerRef.current) {
      spacerRef.current.style.height = `${panelRef.current.offsetHeight + 40}px`;
    }
  }

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (phase === "idle" || !panel) return;
    sizeSpacer();
    const observer = new ResizeObserver(sizeSpacer);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [phase]);

  // Runs after the new caption has rendered, so the panel's final size is known.
  useLayoutEffect(() => {
    if (placedView === 0 || phaseRef.current !== "running") return;
    sizeSpacer();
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

  // No transitions or animations anywhere in the panel, so a screen recording cannot flicker.
  const control = "inline-flex min-h-10 items-center justify-center rounded-lg border px-3 text-base font-semibold focus-visible:outline-caption-accent disabled:cursor-not-allowed disabled:opacity-50 narrow:text-sm";
  const secondaryControl = `${control} border-caption-border text-caption-title hover:bg-caption-track`;
  const primaryControl = `${control} border-caption-progress bg-caption-action text-caption-title`;

  return (
    <>
      {/* 640 px and up: a wide panel at the bottom of the screen. Below 640 px the stacked
          header pushes page content down, so the panel sits at the top, over the header.
          Each view then scrolls the page so its key content sits in the uncovered part. */}
      <aside
        ref={panelRef}
        aria-label="Guided demo"
        className="fixed inset-x-6 bottom-6 z-50 mx-auto max-w-5xl rounded-2xl border border-caption-border bg-caption-surface p-5 text-caption-title shadow-2xl narrow:inset-x-2 narrow:top-2 narrow:bottom-auto narrow:max-h-[calc(100svh-1rem)] narrow:overflow-y-auto narrow:p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <p className="text-base font-bold uppercase tracking-wider text-caption-accent narrow:text-sm">
            {running ? `Step ${position.step + 1} of ${STEP_COUNT}` : "SecondServe"}
            <span className="narrow:hidden"> · guided sample demo</span>
            {mode === "record" && paused && running && " · Paused"}
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" className={secondaryControl} onClick={toggleMute} aria-label={`${muted ? "Unmute" : "Mute"} guided demo audio`}>
              {muted ? "Unmute" : "Mute"}
            </button>
            {showControls && (
              <>
              {mode === "manual" && (running || phase === "complete") && (
                <button
                  type="button"
                  className={secondaryControl}
                  onClick={goBack}
                  disabled={busy || (running && previousGuidedDemoPosition(position) === null)}
                >
                  Back
                </button>
              )}
              {mode === "manual" && running && (
                <button type="button" className={primaryControl} onClick={goNext} disabled={busy}>
                  {isLastView ? "Finish" : "Next"}
                </button>
              )}
              <button type="button" className={secondaryControl} onClick={() => void resetDemo()} disabled={busy}>
                Reset demo
              </button>
              <button
                type="button"
                className={`${secondaryControl} min-w-10 text-2xl leading-none narrow:text-2xl`}
                onClick={() => void finishDemo()}
                disabled={busy}
                aria-label="Close guided demo and remove its temporary data"
                title="Close demo"
              >
                ×
              </button>
              </>
            )}
          </div>
        </div>

        <div aria-live="polite" aria-atomic="true">
          <h2 className="mt-1 text-3xl font-bold leading-tight narrow:text-xl">
            {running ? step.title : phase === "complete" ? "Walkthrough complete" : "Walkthrough stopped"}
          </h2>
          {running && <p className="mt-2 text-2xl leading-snug text-caption-text narrow:text-lg">{view.caption}</p>}
          {phase === "complete" && (
            <p className="mt-2 text-xl leading-snug text-caption-text narrow:text-base">
              {mode === "record" ? "Press Esc" : "Close the tour"} to remove only its sample listing and claim and return to Home.
            </p>
          )}
        </div>
        {phase === "error" && <p className="mt-2 text-lg text-caption-error narrow:text-base" role="alert">{error}</p>}
        {resetState.message && (
          <p className={`mt-2 text-base narrow:text-sm ${resetState.kind === "success" ? "text-caption-accent" : "text-caption-error"}`} role="status">
            {resetState.message}
          </p>
        )}

        {running && (
          <div
            className="mt-3 h-2 overflow-hidden rounded-full bg-caption-track"
            role="progressbar"
            aria-label="Guided demo progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            aria-valuetext={`Step ${position.step + 1} of ${STEP_COUNT}`}
          >
            <div className="h-full rounded-full bg-caption-progress" style={{ width: `${progress * 100}%` }} />
          </div>
        )}
        {running && step.showsListing && listing && (
          <p className="mt-3 border-t border-caption-track pt-3 text-lg text-caption-text narrow:text-sm">
            <span className="font-semibold text-caption-title">{listing.quantityKg} kg · {listing.title}</span>
            {" · "}
            <span className="font-bold text-caption-accent">{listingStatus}</span>
          </p>
        )}
        {running && mode === "record" && paused && (
          <p className="mt-3 text-base text-caption-text narrow:text-sm">
            Space starts or resumes, ← and → go back or forward, Esc ends the tour.
          </p>
        )}
      </aside>
      {/* Room below the page so its last content can scroll clear of the bottom panel. */}
      <div ref={spacerRef} aria-hidden="true" className="narrow:hidden" />
    </>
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
