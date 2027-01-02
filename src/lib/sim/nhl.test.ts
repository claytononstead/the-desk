import assert from "node:assert/strict";
import { test } from "node:test";
import { simulateNhl } from "./nhl.ts";
import type { SideInput } from "./types.ts";

const side = (label: string): SideInput => ({
  id: label,
  label,
  ortg: 3,
  drtg: 3,
  pace: 1,
  offEpa: 0,
  defEpa: 0,
  players: [],
});

test("NHL overtime scores agree with simulated moneyline winners", () => {
  const result = simulateNhl({
    home: side("Home"),
    away: side("Away"),
    n: 2_000,
    seed: 1234,
    homeField: false,
    spread: null,
    totalLine: null,
  });
  const homeWinsFromScores = result.marginHist
    .filter((bin) => Number(bin.bucket) > 0)
    .reduce((sum, bin) => sum + bin.games, 0);
  const awayWinsFromScores = result.marginHist
    .filter((bin) => Number(bin.bucket) < 0)
    .reduce((sum, bin) => sum + bin.games, 0);
  const tiesFromScores = result.marginHist.find((bin) => Number(bin.bucket) === 0)?.games ?? 0;

  assert.equal(result.homeWins, homeWinsFromScores);
  assert.equal(result.awayWins, awayWinsFromScores);
  assert.equal(tiesFromScores, 0);
  assert.equal(result.homeWins + result.awayWins, result.n);
});
