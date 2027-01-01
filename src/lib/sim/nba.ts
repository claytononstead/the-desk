import { leagueNbaPpp } from "./data.ts";
import { clamp, histogram, mulberry32, normal, quantile, type Rng } from "./rng.ts";
import type { PlayerInput, PlayerProjection, SideInput, SimResult, StatLine } from "./types.ts";

const LEAGUE_PPP = leagueNbaPpp();
const HCA_PPP = 0.032;

type Active = { player: PlayerInput; out: boolean };

function isOut(p: PlayerInput, rand: Rng): boolean {
  if (p.availability === "out") return true;
  if (p.availability === "q") return rand() < 0.3;
  return false;
}

function shock(players: PlayerInput[], rand: Rng): { ortg: number; drtg: number; actives: Active[] } {
  let off = 0;
  let def = 0;
  const actives: Active[] = [];
  for (const player of players) {
    const out = isOut(player, rand);
    actives.push({ player, out });
    if (out) {
      off += player.off;
      def += player.def;
    }
  }
  return { ortg: off, drtg: def, actives };
}

function possessionPoints(rand: Rng, makeScale: number): number {
  for (let shot = 0; shot < 6; shot++) {
    const r = rand();
    if (r < 0.128) return 0;
    if (r < 0.128 + 0.168) {
      const fta = rand() < 0.12 ? 3 : 2;
      let makes = 0;
      const ft = clamp(0.78 + (makeScale - 1) * 0.08, 0.68, 0.9);
      for (let i = 0; i < fta; i++) if (rand() < ft) makes++;
      return makes;
    }
    const three = rand() < 0.395;
    const base = three ? 0.358 : 0.548;
    const pMake = clamp(base * makeScale, 0.2, three ? 0.5 : 0.72);
    if (rand() < pMake) {
      let pts = three ? 3 : 2;
      if (rand() < 0.05 && rand() < 0.78) pts += 1;
      return pts;
    }
    if (rand() < 0.255) continue;
    return 0;
  }
  return 0;
}

function meanPpp(rand: Rng, scale: number, n: number): number {
  let s = 0;
  for (let i = 0; i < n; i++) s += possessionPoints(rand, scale);
  return s / n;
}

let scaleTable: { scale: number; ppp: number }[] | null = null;

function scaleTableGet(): { scale: number; ppp: number }[] {
  if (scaleTable) return scaleTable;
  const rand = mulberry32(20261227);
  const rows: { scale: number; ppp: number }[] = [];
  for (let s = 0.7; s <= 1.42; s += 0.025) {
    const scale = Math.round(s * 1000) / 1000;
    rows.push({ scale, ppp: meanPpp(rand, scale, 6000) });
  }
  scaleTable = rows;
  return rows;
}

function scaleForPpp(target: number): number {
  const table = scaleTableGet();
  const first = table[0];
  const last = table[table.length - 1];
  if (!first || !last) return 1;
  if (target <= first.ppp) return first.scale;
  if (target >= last.ppp) return last.scale;
  for (let i = 1; i < table.length; i++) {
    const hi = table[i];
    const lo = table[i - 1];
    if (!hi || !lo) continue;
    if (target <= hi.ppp) {
      const span = hi.ppp - lo.ppp || 1;
      const t = (target - lo.ppp) / span;
      return lo.scale + t * (hi.scale - lo.scale);
    }
  }
  return last.scale;
}

function allocate(total: number, weights: number[], rand: Rng): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0 || total <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => {
    const mean = (total * w) / sum;
    const sd = Math.sqrt(Math.max(mean, 0.35)) * 0.9;
    return Math.max(0, normal(rand, mean, sd));
  });
  const rawSum = raw.reduce((a, b) => a + b, 0) || 1;
  const rounded = raw.map((v) => Math.max(0, Math.round((v / rawSum) * total)));
  let drift = total - rounded.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v);
  let k = 0;
  while (drift !== 0 && order.length > 0) {
    const idx = order[k % order.length]?.i ?? 0;
    if (drift > 0) {
      rounded[idx] = (rounded[idx] ?? 0) + 1;
      drift--;
    } else if ((rounded[idx] ?? 0) > 0) {
      rounded[idx] = (rounded[idx] ?? 0) - 1;
      drift++;
    }
    k++;
    if (k > 40) break;
  }
  return rounded;
}

function stat(label: string, values: Float64Array, n: number): StatLine {
  const copy = Array.from(values.subarray(0, n)).sort((a, b) => a - b);
  const mean = copy.reduce((a, b) => a + b, 0) / Math.max(n, 1);
  return { label, mean, p10: quantile(copy, 0.1), p90: quantile(copy, 0.9) };
}

function projectSide(
  players: PlayerInput[],
  basePie: number,
  baseReb: number,
  baseAst: number,
  n: number,
  points: Float64Array[],
  rebs: Float64Array[],
  asts: Float64Array[],
): PlayerProjection[] {
  const rows: PlayerProjection[] = players.map((p, i) => ({
    name: p.name,
    pos: p.pos,
    stats: [stat("PTS", points[i] ?? new Float64Array(), n), stat("REB", rebs[i] ?? new Float64Array(), n), stat("AST", asts[i] ?? new Float64Array(), n)],
    note: "",
  }));
  const restPts = points[players.length] ?? new Float64Array();
  const restReb = rebs[players.length] ?? new Float64Array();
  const restAst = asts[players.length] ?? new Float64Array();
  if (basePie > 0) {
    rows.push({
      name: "Rest of rotation",
      pos: "—",
      stats: [stat("PTS", restPts, n), stat("REB", restReb, n), stat("AST", restAst, n)],
      note: "",
    });
  }
  void baseReb;
  void baseAst;
  return rows;
}

export function projectNbaScore(home: SideInput, away: SideInput, homeField: boolean): { home: number; away: number } {
  const poss = (home.pace + away.pace) / 2;
  let homePpp = ((home.ortg / 100) * (away.drtg / 100)) / LEAGUE_PPP;
  let awayPpp = ((away.ortg / 100) * (home.drtg / 100)) / LEAGUE_PPP;
  if (homeField) homePpp += HCA_PPP;
  return { home: homePpp * poss, away: awayPpp * poss };
}

export function simulateNba(opts: {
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
  const hCount = home.players.length + 1;
  const aCount = away.players.length + 1;
  const hPts = Array.from({ length: hCount }, () => new Float64Array(n));
  const hReb = Array.from({ length: hCount }, () => new Float64Array(n));
  const hAst = Array.from({ length: hCount }, () => new Float64Array(n));
  const aPts = Array.from({ length: aCount }, () => new Float64Array(n));
  const aReb = Array.from({ length: aCount }, () => new Float64Array(n));
  const aAst = Array.from({ length: aCount }, () => new Float64Array(n));

  const baseHomePie = (home.ortg * home.pace) / 100;
  const baseAwayPie = (away.ortg * away.pace) / 100;
  const homeRest = Math.max(8, baseHomePie - home.players.reduce((s, p) => s + p.ppg, 0));
  const awayRest = Math.max(8, baseAwayPie - away.players.reduce((s, p) => s + p.ppg, 0));
  const homeRebRest = Math.max(8, 43 - home.players.reduce((s, p) => s + p.rpg, 0));
  const awayRebRest = Math.max(8, 43 - away.players.reduce((s, p) => s + p.rpg, 0));
  const homeAstRest = Math.max(4, 26 - home.players.reduce((s, p) => s + p.apg, 0));
  const awayAstRest = Math.max(4, 26 - away.players.reduce((s, p) => s + p.apg, 0));

  let homeWins = 0;
  let awayWins = 0;
  let ties = 0;
  let homeCover = 0;
  let awayCover = 0;
  let spreadPush = 0;
  let over = 0;
  let under = 0;
  let totalPush = 0;
  const sampleQuarters: { q: string; home: number; away: number }[] = [];

  for (let i = 0; i < n; i++) {
    const hs = shock(home.players, rand);
    const as = shock(away.players, rand);
    const hortg = clamp(home.ortg - hs.ortg, 96, 132);
    const hdrtg = clamp(home.drtg + hs.drtg, 98, 130);
    const aortg = clamp(away.ortg - as.ortg, 96, 132);
    const adrtg = clamp(away.drtg + as.drtg, 98, 130);
    let homePpp = ((hortg / 100) * (adrtg / 100)) / LEAGUE_PPP;
    let awayPpp = ((aortg / 100) * (hdrtg / 100)) / LEAGUE_PPP;
    if (homeField) homePpp += HCA_PPP;
    const hScale = scaleForPpp(homePpp);
    const aScale = scaleForPpp(awayPpp);
    const pace = (home.pace + away.pace) / 2;
    let poss = Math.round(clamp(normal(rand, pace, 2.5), 86, 114));

    const runChunk = (count: number) => {
      let hp = 0;
      let ap = 0;
      for (let p = 0; p < count; p++) {
        hp += possessionPoints(rand, hScale);
        ap += possessionPoints(rand, aScale);
      }
      return { hp, ap };
    };

    let hp = 0;
    let ap = 0;
    const qSize = Math.floor(poss / 4);
    const quarters: { hp: number; ap: number }[] = [];
    for (let q = 0; q < 4; q++) {
      const size = q === 3 ? poss - qSize * 3 : qSize;
      const chunk = runChunk(size);
      quarters.push(chunk);
      hp += chunk.hp;
      ap += chunk.ap;
    }
    let ot = 0;
    while (hp === ap && ot < 4) {
      const extra = runChunk(10);
      quarters.push(extra);
      hp += extra.hp;
      ap += extra.ap;
      ot++;
    }

    homeScores[i] = hp;
    awayScores[i] = ap;
    if (hp > ap) homeWins++;
    else if (ap > hp) awayWins++;
    else ties++;

    const margin = hp - ap;
    if (spread !== null) {
      const adj = margin + spread;
      if (adj > 0) homeCover++;
      else if (adj < 0) awayCover++;
      else spreadPush++;
    }
    if (totalLine !== null) {
      const tot = hp + ap;
      if (tot > totalLine) over++;
      else if (tot < totalLine) under++;
      else totalPush++;
    }

    const hW = [...hs.actives.map((a) => (a.out ? 0 : Math.max(0.1, a.player.ppg))), homeRest];
    const aW = [...as.actives.map((a) => (a.out ? 0 : Math.max(0.1, a.player.ppg))), awayRest];
    const hRw = [...hs.actives.map((a) => (a.out ? 0 : Math.max(0, a.player.rpg))), homeRebRest];
    const aRw = [...as.actives.map((a) => (a.out ? 0 : Math.max(0, a.player.rpg))), awayRebRest];
    const hAw = [...hs.actives.map((a) => (a.out ? 0 : Math.max(0, a.player.apg))), homeAstRest];
    const aAw = [...as.actives.map((a) => (a.out ? 0 : Math.max(0, a.player.apg))), awayAstRest];
    const teamRebH = Math.max(28, Math.round(normal(rand, 43 * (pace / 99), 3.2)));
    const teamRebA = Math.max(28, Math.round(normal(rand, 43 * (pace / 99), 3.2)));
    const teamAstH = Math.max(12, Math.round(normal(rand, hp / 4.15, 2.2)));
    const teamAstA = Math.max(12, Math.round(normal(rand, ap / 4.15, 2.2)));
    const hpAlloc = allocate(hp, hW, rand);
    const apAlloc = allocate(ap, aW, rand);
    const hrAlloc = allocate(teamRebH, hRw, rand);
    const arAlloc = allocate(teamRebA, aRw, rand);
    const haAlloc = allocate(teamAstH, hAw, rand);
    const aaAlloc = allocate(teamAstA, aAw, rand);
    for (let p = 0; p < hCount; p++) {
      const pts = hPts[p];
      const rb = hReb[p];
      const asRow = hAst[p];
      if (pts) pts[i] = hpAlloc[p] ?? 0;
      if (rb) rb[i] = hrAlloc[p] ?? 0;
      if (asRow) asRow[i] = haAlloc[p] ?? 0;
    }
    for (let p = 0; p < aCount; p++) {
      const pts = aPts[p];
      const rb = aReb[p];
      const asRow = aAst[p];
      if (pts) pts[i] = apAlloc[p] ?? 0;
      if (rb) rb[i] = arAlloc[p] ?? 0;
      if (asRow) asRow[i] = aaAlloc[p] ?? 0;
    }

    if (i === 0) {
      let rh = 0;
      let ra = 0;
      quarters.forEach((q, qi) => {
        rh += q.hp;
        ra += q.ap;
        sampleQuarters.push({
          q: qi < 4 ? `Q${qi + 1}` : `OT${qi - 3}`,
          home: rh,
          away: ra,
        });
      });
    }
  }

  const homeSorted = Array.from(homeScores).sort((a, b) => a - b);
  const awaySorted = Array.from(awayScores).sort((a, b) => a - b);
  const margins = Array.from(homeScores, (h, i) => h - (awayScores[i] ?? 0));
  const totals = Array.from(homeScores, (h, i) => h + (awayScores[i] ?? 0));
  const meanHome = homeSorted.reduce((a, b) => a + b, 0) / n;
  const meanAway = awaySorted.reduce((a, b) => a + b, 0) / n;
  const meanMargin = margins.reduce((a, b) => a + b, 0) / n;
  const marginSd = Math.sqrt(margins.reduce((a, b) => a + (b - meanMargin) ** 2, 0) / n);

  const specs: { label: string; test: (x: number) => boolean }[] = [
    { label: `${home.label} by 15+`, test: (x) => x >= 15 },
    { label: `${home.label} by 8–14`, test: (x) => x >= 8 && x <= 14 },
    { label: `${home.label} by 1–7`, test: (x) => x >= 1 && x <= 7 },
    { label: "Tie", test: (x) => x === 0 },
    { label: `${away.label} by 1–7`, test: (x) => x <= -1 && x >= -7 },
    { label: `${away.label} by 8–14`, test: (x) => x <= -8 && x >= -14 },
    { label: `${away.label} by 15+`, test: (x) => x <= -15 },
  ];

  return {
    sport: "nba",
    n,
    seed,
    ms: Math.round(performance.now() - t0),
    homeLabel: home.label,
    awayLabel: away.label,
    homeWins,
    awayWins,
    ties,
    meanHome,
    meanAway,
    medianHome: quantile(homeSorted, 0.5),
    medianAway: quantile(awaySorted, 0.5),
    p10Home: quantile(homeSorted, 0.1),
    p90Home: quantile(homeSorted, 0.9),
    p10Away: quantile(awaySorted, 0.1),
    p90Away: quantile(awaySorted, 0.9),
    marginSd,
    homePlayers: projectSide(home.players, baseHomePie, 43, 26, n, hPts, hReb, hAst),
    awayPlayers: projectSide(away.players, baseAwayPie, 43, 26, n, aPts, aReb, aAst),
    marginHist: histogram(margins, -36, 36, 3),
    totalHist: histogram(totals, 180, 270, 5, false),
    spread,
    totalLine,
    homeCover,
    awayCover,
    spreadPush,
    over,
    under,
    totalPush,
    buckets: specs.map((s) => ({ label: s.label, count: margins.filter(s.test).length })),
    sampleQuarters,
    projectedHome: meanHome,
    projectedAway: meanAway,
  };
}
