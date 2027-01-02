import { devigPair, formatAmerican, parseAmerican, toDecimal } from "@/lib/desk/price";
import { mulberry32, normal, stableHash } from "@/lib/sim/rng";
import { NBA_TEAMS, nbaRatingsFresh } from "@/lib/sim/data";
import type { SimResult } from "@/lib/sim/types";
import type { PropPack, SlateGame } from "@/lib/slate/build";

export const PROP_SIMULATIONS = 10_000;

/**
 * Shrink a short recent per-minute sample toward the season baseline.
 * Recent evidence gains weight as the sample grows, capped to avoid
 * letting a short hot/cold streak completely replace the season signal.
 */
export function blendPerMinuteRate(
  seasonRate: number,
  recentRate: number,
  recentGames: number,
): number {
  if (!Number.isFinite(seasonRate) || seasonRate < 0) return 0;
  if (!Number.isFinite(recentRate) || recentRate < 0 || recentGames <= 0) return seasonRate;
  const recentWeight = Math.min(0.7, recentGames / (recentGames + 8));
  return seasonRate * (1 - recentWeight) + recentRate * recentWeight;
}

export type PropPick = {
  id: string;
  title: string;
  game: string;
  price: string;
  probability: number;
  profitPer100: number;
  why: string;
  minutes: string;
  risk: string;
  deadPrice: string;
  player: string;
  prop: string;
  projection: number;
    avgMinutes: number;
  blowRate: number;
  foulRate: number;
  line: number;
  bins: number[];
  binMax: number;
  playerAvg: number;
  oppNote: string;
  oppAbbr: string;
  overShare: number;
  athleteId: string;
  draws: number;
};

export type PropCall = {
  id: string;
  eventId: string;
  game: string;
  player: string;
  stat: string;
  side: "over" | "under";
  line: number;
  contract: number;
  title: string;
  projection: number;
  avgMinutes: number;
  blowRate: number;
  foulRate: number;
  odds: number | null;
  recommended: boolean;
};
type RecentLog = {
  pts: number;
  reb: number;
  ast: number;
  minutes: number;
  opp: string;
};
const STATS: Record<string, "PTS" | "REB" | "AST"> = {
  "Total Points": "PTS",
  "Total Rebounds": "REB",
  "Total Assists": "AST",
};

function fairAmerican(prob: number): string {
  if (prob <= 0.02 || prob >= 0.98) return "no price";
  const decimal = 1 / prob;
  const odds = decimal >= 2 ? Math.round((decimal - 1) * 100) : Math.round(-100 / (decimal - 1));
  return formatAmerican(odds);
}

function seasonRole(ppg: number): { minutes: number; role: "starter" | "bench" } {
  if (ppg >= 22) return { minutes: Math.min(36, 33 + (ppg - 22) * 0.12), role: "starter" };
  if (ppg >= 14) return { minutes: 30, role: "starter" };
  return { minutes: 18, role: "bench" };
}

function blowoutChance(teamWin: number): number {
  const skew = Math.abs(teamWin - 0.5);
  if (skew < 0.12) return 0.08;
  return Math.min(0.5, 0.08 + (skew - 0.12) * 1.35);
}

export function buildPropPicks(game: SlateGame, sim: SimResult, pack: PropPack): PropPick[] {
  return scanProps(game, sim, pack).picks;
}

export function scanProps(
  game: SlateGame,
  sim: SimResult,
  pack: PropPack,
  recentLogs: Record<string, RecentLog[]> = {},
): { picks: PropPick[]; calls: PropCall[] } {
  if (game.sport !== "nba" || game.state !== "pre" || !nbaRatingsFresh()) return { picks: [], calls: [] };
  const leagueOrt = NBA_TEAMS.reduce((sum, team) => sum + team.ortg, 0) / NBA_TEAMS.length;
  const leagueDrtg = NBA_TEAMS.reduce((sum, team) => sum + team.drtg, 0) / NBA_TEAMS.length;
  const leaguePace = NBA_TEAMS.reduce((sum, team) => sum + team.pace, 0) / NBA_TEAMS.length;
  const home = NBA_TEAMS.find((team) => team.id === game.homeAbbr);
  const away = NBA_TEAMS.find((team) => team.id === game.awayAbbr);
  if (!home || !away) return { picks: [], calls: [] };
  const homeWin = sim.homeWins / Math.max(sim.n, 1);
  const picks: PropPick[] = [];
  const calls: PropCall[] = [];

  for (const market of pack.markets) {
    const stat = STATS[market.name];
    if (!stat) continue;
    for (const player of market.players) {
      const hurt = game.injuries.find((row) => row.name.toLowerCase() === player.name.toLowerCase());
      if (hurt && /out|doubtful|questionable|day[- ]to[- ]day/i.test(hurt.status)) continue;
      const onHome = home.players.some((row) => row.name.toLowerCase() === player.name.toLowerCase());
      const onAway = away.players.some((row) => row.name.toLowerCase() === player.name.toLowerCase());
      if (!onHome && !onAway) continue;
      const prior = (onHome ? home : away).players.find((row) => row.name.toLowerCase() === player.name.toLowerCase());
      if (!prior) continue;
      const pair = pairTwoSidedLine(player.lines);
      if (!pair) continue;
      const team = onHome ? home : away;
      const opp = onHome ? away : home;
      const teamWin = onHome ? homeWin : 1 - homeWin;
      const gone = team.players.filter((row) => {
        if (row.name.toLowerCase() === prior.name.toLowerCase()) return false;
        const tag = game.injuries.find((hurt) => hurt.name.toLowerCase() === row.name.toLowerCase());
        return !!tag && /out|doubtful/i.test(tag.status);
      });
      const lost = gone.reduce((sum, row) => sum + (stat === "PTS" ? row.ppg : stat === "REB" ? row.rpg : row.apg), 0);
      const bump = Math.min(0.12, lost / (stat === "PTS" ? 120 : 40));
     const role = seasonRole(prior.ppg);
const base = stat === "PTS" ? prior.ppg : stat === "REB" ? prior.rpg : prior.apg;
const history = (recentLogs[player.id] ?? []).filter((row) => row.minutes > 0);
      // Do not publish a prop recommendation from season averages alone.
      if (history.length < 5) continue;

const recentMinutes = history.length
  ? history.reduce((sum, row) => sum + row.minutes, 0) / history.length
  : role.minutes;

// Recent minutes carry useful role news, but a five-game stretch is noisy.
// Shrink the recent average toward the season role prior until the sample grows.
const roleMinutes = blendPerMinuteRate(role.minutes, recentMinutes, history.length);

const weighted = history.reduce(
  (sum, row, index) => {
    const weight = Math.pow(0.90, index);
    const value = stat === "PTS" ? row.pts : stat === "REB" ? row.reb : row.ast;

    return {
      total: sum.total + value * weight,
      minutes: sum.minutes + row.minutes * weight,
      weight: sum.weight + weight,
    };
  },
  { total: 0, minutes: 0, weight: 0 },
);

const recentRate =
  weighted.minutes > 0 ? weighted.total / weighted.minutes : base / role.minutes;

const seasonRate = base / role.minutes;
const perMinute = blendPerMinuteRate(seasonRate, recentRate, history.length);

const blowout = blowoutChance(teamWin);
const foulCut = prior.ppg >= 22 ? 6 : 4;
const extra = Math.min(4, gone.length * 2);
const expected = Math.min(42, roleMinutes + extra);
const low = Math.max(8, expected - foulCut - blowout * 8);
const high = Math.min(42, role.role === "starter" && blowout < 0.2 ? roleMinutes + 3 + extra : expected + 2);
const pace = (team.pace + opp.pace) / 2 / leaguePace;
      const factor = stat === "PTS" ? pace * (opp.drtg / leagueDrtg) : stat === "REB" ? pace * (leagueOrt / Math.max(100, opp.ortg)) : pace * (team.ortg / leagueOrt);
      const drawn = drawProp({
        seed: stableHash(`${game.id}:${prior.name}:${stat}`),
        line: pair.line,
        perMinute,
        factor,
        bump,
        expected,
        low,
        high,
        blowout,
        foulCut,
        stat,
      });
      const over = drawn.over;
      if (!Number.isFinite(over)) continue;
      const side = over >= 0.5 ? "over" : "under";
      const chance = side === "over" ? over : 1 - over;
      const statWord = stat === "PTS" ? "points" : stat === "REB" ? "rebounds" : "assists";
      const mean = drawn.mean;
      const title = `${player.name} ${side} ${pair.line} ${statWord}`;
      const call: PropCall = {
        id: `${game.id}:${player.name}:${stat}`,
        eventId: game.id,
        game: `${game.awayAbbr} @ ${game.homeAbbr}`,
        player: player.name,
        stat: statWord,
        side,
        line: pair.line,
        contract: chance,
        title,
        projection: mean,
        avgMinutes: drawn.avgMinutes,
blowRate: drawn.blowRate,
foulRate: drawn.foulRate,
        odds: null,
        recommended: false,
      };
      calls.push(call);
      const selectedPrice = side === "over" ? pair.overPrice : pair.underPrice;
      const otherPrice = side === "over" ? pair.underPrice : pair.overPrice;
      const american = parseAmerican(selectedPrice);
      const otherAmerican = parseAmerican(otherPrice);
      if (american == null || otherAmerican == null) continue;
      const profit = chance * toDecimal(american) - 1;
      if (profit < 0.04 || profit > 0.35) continue;
      const noVig = devigPair(american, otherAmerican);
      const gap = chance - noVig.fairA;
      if (gap < 0.03) continue;
      call.odds = american;
      call.recommended = true;
      const statWordShown = statWord;
      const defGap = opp.drtg - leagueDrtg;
      const oppNote =
        stat === "PTS"
          ? `${opp.id} allows ${opp.drtg.toFixed(1)} per 100. The league allows ${leagueDrtg.toFixed(1)}. ${defGap > 1 ? "Softer points matchup." : defGap < -1 ? "Tighter points matchup." : "Neutral points matchup."} That number is not a rebound fact.`
          : stat === "REB"
            ? `${opp.id} scores ${opp.ortg.toFixed(1)} per 100, league ${leagueOrt.toFixed(1)}. ${opp.ortg < leagueOrt ? "They miss more, so there are more boards." : "They make more, so there are fewer boards."}`
            : `${team.id} scores ${team.ortg.toFixed(1)} per 100, league ${leagueOrt.toFixed(1)}. Assists follow that offense and the pace, not ${opp.id}'s defense.`;
      const why = `Mean of the draws is ${mean.toFixed(1)} against ${pair.line}. ${Math.round(chance * 100)}% of the draws landed ${side}. That share is the ticket. The gap between the mean and the line is not. ${gone.length ? `${gone.map((row) => row.name).join(", ")} out, so the role picks up about ${Math.round(bump * 100)}% and ${extra} minutes.` : "No modeled teammate is out."}`;
      picks.push({
        id: `${game.id}:${player.name}:${stat}`,
        title,
        game: `${game.awayAbbr} @ ${game.homeAbbr}`,
        price: formatAmerican(american),
        probability: chance,
        profitPer100: profit * 100,
        why,
        minutes: `${role.role === "starter" ? "Starter" : "Bench"}. ${expected.toFixed(0)} minutes, low ${low.toFixed(0)}, high ${high.toFixed(0)}.`,
        risk: `${blowout >= 0.25 ? `Blowout chance ${Math.round(blowout * 100)}%. ` : "Close game. "}Foul trouble is inside the draws, about ${foulCut} minutes. A 90% history would not change this ticket. A coach cutting the role is not in the feed.`,
        deadPrice: fairAmerican(chance),
        player: player.name,
        prop: statWordShown,
projection: mean,
avgMinutes: drawn.avgMinutes,
blowRate: drawn.blowRate,
foulRate: drawn.foulRate,
line: pair.line,
bins: drawn.bins,
        binMax: drawn.binMax,
        playerAvg: base,
        oppNote,
        oppAbbr: opp.id,
        overShare: over,
        athleteId: player.id,
        draws: drawn.draws,
      });
    }
  }
  const best = new Map<string, PropPick>();
  for (const pick of picks) {
    const key = pick.id.slice(pick.id.indexOf(":") + 1, pick.id.lastIndexOf(":")).toLowerCase();
    const prev = best.get(key);
    if (!prev || pick.profitPer100 * pick.probability > prev.profitPer100 * prev.probability) best.set(key, pick);
  }
  return { picks: [...best.values()].sort((a, b) => b.profitPer100 * b.probability - a.profitPer100 * a.probability), calls };
}


function drawProp(input: {
  seed: number;
  line: number;
  perMinute: number;
  factor: number;
  bump: number;
  expected: number;
  low: number;
  high: number;
  blowout: number;
  foulCut: number;
  stat: "PTS" | "REB" | "AST";
}): {
  mean: number;
  over: number;
  bins: number[];
  binMax: number;
  avgMinutes: number;
  blowRate: number;
  foulRate: number;
  draws: number;
} {
  const rand = mulberry32(input.seed);
  const n = PROP_SIMULATIONS;
 const samples: number[] = [];
const minuteSamples: number[] = [];
let blowCount = 0;
let foulCount = 0;
  const foulP = input.stat === "PTS" ? 0.12 : 0.08;
  const noise = input.stat === "PTS" ? 0.22 : 0.28;
  for (let i = 0; i < n; i++) {
const blow = rand() < input.blowout;
const foul = !blow && rand() < foulP;

if (blow) blowCount++;
if (foul) foulCount++;
    let minutes = input.expected + (rand() - 0.45) * (input.high - input.low) * 0.35;
  if (blow) minutes = input.low + rand() * Math.max(1, input.expected - input.low) * 0.7;
    else if (foul) minutes = Math.max(input.low * 0.7, input.expected - input.foulCut * (0.4 + rand()));
    minutes = Math.max(0, Math.min(44, minutes));
    minuteSamples.push(minutes);
    const rate = Math.max(0.05, normal(rand, 1, noise));
    samples.push(Math.max(0, input.perMinute * minutes * input.factor * (1 + input.bump) * rate));
  }
  const mean = samples.reduce((sum, value) => sum + value, 0) / n;
  const over = samples.filter((value) => value > input.line).length / n;
  const binMax = Math.max(input.line * 1.8, ...samples);
  const bins = Array.from({ length: 8 }, () => 0);
  for (const value of samples) {
    const index = Math.min(7, Math.floor((value / binMax) * 8));
    bins[index] = (bins[index] ?? 0) + 1;
  }
  const avgMinutes =
  minuteSamples.reduce((sum, value) => sum + value, 0) / n;

return {
  mean,
  over,
  bins,
  binMax,
  avgMinutes,
  blowRate: blowCount / n,
  foulRate: foulCount / n,
  draws: n,
};
}

export function pairTwoSidedLine(
  lines: { line: string; price: string | null; side: "over" | "under" | null }[],
): { line: number; overPrice: string; underPrice: string } | null {
  const groups = new Map<number, { over: string[]; under: string[] }>();
  for (const row of lines) {
    const line = Number(row.line);
    if (!Number.isFinite(line) || !row.price || parseAmerican(row.price) == null || !row.side) continue;
    const group = groups.get(line) ?? { over: [], under: [] };
    group[row.side].push(row.price);
    groups.set(line, group);
  }

  let best: { line: number; overPrice: string; underPrice: string; vig: number } | null = null;
  for (const [line, prices] of groups) {
    // A line is usable only when ESPN supplies exactly one quote for each side.
    // Duplicate quotes are ambiguous without a book identifier and are rejected.
    if (prices.over.length !== 1 || prices.under.length !== 1) continue;
    const overPrice = prices.over[0]!;
    const underPrice = prices.under[0]!;
    const over = parseAmerican(overPrice);
    const under = parseAmerican(underPrice);
    if (over == null || under == null) continue;
    const vig = devigPair(over, under).vig;
    if (!Number.isFinite(vig) || vig < 0) continue;
    if (!best || vig < best.vig) best = { line, overPrice, underPrice, vig };
  }
  return best ? { line: best.line, overPrice: best.overPrice, underPrice: best.underPrice } : null;
}
