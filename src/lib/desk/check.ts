import {
  analyze,
  buildSlip,
  DEFAULT_SETUP,
  devig,
  edgeOf,
  emptyMatch,
  grade,
  marketChances,
  scoreMatrix,
  settle,
} from "./model.ts";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

const edge = edgeOf(0.341, 3.1);
assert(Math.abs(edge - 0.0571) < 0.001, `edge ${edge}`);
assert(Math.abs(1 / 0.341 - 2.93255) < 0.001, "fair");
assert(Math.abs(1 / 3.1 - 0.32258) < 0.001, "implied");

const fair = devig([2, 3.4, 3.6]);
assert(fair != null && Math.abs(fair.reduce((s, p) => s + p, 0) - 1) < 1e-9, "devig sums to 1");
assert(devig([2, null, 3]) == null, "incomplete market");

const grid = scoreMatrix(1.5, 1.15);
const ch = marketChances(grid);
assert(ch.home > ch.away, "home attack should lead");
assert(Math.abs(ch.home + ch.draw + ch.away - 1) < 1e-6, "1x2 sums");
assert(settle(2.18, 50, true) === 59, "liverpool profit");
assert(settle(3.1, 50, true) === 105, "palace profit");
assert(settle(2.75, 50, false) === -50, "loss");

const match = emptyMatch();
match.home = "Crystal Palace";
match.away = "Man Utd";
match.homeGf = 1.3;
match.homeGa = 1.2;
match.homeXg = 1.4;
match.homeXga = 1.25;
match.awayGf = 1.55;
match.awayGa = 1.15;
match.awayXg = 1.6;
match.awayXga = 1.2;
match.oddsHome = 3.1;
match.oddsDraw = 3.4;
match.oddsAway = 2.25;
match.oddsBttsYes = 1.8;
match.oddsBttsNo = 2.0;
match.oddsOver = 1.9;
match.oddsUnder = 1.95;
match.source = "unit test";
match.pricedAt = "not a live price";
match.newsChecked = true;
const priced = analyze({ ...DEFAULT_SETUP, minEdge: 0.03 }, match);
const homeLeg = priced.legs.find((l) => l.market.includes("Crystal"));
if (!homeLeg || homeLeg.model == null || homeLeg.marketFair == null) throw new Error("home leg priced");
assert(homeLeg.verdict === "KEEP" || homeLeg.verdict === "DROP" || homeLeg.verdict === "RECHECK", "verdict");
const gappy = emptyMatch();
gappy.home = "A";
gappy.away = "B";
gappy.oddsHome = 3.1;
gappy.source = "card";
gappy.pricedAt = "example";
const gap = analyze(DEFAULT_SETUP, gappy);
assert(gap.legs.every((l) => l.verdict !== "KEEP"), "gaps must not become a slip");
const slip = buildSlip(priced.legs, DEFAULT_SETUP);
assert(slip.legs.every((l) => l.verdict === "KEEP"), "slip is keep-only");
const report = grade([
  { id: "1", label: "x", odds: 2, stake: 10, kind: "single", confirmed: true, result: "won", profit: 10 },
]);
assert(report.note.includes("Too few"), report.note);
console.log(
  "ok",
  "palace model",
  homeLeg.model?.toFixed(3),
  "fair",
  homeLeg.marketFair?.toFixed(3),
  "edge",
  homeLeg.edge?.toFixed(3),
  homeLeg.verdict,
  "slip",
  slip.legs.length,
);
