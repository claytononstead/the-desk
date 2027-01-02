import assert from "node:assert/strict";
import { test } from "node:test";
import { bestBySport, topOverall, type RankInput } from "./best.ts";
import { calibrate } from "./calibrate.ts";
import { walkForwardBacktest, type BacktestCall } from "./backtest.ts";
import { devigPair, impliedAmerican, toDecimal } from "./price.ts";
import { stableHash } from "../sim/rng.ts";
import { confidentPlay, recommendationBlockReason, type Candidate } from "../poly/filter.ts";
import { blendPerMinuteRate, pairTwoSidedLine } from "./prop-rank.ts";

function rankInput(overrides: Partial<RankInput> = {}): RankInput {
  return {
    id: "nba-test",
    sport: "nba",
    title: "Home moneyline · AWY @ HOM",
    ev: 0.1,
    confidence: 0.65,
    quality: 0.9,
    reliability: 0.8,
    note: "test",
    price: "-110",
    profitPer100: 20,
    support: "test",
    risk: "test",
    win: 0.65,
    cover: null,
    raw: 0.65,
    sims: 10_000,
    method: "simulation",
    ...overrides,
  };
}

test("American odds convert to consistent implied and decimal prices", () => {
  assert.ok(Math.abs(impliedAmerican(-110) - 0.5238095238) < 1e-9);
  assert.ok(Math.abs(toDecimal(-110) - 1.9090909091) < 1e-9);
  assert.ok(Math.abs(toDecimal(150) - 2.5) < 1e-9);
});

test("two-sided -110 prices remove vig to a 50% fair probability", () => {
  const pair = devigPair(-110, -110);
  assert.ok(Math.abs(pair.fairA - 0.5) < 1e-12);
  assert.ok(Math.abs(pair.vig - 0.0476190476) < 1e-9);
});

test("calibration leaves a probability unchanged with fewer than 40 comparable results", () => {
  const rows = Array.from({ length: 39 }, () => ({
    sport: "nba",
    market: "moneyline",
    model: 0.65,
    hit: true,
  }));
  const result = calibrate(0.65, "nba", "moneyline", rows);
  assert.equal(result.probability, 0.65);
  assert.match(result.note, /Not enough to adjust/);
});

test("calibration adjusts only from the observed gap in a matching bucket", () => {
  const rows = Array.from({ length: 40 }, (_, index) => ({
    sport: "nba",
    market: "moneyline",
    model: 0.65,
    hit: index < 20,
  }));
  const result = calibrate(0.65, "nba", "moneyline", rows);
  assert.ok(Math.abs(result.probability - 0.5) < 1e-12);
  assert.match(result.note, /on 40/);
});

test("best-bet ranking excludes passes and ranks eligible value by EV times reliability", () => {
  const rows = [
    rankInput({ id: "pass", title: "Pass · A @ B", take: false, ev: 0.15, reliability: 1 }),
    rankInput({ id: "weak", title: "Weak · C @ D", ev: 0.08, reliability: 0.5, profitPer100: 10 }),
    rankInput({ id: "strong", title: "Strong · E @ F", ev: 0.1, reliability: 0.9, profitPer100: 25 }),
  ];
  const ranked = topOverall(rows, 3);
  assert.deepEqual(ranked.map((row) => row.id), ["strong", "weak"]);
  assert.equal(bestBySport(rows).find((row) => row.sport === "nba")?.bet?.id, "strong");
});


test("global best-of-day never fills empty slots with passes or below-floor candidates", () => {
  const qualified = rankInput({ id: "qualified", sport: "nba", title: "Qualified · A @ B" });
  const pass = rankInput({ id: "pass-only", title: "Pass · C @ D", take: false, ev: 0.17 });
  const belowFloor = rankInput({ id: "below-floor", title: "Thin · E @ F", ev: 0.049 });
  assert.deepEqual(topOverall([qualified, pass, belowFloor], 3).map((row) => row.id), ["qualified"]);
});
test("global best-of-day includes valid four-cent tennis edges without lowering other sports' floor", () => {
  const tennis = rankInput({ id: "tennis-four-cent", sport: "tennis", title: "Player A to win · ATP Player A vs Player B", ev: 0.04, confidence: 0.62, take: true });
  const nfl = rankInput({ id: "nfl-four-cent", sport: "nfl", title: "NFL moneyline · Away @ Home", ev: 0.04, confidence: 0.62, take: true });
  assert.equal(topOverall([tennis, nfl], 3).some((row) => row.id === tennis.id), true);
  assert.equal(topOverall([tennis, nfl], 3).some((row) => row.id === nfl.id), false);
});

test("simulation seeds are stable and distinguish different player/stat identifiers", () => {
  assert.equal(stableHash("game:Player A:PTS"), stableHash("game:Player A:PTS"));
  assert.notEqual(stableHash("game:Player A:PTS"), stableHash("game:PTS:Player A"));
  assert.notEqual(stableHash("game:Player A:PTS"), stableHash("game:Player B:PTS"));
  assert.ok(stableHash("game:Player A:PTS") >= 0);
});


test("recent prop rates are shrunk more with small samples", () => {
  const fiveGame = blendPerMinuteRate(0.5, 1, 5);
  const fifteenGame = blendPerMinuteRate(0.5, 1, 15);
  assert.ok(fiveGame > 0.5 && fiveGame < fifteenGame);
  assert.ok(fifteenGame < 1);
});

test("season baseline is retained when recent data is missing or invalid", () => {
  assert.equal(blendPerMinuteRate(0.5, 1, 0), 0.5);
  assert.equal(blendPerMinuteRate(0.5, Number.NaN, 10), 0.5);
  assert.equal(blendPerMinuteRate(0.5, 1, -2), 0.5);
});

test("rate blending handles invalid season baselines safely", () => {
  assert.equal(blendPerMinuteRate(Number.NaN, 1, 10), 0);
  assert.equal(blendPerMinuteRate(-1, 1, 10), 0);
});


test("prop prices are paired only when the same line has explicit opposite sides", () => {
  assert.equal(pairTwoSidedLine([
    { line: "24.5", price: "-110", side: null },
    { line: "24.5", price: "-110", side: null },
  ]), null);
  assert.equal(pairTwoSidedLine([
    { line: "24.5", price: "-110", side: "over" },
    { line: "25.5", price: "-110", side: "under" },
  ]), null);
  assert.deepEqual(pairTwoSidedLine([
    { line: "24.5", price: "-115", side: "over" },
    { line: "24.5", price: "-105", side: "under" },
  ]), { line: 24.5, overPrice: "-115", underPrice: "-105" });
});

test("ambiguous duplicate quotes on one prop side are rejected", () => {
  assert.equal(pairTwoSidedLine([
    { line: "24.5", price: "-110", side: "over" },
    { line: "24.5", price: "-105", side: "over" },
    { line: "24.5", price: "-110", side: "under" },
  ]), null);
});

test("college moneylines stay watch-only until the record model is validated", () => {
  const candidate: Candidate = {
    id: "cbb-test",
    sport: "cbb",
    title: "Georgia moneyline",
    ask: 0.2,
    bid: 0.19,
    model: 0.26,
    hours: 3,
    reportOpen: false,
    newsOk: true,
    prop: false,
    questionableProp: false,
    blowoutProp: false,
    combo: false,
    marquee: false,
    haircut: 0,
    edgeLine: "record model",
    verified: "test",
    kill: "test",
    market: "ml",
    side: "away",
  };
  assert.equal(confidentPlay(candidate), null);
  assert.ok(confidentPlay({ ...candidate, sport: "nba" }) !== null);
});

test("calibration never mixes underdog probabilities into the 60 percent bucket", () => {
  const rows = Array.from({ length: 40 }, () => ({
    sport: "cbb",
    market: "moneyline",
    model: 0.65,
    hit: true,
  }));
  const result = calibrate(0.26, "cbb", "moneyline", rows);
  assert.equal(result.probability, 0.26);
  assert.match(result.note, /0–9%|20–29%/);
});

test("walk-forward replay never uses outcomes from future games", () => {
  const calls: BacktestCall[] = [
    { id: "first", sport: "nba", market: "moneyline", eventStart: "2027-01-01T00:00:00Z", predictionAt: "2027-01-01T00:00:00Z", settledAt: "2027-01-02T00:00:00Z", rawModelProbability: 0.6, marketPrice: 0.5, result: "miss", recommended: true },
    ...Array.from({ length: 40 }, (_, index) => ({
      id: `future-${index}`,
      sport: "nba",
      market: "moneyline",
      eventStart: "2027-01-01T00:00:00Z",
      predictionAt: "2027-01-01T00:00:00Z",
      settledAt: "2027-01-02T00:00:00Z",
      rawModelProbability: 0.6,
      marketPrice: 0.5,
      result: "hit" as const,
      recommended: true,
    })),
  ];
  const row = walkForwardBacktest(calls)[0];
  assert.ok(row);
  assert.equal(row.samples, 41);
  // Early predictions have no 40-game training history; later outcomes cannot leak backward.
  assert.equal(row.calibratedBrier, row.rawBrier);
});

test("walk-forward calibration learns only after 40 earlier comparable results", () => {
  const calls: BacktestCall[] = [
    ...Array.from({ length: 40 }, (_, index) => ({
      id: `train-${index}`,
      sport: "nba",
      market: "moneyline",
      eventStart: new Date(Date.UTC(2026, 10, 1 + index, 17)).toISOString(),
      predictionAt: new Date(Date.UTC(2026, 10, 1 + index, 12)).toISOString(),
      settledAt: new Date(Date.UTC(2026, 10, 2 + index, 12)).toISOString(),
      rawModelProbability: 0.6,
      marketPrice: 0.5,
      result: "hit" as const,
      recommended: false,
    })),
    {
      id: "test-after-training",
      sport: "nba",
      market: "moneyline",
      eventStart: "2027-01-15T17:00:00Z",
      predictionAt: "2027-01-15T12:00:00Z",
      settledAt: "2027-01-16T12:00:00Z",
      rawModelProbability: 0.6,
      marketPrice: 0.5,
      result: "miss",
      recommended: true,
    },
  ];
  const row = walkForwardBacktest(calls)[0];
  assert.ok(row);
  assert.equal(row.samples, 41);
  assert.ok(row.calibrationSamples >= 40);
  assert.notEqual(row.calibratedBrier, row.rawBrier);
});

test("walk-forward replay excludes pushes from Brier and ROI", () => {
  const row = walkForwardBacktest([{
    id: "push",
    sport: "nfl",
    market: "total",
    eventStart: "2027-01-01T00:00:00Z",
    predictionAt: "2027-01-01T00:00:00Z",
    settledAt: "2027-01-02T00:00:00Z",
    rawModelProbability: 0.6,
    marketPrice: 0.5,
    result: "push",
    recommended: true,
  }])[0];
  assert.ok(row);
  assert.equal(row.samples, 0);
  assert.equal(row.recommendedRoi, null);
});

test("large model-market disagreements stay research-only until independently validated", () => {
  const base: Candidate = {
    id: "nba-total-test",
    sport: "nba",
    title: "Over 217.5",
    ask: 0.50,
    bid: 0.49,
    model: 0.67,
    hours: 8,
    reportOpen: false,
    newsOk: true,
    prop: false,
    questionableProp: false,
    blowoutProp: false,
    combo: false,
    marquee: false,
    haircut: 0,
    edgeLine: "test",
    verified: "test",
    kill: "test",
    market: "over",
    side: null,
  };
  assert.equal(confidentPlay(base), null);
  assert.match(recommendationBlockReason(base) ?? "", /12¢ safety limit/);
  assert.ok(confidentPlay({ ...base, model: 0.56 }) !== null);
});
