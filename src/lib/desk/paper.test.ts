import assert from "node:assert/strict";
import { test } from "node:test";
import { PAPER_COMBINED_MAX_OPEN, paperStake } from "./paper.ts";
import { NBA_RATINGS_AS_OF, nbaRatingsFresh } from "../sim/data.ts";

test("paper stake respects the shared portfolio exposure cap", () => {
  assert.equal(PAPER_COMBINED_MAX_OPEN, 100);
  assert.equal(paperStake(1000, 0, 0.65, 100, 95), 5);
  assert.equal(paperStake(1000, 0, 0.65, 100, 100), 0);
});

test("paper stake still respects each strategy's individual cap", () => {
  assert.equal(paperStake(1000, 99, 0.65, 100, 0), 1);
  assert.equal(paperStake(1000, 100, 0.65, 100, 0), 0);
});

test("NBA rating freshness has a seven-day maximum age", () => {
  const asOf = Date.parse(`${NBA_RATINGS_AS_OF}T00:00:00Z`);
  assert.equal(nbaRatingsFresh(asOf + 6 * 86_400_000), true);
  assert.equal(nbaRatingsFresh(asOf + 8 * 86_400_000), false);
});
