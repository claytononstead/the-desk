import assert from "node:assert/strict";
import { test } from "node:test";
import { scoreShift, tipDay } from "./model-adjustments.ts";

const recent = (score: string) => Array.from({ length: 5 }, () => ({
  result: "",
  opponent: "",
  place: "",
  score,
}));

test("recent-score adjustments use a scoring baseline for each sport", () => {
  assert.deepEqual(scoreShift("nba", recent("114-114")), { off: 0, def: 0 });
  assert.deepEqual(scoreShift("nfl", recent("22-22")), { off: 0, def: 0 });
  assert.deepEqual(scoreShift("nhl", recent("3-3")), { off: 0, def: 0 });
  assert.deepEqual(scoreShift("nfl", recent("25-17")), { off: 0.75, def: -1.25 });
  assert.deepEqual(scoreShift("nhl", recent("4-2")), { off: 0.25, def: -0.25 });
});

test("slate dates use the current and next calendar year without hard-coded years", () => {
  assert.equal(tipDay("1/2, 7:00 PM", new Date("2027-01-02T17:00:00Z")), "2027-01-02");
  assert.equal(tipDay("1/1, 7:00 PM", new Date("2026-12-31T17:00:00Z")), "2027-01-01");
  assert.equal(tipDay("1/2/2028, 7:00 PM", new Date("2027-01-02T17:00:00Z")), "2028-01-02");
  assert.equal(tipDay("2/30, 7:00 PM", new Date("2027-01-02T17:00:00Z")), null);
  assert.equal(tipDay("Scheduled", new Date("2027-01-02T17:00:00Z")), null);
});
