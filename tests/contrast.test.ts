import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

type ColorPair = { name: string; foreground: string; background: string };

function parseTokens(source: string) {
  return Object.fromEntries(
    [...source.matchAll(/--color-([\w-]+):\s*(#[\da-fA-F]{6})\s*;/g)]
      .map(([, name, value]) => [name, value.toLowerCase()])
  );
}

function channel(hex: string, index: number) {
  const value = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(color: string) {
  const hex = color.replace(/^#/, "");
  assert.match(hex, /^[\da-fA-F]{6}$/, `Expected a six-digit hex color, got ${color}`);
  return 0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 2) + 0.0722 * channel(hex, 4);
}

function contrastRatio(foreground: string, background: string) {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test("all documented UI text and status color pairings meet WCAG AA normal-text contrast", () => {
  const css = readFileSync("app/globals.css", "utf8");
  const tokens = parseTokens(css);
  const pairs: ColorPair[] = [
    { name: "body text on canvas", foreground: tokens.ink, background: tokens.background },
    { name: "muted text on surface", foreground: tokens.muted, background: tokens.surface },
    { name: "accent on surface", foreground: tokens.accent, background: tokens.surface },
    { name: "info on surface", foreground: tokens.info, background: tokens.surface },
    { name: "warning on surface", foreground: tokens.warn, background: tokens.surface },
    { name: "danger on surface", foreground: tokens.danger, background: tokens.surface },
    { name: "primary button", foreground: "#ffffff", background: "#166534" },
    { name: "secondary button", foreground: tokens.ink, background: tokens.surface },
    { name: "open badge", foreground: "#14532d", background: tokens["accent-soft"] },
    { name: "claimed badge", foreground: "#1e3a8a", background: tokens["info-soft"] },
    { name: "picked-up badge", foreground: "#ffffff", background: "#14532d" },
    { name: "expired badge", foreground: "#374151", background: "#f3f4f6" },
    { name: "uncollected badge", foreground: "#78350f", background: tokens["warn-soft"] },
    { name: "success notice", foreground: "#14532d", background: tokens["accent-soft"] },
    { name: "error notice", foreground: "#7f1d1d", background: "#fef2f2" },
    { name: "warning notice", foreground: tokens.warn, background: tokens["warn-soft"] },
    { name: "active nav", foreground: "#030712", background: "#dcfce7" },
    { name: "model warning", foreground: "#78350f", background: "#fffbeb" },
    { name: "supporting text on green surface", foreground: "#475569", background: "#f0fdf4" },
    { name: "brand mark", foreground: "#ffffff", background: "#166534" },
    { name: "tour caption title on the caption panel", foreground: tokens["tour-title"], background: tokens["tour-surface"] },
    { name: "tour caption text on the caption panel", foreground: tokens["tour-text"], background: tokens["tour-surface"] },
    { name: "tour step counter on the caption panel", foreground: tokens["tour-accent"], background: tokens["tour-surface"] },
    { name: "tour error text on the caption panel", foreground: tokens["tour-error"], background: tokens["tour-surface"] },
    { name: "tour Next button", foreground: tokens["tour-title"], background: tokens["tour-action"] }
  ];

  const missingTokens = [
    "background", "surface", "ink", "muted", "accent", "info", "warn", "danger", "accent-soft", "info-soft", "warn-soft",
    "tour-surface", "tour-title", "tour-text", "tour-accent", "tour-error", "tour-action"
  ].filter((name) => !tokens[name]);
  assert.deepEqual(missingTokens, [], "the semantic color tokens must remain explicit hex values");

  const failures = pairs
    .map(({ name, foreground, background }) => ({
      name,
      foreground,
      background,
      ratio: contrastRatio(foreground, background)
    }))
    .filter(({ ratio }) => ratio < 4.5);
  assert.deepEqual(
    failures,
    [],
    failures.map(({ name, foreground, background, ratio }) =>
      `${name}: ${foreground} on ${background} = ${ratio.toFixed(2)}:1`
    ).join("\n")
  );
});
