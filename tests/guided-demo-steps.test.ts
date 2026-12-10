import assert from "node:assert/strict";
import { test } from "node:test";
import model from "../lib/model.json";
import {
  GUIDED_DEMO_FIRST_POSITION,
  GUIDED_DEMO_STEPS,
  GUIDED_DEMO_TOTAL_MS,
  effectiveGuidedDemoDurationMs,
  guidedDemoAudioKeyEffect,
  guidedDemoElapsedBeforeMs,
  guidedDemoKeyCommand,
  guidedDemoViewDurationMs,
  isGuidedDemoRecordSearch,
  nextGuidedDemoPosition,
  previousGuidedDemoPosition,
  type GuidedDemoKeyInput,
  type GuidedDemoPosition
} from "../lib/guided-demo-steps";

function forwardPositions() {
  const positions: GuidedDemoPosition[] = [];
  for (let position: GuidedDemoPosition | null = GUIDED_DEMO_FIRST_POSITION; position; position = nextGuidedDemoPosition(position)) {
    positions.push(position);
  }
  return positions;
}

function sentenceCount(text: string) {
  return (text.match(/[.!?](?=\s|$)/g) ?? []).length;
}

const percent = (value: number) => `${(value * 100).toFixed(2)}%`;

test("the guided demo shows its 7 steps in order on the right pages with captions of 1 or 2 sentences", () => {
  assert.deepEqual(GUIDED_DEMO_STEPS.map((step) => step.id), ["problem", "post", "claim", "pickup", "dashboard", "predictor", "built"]);
  const positions = forwardPositions();
  assert.deepEqual(
    positions.map(({ step, view }) => GUIDED_DEMO_STEPS[step].views[view].path),
    ["/", "/donate", "/my", "/my", "/listings", "/dashboard", "/model", "/about"]
  );
  // Post, claim and pickup happen in that order, each as the identity allowed to do it.
  assert.deepEqual(GUIDED_DEMO_STEPS.map((step) => step.action), [null, "post", "claim", "pickUp", null, null, null]);
  assert.deepEqual(GUIDED_DEMO_STEPS.map((step) => step.identity), [null, "donor", "ngo", "donor", null, null, null]);
  for (const step of GUIDED_DEMO_STEPS) {
    const sentences = sentenceCount(step.views.map((view) => view.caption).join(" "));
    assert.ok(sentences >= 1 && sentences <= 2, `${step.id} caption has ${sentences} sentences`);
  }

  const dashboard = GUIDED_DEMO_STEPS[4].views[0].caption;
  assert.match(dashboard, /“kg picked up” is the food actually rescued/);
  assert.match(dashboard, /“kg claimed, awaiting pickup” .* not counted yet/);
  // The predictor's figures come from lib/model.json, formatted like the documentation.
  const predictor = GUIDED_DEMO_STEPS[5].views[0].caption;
  assert.ok(predictor.includes(percent(model.metadata.heldOutAccuracy)), predictor);
  assert.ok(predictor.includes(percent(model.metadata.majorityClassBaselineAccuracy)), predictor);
  assert.match(predictor, /synthetic data/);
  const built = GUIDED_DEMO_STEPS[6].views[0].caption;
  for (const name of ["Next.js", "Prisma", "TESTING.md", "Codex", "Kiro", "Claude"]) {
    assert.ok(built.includes(name), `the last caption does not mention ${name}`);
  }

  // Back retraces exactly the same views.
  const backwards: GuidedDemoPosition[] = [];
  for (let position: GuidedDemoPosition | null = positions[positions.length - 1]; position; position = previousGuidedDemoPosition(position)) {
    backwards.push(position);
  }
  assert.deepEqual(backwards, [...positions].reverse());
});

test("guided demo durations match each step's target and total between 140 and 170 seconds", () => {
  assert.deepEqual(GUIDED_DEMO_STEPS.map((step) => step.durationMs / 1000), [15, 25, 25, 20, 25, 20, 20]);
  // Step 4 shares its 20 seconds between My activity and Listings.
  const pickup = GUIDED_DEMO_STEPS.findIndex((step) => step.id === "pickup");
  assert.deepEqual([0, 1].map((view) => guidedDemoViewDurationMs({ step: pickup, view })), [10_000, 10_000]);

  assert.ok(GUIDED_DEMO_TOTAL_MS >= 140_000 && GUIDED_DEMO_TOTAL_MS <= 170_000, `total is ${GUIDED_DEMO_TOTAL_MS / 1000} s`);
  let elapsed = 0;
  for (const position of forwardPositions()) {
    // The record-mode progress bar starts each view at the time of the views before it.
    assert.equal(guidedDemoElapsedBeforeMs(position), elapsed);
    elapsed += guidedDemoViewDurationMs(position);
  }
  assert.equal(elapsed, GUIDED_DEMO_TOTAL_MS);
});

test("effective audio duration extends long clips and keeps shorter, muted, or missing clips on target", () => {
  assert.equal(effectiveGuidedDemoDurationMs(10_000, 12_000, true), 13_000);
  assert.equal(effectiveGuidedDemoDurationMs(10_000, 6_000, true), 10_000);
  assert.equal(effectiveGuidedDemoDurationMs(10_000, 12_000, false), 10_000);
  assert.equal(effectiveGuidedDemoDurationMs(10_000, null, true), 10_000);
});

test("record-mode keys pause audio with Space and stop the previous clip on navigation or exit", () => {
  const key = (name: string): GuidedDemoKeyInput => ({
    key: name,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    repeat: false,
    target: "other"
  });
  const space = guidedDemoKeyCommand("record", key(" "));
  assert.equal(space, "togglePause");
  if (space) assert.equal(guidedDemoAudioKeyEffect(space), "toggle-pause");
  for (const [name, expected] of [["ArrowRight", "next"], ["ArrowLeft", "previous"], ["Escape", "exit"]] as const) {
    const command = guidedDemoKeyCommand("record", key(name));
    assert.equal(command, expected);
    if (command) assert.equal(guidedDemoAudioKeyEffect(command), "stop");
  }
});

test("record mode maps Space, the arrows and Esc, and ignores keys in manual mode or form fields", () => {
  const key = (name: string, overrides: Partial<GuidedDemoKeyInput> = {}): GuidedDemoKeyInput => ({
    key: name,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    repeat: false,
    target: "other",
    ...overrides
  });
  assert.equal(guidedDemoKeyCommand("record", key(" ")), "togglePause");
  assert.equal(guidedDemoKeyCommand("record", key("ArrowRight")), "next");
  assert.equal(guidedDemoKeyCommand("record", key("ArrowLeft")), "previous");
  assert.equal(guidedDemoKeyCommand("record", key("Escape")), "exit");
  for (const name of [" ", "ArrowRight", "ArrowLeft", "Escape"]) {
    assert.equal(guidedDemoKeyCommand("manual", key(name)), null, `manual mode, ${JSON.stringify(name)}`);
    assert.equal(guidedDemoKeyCommand("record", key(name, { target: "field" })), null, `form field, ${JSON.stringify(name)}`);
    assert.equal(guidedDemoKeyCommand("record", key(name, { repeat: true })), null, `held down, ${JSON.stringify(name)}`);
    for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"] as const) {
      assert.equal(guidedDemoKeyCommand("record", key(name, { [modifier]: true })), null, `${modifier}, ${JSON.stringify(name)}`);
    }
  }
  // Space on a focused button presses that button; the arrows and Esc still work there.
  assert.equal(guidedDemoKeyCommand("record", key(" ", { target: "button" })), null);
  assert.equal(guidedDemoKeyCommand("record", key("ArrowRight", { target: "button" })), "next");
  assert.equal(guidedDemoKeyCommand("record", key("Escape", { target: "button" })), "exit");
  for (const name of ["Enter", "Tab", "ArrowUp", "k"]) {
    assert.equal(guidedDemoKeyCommand("record", key(name)), null, name);
  }

  // Record mode opens only from ?record=1.
  assert.equal(isGuidedDemoRecordSearch("?record=1"), true);
  assert.equal(isGuidedDemoRecordSearch("?utm=x&record=1"), true);
  for (const search of ["", "?record=0", "?record=true", "?recording=1"]) {
    assert.equal(isGuidedDemoRecordSearch(search), false, search);
  }
});
