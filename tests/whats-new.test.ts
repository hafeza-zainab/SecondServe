import assert from "node:assert/strict";
import { test } from "node:test";
import { WHATS_NEW_ENTRIES } from "../lib/whats-new";

test("what's new entries are sorted newest first", () => {
  const dates = WHATS_NEW_ENTRIES.map((entry) => entry.date);
  const sorted = [...dates].sort((a, b) => b.localeCompare(a));
  assert.deepEqual(dates, sorted);
});

test("every what's new entry has a date, a title and one sentence", () => {
  assert.ok(WHATS_NEW_ENTRIES.length >= 6 && WHATS_NEW_ENTRIES.length <= 8, "expected 6 to 8 entries");
  for (const entry of WHATS_NEW_ENTRIES) {
    assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/, `date is not ISO: ${entry.date}`);
    assert.ok(entry.title.trim().length > 0, `entry ${entry.date} has no title`);
    assert.ok(entry.sentence.trim().length > 0, `entry ${entry.date} has no sentence`);
  }
});
