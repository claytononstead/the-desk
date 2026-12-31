import { histogram, mulberry32, quantile, type Rng } from "./rng.ts";
import type { PlayerInput, PlayerProjection, SideInput, SimResult, StatLine } from "./types.ts";

function poisson(rand: Rng, lambda: number): number {
  if (lambda <= 0) return 0;
  const limit = Math.exp(-lambda);
  let count = 0;
  let product = 1;
  do {
    count += 1;
    product *= rand();
  } while (product > limit && count < 20);
  return count - 1;
}

function stat(label: string, values: Float64Array, n: number): StatLine {
  const copy = Array.from(values.subarray(0, n)).sort((a, b) => a - b);
  const mean = copy.reduce((sum, value) => sum + value, 0) / Math.max(n, 1);
  return { label, mean, p10: quantile(copy, 0.1), p90: quantile(copy, 0.9) };
}

function project(players: PlayerInput[], n: number, goals: Float64Array[], assists: Float64Array[]): PlayerProjection[] {
  return players.map((player, index) => ({
    name: player.name,
    pos: player.pos,
    stats: [
      stat("G", goals[index] ?? new Float64Array(), n),
      stat("AST", assists[index] ?? new Float64Array(), n),
      stat("PTS", add(goals[index], assists[index], n), n),
    ],
    note: "",
  }));
}

function add(left: Float64Array | undefined, right: Float64Array | undefined, n: number): Float64Array {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = (left?.[i] ?? 0) + (right?.[i] ?? 0);
  return out;
}

function active(player: PlayerInput, rand: Rng): boolean {
  if (player.availability === "out") return false;
  if (player.availability === "q") return rand() >= 0.5;
  return true;
}

export function simulateNhl(opts: {
  home: SideInput;
  away: SideInput;
  n: number;
  seed: number;
  homeField: boolean;
  spread: number | null;
  totalLine: number | null;
}): SimResult {
  const t0 = performance.now();
  const { home, away, n, seed, homeField, spread, totalLine } = opts;
  const rand = mulberry32(seed);
  const homeScores = new Float64Array(n);
  const awayScores = new Float64Array(n);
  const hGoals = home.players.map(() => new Float64Array(n));
  const hAssists = home.players.map(() => new Float64Array(n));
  const aGoals = away.players.map(() => new Float64Array(n));
  const aAssists = away.players.map(() => new Float64Array(n));
  let homeWins = 0;
  let awayWins = 0;
  let homeCover = 0;
  let awayCover = 0;
  let spreadPush = 0;
  let over = 0;
  let under = 0;
  let totalPush = 0;

  for (let i = 0; i < n; i++) {
    const homeXg = ((home.ortg + away.drtg) / 2) * (homeField ? 1.04 : 1);
    const awayXg = (away.ortg + home.drtg) / 2;
    let hs = poisson(rand, homeXg);
    let as = poisson(rand, awayXg);
    let homeWon = hs > as;
    if (hs === as) {
      homeWon = rand() < 0.53;
      if (rand() < 0.5) {
        if (homeWon) hs += 1;
        else as += 1;
      }
    }
    homeScores[i] = hs;
    awayScores[i] = as;
    if (homeWon) homeWins += 1;
    else awayWins += 1;
    if (spread !== null) {
      const adj = hs - as + spread;
      if (adj > 0) homeCover += 1;
      else if (adj < 0) awayCover += 1;
      else spreadPush += 1;
    }
    if (totalLine !== null) {
      const tot = hs + as;
      if (tot > totalLine) over += 1;
      else if (tot < totalLine) under += 1;
      else totalPush += 1;
    }
    home.players.forEach((player, index) => {
      const playing = active(player, rand);
      const goals = hGoals[index];
      const assists = hAssists[index];
      if (goals) goals[i] = playing ? poisson(rand, player.rpg) : 0;
      if (assists) assists[i] = playing ? poisson(rand, player.apg) : 0;
    });
    away.players.forEach((player, index) => {
      const playing = active(player, rand);
      const goals = aGoals[index];
      const assists = aAssists[index];
      if (goals) goals[i] = playing ? poisson(rand, player.rpg) : 0;
      if (assists) assists[i] = playing ? poisson(rand, player.apg) : 0;
    });
  }

  const homeSorted = Array.from(homeScores).sort((a, b) => a - b);
  const awaySorted = Array.from(awayScores).sort((a, b) => a - b);
  const margins = Array.from(homeScores, (score, index) => score - (awayScores[index] ?? 0));
  const totals = Array.from(homeScores, (score, index) => score + (awayScores[index] ?? 0));
  const meanHome = homeSorted.reduce((sum, value) => sum + value, 0) / n;
  const meanAway = awaySorted.reduce((sum, value) => sum + value, 0) / n;
  const meanMargin = margins.reduce((sum, value) => sum + value, 0) / n;
  const marginSd = Math.sqrt(margins.reduce((sum, value) => sum + (value - meanMargin) ** 2, 0) / n);
  const specs = [
    { label: `${home.label} by 3+`, test: (value: number) => value >= 3 },
    { label: `${home.label} by 1–2`, test: (value: number) => value > 0 && value < 3 },
    { label: "Tie", test: (value: number) => value === 0 },
    { label: `${away.label} by 1–2`, test: (value: number) => value < 0 && value > -3 },
    { label: `${away.label} by 3+`, test: (value: number) => value <= -3 },
  ];

  return {
    sport: "nhl",
    n,
    seed,
    ms: Math.round(performance.now() - t0),
    homeLabel: home.label,
    awayLabel: away.label,
    homeWins,
    awayWins,
    ties: 0,
    meanHome,
    meanAway,
    medianHome: quantile(homeSorted, 0.5),
    medianAway: quantile(awaySorted, 0.5),
    p10Home: quantile(homeSorted, 0.1),
    p90Home: quantile(homeSorted, 0.9),
    p10Away: quantile(awaySorted, 0.1),
    p90Away: quantile(awaySorted, 0.9),
    marginSd,
    homePlayers: project(home.players, n, hGoals, hAssists),
    awayPlayers: project(away.players, n, aGoals, aAssists),
    marginHist: histogram(margins, -6, 6, 1),
    totalHist: histogram(totals, 1, 12, 1, false),
    spread,
    totalLine,
    homeCover,
    awayCover,
    spreadPush,
    over,
    under,
    totalPush,
    buckets: specs.map((row) => ({ label: row.label, count: margins.filter(row.test).length })),
    sampleQuarters: [],
    projectedHome: meanHome,
    projectedAway: meanAway,
  };
}
