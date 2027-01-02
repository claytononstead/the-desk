import test from "node:test";
import assert from "node:assert/strict";
import { parseSportsDiscovery } from "./sports";
import { evaluateLiveGate } from "./live";

test("sports discovery maps known sports and keeps unsupported leagues research-only", () => {
  const rows = parseSportsDiscovery([
    { sport: "Basketball", slug: "nba", tags: [{ label: "NBA" }] },
    { sport: "Soccer", slug: "soccer", tags: [{ label: "Premier League", slug: "epl" }] },
    { sport: "Baseball", slug: "mlb" },
    { sport: "Esports", slug: "esports" },
  ]);
  assert.equal(rows.find((row) => row.slug === "nba")?.recommendationEnabled, true);
  assert.equal(rows.find((row) => row.slug === "soccer")?.readiness, "disabled");
  assert.equal(rows.find((row) => row.slug === "mlb")?.recommendationEnabled, false);
  assert.equal(rows.find((row) => row.slug === "esports")?.modelSport, "esports");
});

test("live gate rejects stale score and stale order book", () => {
  const now = Date.parse("2027-01-02T12:00:00Z");
  const stale = evaluateLiveGate({
    eventStatus: "in progress",
    scoreUpdatedAt: "2027-01-02T11:59:00Z",
    quoteUpdatedAt: "2027-01-02T12:00:00Z",
    receivedAt: "2027-01-02T12:00:00Z",
    bid: 0.45, ask: 0.48,
  }, now);
  assert.equal(stale.eligible, false);
  assert.ok(stale.reasons.some((reason) => reason.includes("score/state")));
});

test("live gate accepts only fresh, narrow, two-sided quotes", () => {
  const now = Date.parse("2027-01-02T12:00:00Z");
  const good = evaluateLiveGate({
    eventStatus: "in progress",
    scoreUpdatedAt: "2027-01-02T11:59:59Z",
    quoteUpdatedAt: "2027-01-02T11:59:59Z",
    receivedAt: "2027-01-02T11:59:59Z",
    bid: 0.45, ask: 0.48,
  }, now);
  assert.equal(good.eligible, true);
  assert.ok(good.quoteMid != null && Math.abs(good.quoteMid - 0.465) < 1e-12);
  const wide = evaluateLiveGate({
    eventStatus: "live",
    scoreUpdatedAt: "2027-01-02T11:59:59Z",
    quoteUpdatedAt: "2027-01-02T11:59:59Z",
    receivedAt: "2027-01-02T11:59:59Z",
    bid: 0.4, ask: 0.5,
  }, now);
  assert.equal(wide.eligible, false);
});
