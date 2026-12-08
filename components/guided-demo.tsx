"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  claimGuidedDemoAction,
  cleanUpGuidedDemoAction,
  pickUpGuidedDemoAction,
  startGuidedDemoAction,
  switchGuidedDemoToDonorAction,
  switchGuidedDemoToNgoAction
} from "../app/actions/guided-demo";
import { CLAIMED, OPEN, PICKED_UP } from "../lib/constants";

type DemoListing = Awaited<ReturnType<typeof startGuidedDemoAction>>;
type Phase = "idle" | "posting" | "listingDetails" | "claiming" | "claimRecord" | "pickup" | "impact" | "metricDefinitions" | "limits" | "complete" | "error";
type ListingStatus = typeof OPEN | typeof CLAIMED | typeof PICKED_UP;

const narration: Record<Exclude<Phase, "idle" | "complete" | "error">, { step: number; title: string; copy: string }> = {
  posting: {
    step: 1,
    title: "A donor shares surplus food",
    copy: "The sample donor posts 12.5 kg of cooked meals with a pickup location and a one-hour pickup window. This is a real temporary listing, so the listing card on this page is coming from the database."
  },
  listingDetails: {
    step: 2,
    title: "The listing gives the NGO useful details",
    copy: "Food type, quantity, donor, location and pickup deadline help an NGO decide whether it can collect the food. The likelihood bar is only an estimate from a model trained on synthetic data."
  },
  claiming: {
    step: 3,
    title: "An NGO accepts the listing",
    copy: "The tour switches to a sample NGO and claims this open listing. The server checks that the organization has the NGO role and that the listing is still open and within its pickup window."
  },
  claimRecord: {
    step: 4,
    title: "The claim is recorded",
    copy: "My activity now shows the NGO’s claim and the listing’s CLAIMED status. Each listing can have only one claim, which prevents two organizations from claiming the same food."
  },
  pickup: {
    step: 5,
    title: "The donor confirms pickup",
    copy: "The tour switches back to the donor that owns this listing. That donor confirms collection, and the database records both PICKED_UP and the pickup time."
  },
  impact: {
    step: 6,
    title: "Picked-up kilograms update",
    copy: "The dashboard’s kg picked up figure now includes this listing’s 12.5 kg. This is a demonstration of how the app calculates sample-data totals, not a report of real food rescued."
  },
  metricDefinitions: {
    step: 7,
    title: "The other figures have different meanings",
    copy: "Rescue rate compares picked-up kilograms with listings that reached a final outcome. Meals equivalent is a labelled estimate based on an assumption; it is not measured."
  },
  limits: {
    step: 8,
    title: "What this demo does and does not show",
    copy: "All organizations and records here are sample data. The predictor uses synthetic data and makes no real-world accuracy claim. The tour keeps its temporary listing only until you finish and remove it."
  }
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const SCENE_DURATION_MS = 16_000;
const SCENE_COUNT = 8;

export function GuidedDemo() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("idle");
  const [listing, setListing] = useState<DemoListing | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [listingStatus, setListingStatus] = useState<ListingStatus>(OPEN);
  const activeListing = useRef<DemoListing | null>(null);
  const activeRunToken = useRef<string | null>(null);

  async function runDemo() {
    if (busy) return;
    setBusy(true);
    setPhase("posting");
    setError("");
    setListing(null);
    activeListing.current = null;
    setListingStatus(OPEN);
    activeRunToken.current = null;

    try {
      const created = await startGuidedDemoAction();
      activeListing.current = created;
      activeRunToken.current = created.runToken;
      setListing(created);
      router.push("/listings");
      await wait(SCENE_DURATION_MS);

      setPhase("listingDetails");
      await wait(SCENE_DURATION_MS);

      setPhase("claiming");
      await switchGuidedDemoToNgoAction(created.runToken);
      await claimGuidedDemoAction(created.runToken);
      setListingStatus(CLAIMED);
      router.push("/my");
      await wait(SCENE_DURATION_MS);

      setPhase("claimRecord");
      await wait(SCENE_DURATION_MS);

      setPhase("pickup");
      await switchGuidedDemoToDonorAction(created.runToken);
      await pickUpGuidedDemoAction(created.runToken);
      setListingStatus(PICKED_UP);
      router.refresh();
      await wait(SCENE_DURATION_MS);

      setPhase("impact");
      router.push("/dashboard");
      await wait(SCENE_DURATION_MS);

      setPhase("metricDefinitions");
      await wait(SCENE_DURATION_MS);

      setPhase("limits");
      await wait(SCENE_DURATION_MS);
      setPhase("complete");
    } catch {
      setPhase("error");
      setError("The demo stopped before completing. It will try to remove its temporary listing.");
      if (activeListing.current) {
        try {
          if (activeRunToken.current) await cleanUpGuidedDemoAction(activeRunToken.current);
          activeListing.current = null;
          activeRunToken.current = null;
          router.push("/");
        } catch {
          setError("Automatic cleanup failed. The demo listing may still be present; Reset demo data also removes all user-added rows.");
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function finishDemo() {
    const current = activeListing.current;
    const runToken = activeRunToken.current;
    if (!current || !runToken || busy) return;
    setBusy(true);
    try {
      await cleanUpGuidedDemoAction(runToken);
      activeListing.current = null;
      activeRunToken.current = null;
      setPhase("idle");
      router.push("/");
    } catch {
      setError("Could not remove the tour listing. Reset demo data also removes all user-added rows.");
      setPhase("error");
    } finally {
      setBusy(false);
    }
  }

  const runDemoRef = useRef(runDemo);
  runDemoRef.current = runDemo;

  useEffect(() => {
    const start = () => void runDemoRef.current();
    window.addEventListener("secondserve:start-guided-demo", start);
    return () => window.removeEventListener("secondserve:start-guided-demo", start);
  }, []);

  if (phase === "idle") return null;
  const current = phase !== "complete" && phase !== "error" ? narration[phase] : null;
  const status = listing ? listingStatus : null;

  return (
    // At 400 px or less the stacked header pushes page content to the lower part of the
    // screen, so the compact panel sits at the top, where it covers only the header.
    <aside className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-3xl rounded-2xl border border-gray-700 bg-gray-950 p-4 text-white shadow-2xl sm:inset-x-6 sm:bottom-6 sm:p-5 narrow:inset-x-2 narrow:top-2 narrow:bottom-auto narrow:max-h-[30svh] narrow:overflow-y-auto narrow:p-3" aria-live="polite" aria-atomic="true">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-widest text-green-300">SecondServe · guided sample demo</p>
          <h2 className="mt-1 text-lg font-bold sm:text-xl narrow:text-base">
          {current ? `Step ${current.step} of ${SCENE_COUNT} · ${current.title}` : phase === "complete" ? "Walkthrough complete" : "Walkthrough stopped"}
          </h2>
        </div>
        {(phase === "complete" || phase === "error") && (
          <button
            type="button"
            className="grid size-10 shrink-0 place-items-center rounded-full border border-red-400 bg-red-950 text-2xl font-bold leading-none text-red-100 hover:bg-red-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-300 disabled:opacity-50"
            onClick={() => {
              if (activeListing.current) void finishDemo();
              else { setPhase("idle"); setError(""); }
            }}
            disabled={busy}
            aria-label="Close guided demo and remove its temporary data"
            title="Close demo"
          >
            ×
          </button>
        )}
      </div>

      {current && (
        <>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-gray-200 sm:text-base narrow:mt-1 narrow:text-[0.8125rem] narrow:leading-5">{current.copy}</p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-gray-700 narrow:mt-2" role="progressbar" aria-label="Guided demo progress" aria-valuemin={1} aria-valuemax={SCENE_COUNT} aria-valuenow={current.step}>
            <div className="h-full rounded-full bg-green-400 transition-[width]" style={{ width: `${(current.step / SCENE_COUNT) * 100}%` }} />
          </div>
        </>
      )}
      {phase === "complete" && listing && (
        <p className="mt-2 max-w-2xl text-sm leading-6 text-gray-200 sm:text-base narrow:mt-1 narrow:text-[0.8125rem] narrow:leading-5">
          {listing.quantityKg} kg is shown on the dashboard. Record this result, then finish to remove only this tour listing and its claim.
        </p>
      )}
      {phase === "error" && <p className="mt-2 text-sm text-red-200" role="alert">{error}</p>}

      {listing && status && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-gray-700 pt-3 text-sm narrow:mt-2 narrow:pt-2 narrow:text-xs">
          <span className="font-semibold">{listing.quantityKg} kg · {listing.title}</span>
          <span className="rounded-full bg-green-900 px-2.5 py-1 text-xs font-bold text-green-100">{status.replace("_", " ")}</span>
        </div>
      )}
      {phase === "complete" && (
        <a className="mt-2 inline-block text-sm font-semibold text-green-300 underline underline-offset-2" href="/dashboard">
          Dashboard is open behind this caption panel
        </a>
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
      Run 2-minute guided demo
    </button>
  );
}
