import test from "node:test";
import assert from "node:assert/strict";
import {
  discoveryCounts,
  discoveryCategory,
  filterSportDiscovery,
  groupSportDiscovery,
  parseSportsDiscovery,
  type DiscoveredSport,
} from "./sports";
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

test("discovery catalog counts keep every readiness state distinct", () => {
  const rows = parseSportsDiscovery([
    { sport: "Basketball", slug: "nba", tags: [{ label: "NBA" }] },
    { sport: "Football", slug: "nfl" },
    { sport: "Hockey", slug: "nhl" },
    { sport: "College basketball", slug: "cbb" },
    { sport: "Baseball", slug: "mlb" },
    { sport: "Unknown league", slug: "unknown-1" },
  ]);
  assert.deepEqual(discoveryCounts(rows), {
    active: 2,
    limited: 1,
    research: 1,
    "not-modeled": 1,
    unmapped: 1,
  });
});

test("catalog groups preserve model eligibility and search nested league metadata", () => {
  const rows = parseSportsDiscovery([
    { sport: "Basketball", slug: "nba", tags: [{ label: "NBA" }] },
    { sport: "Tennis", slug: "atp", tags: [{ label: "ATP Singles", slug: "atp-singles" }] },
    { sport: "Soccer", slug: "soccer", tags: [{ label: "Premier League", slug: "epl" }] },
    { sport: "Unknown league", slug: "unknown-1" },
  ]);
  const groups = groupSportDiscovery(rows);
  assert.deepEqual(groups.map((group) => [group.category, group.modelSport]), [
    ["active", "nba"],
    ["limited", "tennis"],
    ["not-modeled", "soccer"],
    ["unmapped", null],
  ]);
  assert.equal(groups[0]?.entries[0]?.recommendationEnabled, true);
  assert.equal(groups[1]?.entries[0]?.recommendationEnabled, false);
  assert.equal(filterSportDiscovery(rows, "epl")[0]?.slug, "soccer");
  assert.equal(filterSportDiscovery(rows, "ATP SINGLES")[0]?.slug, "atp");
  assert.deepEqual(filterSportDiscovery(rows, "unknown", "unmapped").map((row) => row.slug), ["unknown-1"]);
});

test("recommendation readiness is not active when recommendation eligibility is disabled", () => {
  const nba = parseSportsDiscovery([{ sport: "Basketball", slug: "nba" }])[0];
  assert.ok(nba);
  const eligibleButUnmapped: DiscoveredSport = { ...nba, readiness: "unmapped" };
  assert.equal(discoveryCategory(eligibleButUnmapped), "active");

  const readinessStates: DiscoveredSport["readiness"][] = ["recommendations", "limited", "research", "disabled", "unmapped"];
  const ineligibleCategories = readinessStates.map((readiness) =>
    discoveryCategory({ ...nba, readiness, recommendationEnabled: false }),
  );
  assert.deepEqual(ineligibleCategories, ["not-modeled", "limited", "research", "not-modeled", "unmapped"]);
  assert.ok(ineligibleCategories.every((category) => category !== "active"));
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
