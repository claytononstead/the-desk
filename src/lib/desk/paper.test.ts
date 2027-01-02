import assert from "node:assert/strict";
import { test } from "node:test";
import { PAPER_COMBINED_MAX_OPEN, paperStake } from "./paper.ts";
import {
  NBA_RATINGS_AS_OF, NFL_RATINGS_AS_OF, nbaRatingsFresh, nflRatingsFresh,
  ratingsFresh, RATINGS_MAX_AGE_MS,
} from "../sim/data.ts";

test("paper stake respects the shared portfolio exposure cap", () => {
  assert.equal(PAPER_COMBINED_MAX_OPEN, 100);
  assert.equal(paperStake(1000, 0, 0.65, 100, 95), 5);
  assert.equal(paperStake(1000, 0, 0.65, 100, 100), 0);
});

test("paper stake still respects each strategy's individual cap", () => {
  assert.equal(paperStake(1000, 99, 0.65, 100, 0), 1);
  assert.equal(paperStake(1000, 100, 0.65, 100, 0), 0);
});

test("NBA and NFL ratings enforce a strict 24-hour maximum age", () => {
  assert.equal(RATINGS_MAX_AGE_MS, 24 * 60 * 60 * 1000);
  for (const asOfDate of [NBA_RATINGS_AS_OF, NFL_RATINGS_AS_OF]) {
    const asOf = Date.parse(`${asOfDate}T00:00:00Z`);
    assert.equal(ratingsFresh(asOfDate, asOf), true);
    assert.equal(ratingsFresh(asOfDate, asOf + 24 * 60 * 60 * 1000), true);
    assert.equal(ratingsFresh(asOfDate, asOf + 24 * 60 * 60 * 1000 + 1), false);
    assert.equal(ratingsFresh(asOfDate, asOf - 1), false);
  }
  assert.equal(nbaRatingsFresh(Date.parse(`${NBA_RATINGS_AS_OF}T00:00:00Z`)), true);
  assert.equal(nflRatingsFresh(Date.parse(`${NFL_RATINGS_AS_OF}T00:00:00Z`)), true);
});

test("rating freshness rejects invalid and impossible calendar dates", () => {
  const now = Date.UTC(2027, 0, 2);
  assert.equal(ratingsFresh("not-a-date", now), false);
  assert.equal(ratingsFresh("2027-02-30", now), false);
  assert.equal(ratingsFresh("2027-13-01", now), false);
  assert.equal(ratingsFresh("2027-01-03", now), false);
  assert.equal(ratingsFresh("2027-01-02T00:00:00Z", now), false);
});
