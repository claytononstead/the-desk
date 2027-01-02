import assert from "node:assert/strict";
import { test } from "node:test";
import { expectedNbaSeason, isNbaPlayerStatsSnapshotFresh } from "./player-stats.ts";

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2027, 0, 2, 12);

function snapshot(overrides: Record<string, unknown> = {}) {
  const players = Array.from({ length: 260 }, (_, index) => ({ id: String(index + 1) }));
  return {
    sport: "nba", source: "ESPN", season: "2026-27",
    refreshedAt: new Date(NOW - HOUR).toISOString(),
    totalPlayers: players.length, players, ...overrides,
  };
}

test("NBA player snapshot season follows the current NBA season", () => {
  assert.equal(expectedNbaSeason(NOW), "2026-27");
  assert.equal(expectedNbaSeason(Date.UTC(2026, 6, 1)), "2026-27");
  assert.equal(expectedNbaSeason(Date.UTC(2026, 5, 30)), "2025-26");
});

test("NBA player snapshot accepts current-season data up to 12 hours old", () => {
  assert.equal(isNbaPlayerStatsSnapshotFresh(snapshot(), NOW), true);
  assert.equal(isNbaPlayerStatsSnapshotFresh(snapshot({
    refreshedAt: new Date(NOW - 12 * HOUR).toISOString(),
  }), NOW), true);
});

test("NBA player snapshot rejects stale, future, malformed, and wrong-season data", () => {
  assert.equal(isNbaPlayerStatsSnapshotFresh(snapshot({
    refreshedAt: new Date(NOW - 12 * HOUR - 1).toISOString(),
  }), NOW), false);
  assert.equal(isNbaPlayerStatsSnapshotFresh(snapshot({
    refreshedAt: new Date(NOW + 1).toISOString(),
  }), NOW), false);
  assert.equal(isNbaPlayerStatsSnapshotFresh(snapshot({ refreshedAt: "not-a-date" }), NOW), false);
  assert.equal(isNbaPlayerStatsSnapshotFresh(snapshot({ season: "2025-26" }), NOW), false);
  assert.equal(isNbaPlayerStatsSnapshotFresh(snapshot({ totalPlayers: 200 }), NOW), false);
  assert.equal(isNbaPlayerStatsSnapshotFresh(null, NOW), false);
});
