import { clamp, histogram, mulberry32, normal, quantile, type Rng } from "./rng.ts";
import type { PlayerInput, PlayerProjection, SideInput, SimResult, StatLine } from "./types.ts";

const LEAGUE_PPG = 22;
const PLAYS = 63;
const MEAN_DRIVES = 11.1;
const HCA = 2.4;
const LEAGUE_PASS = 230;
const LEAGUE_RUSH = 118;

function isOut(p: PlayerInput, rand: Rng): boolean {
  if (p.availability === "out") return true;
  if (p.availability === "q") return rand() < 0.5;
  return false;
}

function drivePoints(rand: Rng, tdScale: number): number {
  const pTd = clamp(0.205 * tdScale, 0.05, 0.46);
  const pFg = clamp(0.15 + (tdScale - 1) * 0.03, 0.07, 0.3);
  const u = rand();
  if (u < pTd) {
    if (rand() < 0.07) return rand() < 0.48 ? 8 : 6;
    return rand() < 0.95 ? 7 : 6;
  }
  if (u < pTd + pFg) return 3;
  return 0;
}

function meanDrive(rand: Rng, scale: number): number {
  let s = 0;
  const n = 4000;
  for (let i = 0; i < n; i++) s += drivePoints(rand, scale);
  return s / n;
}

let driveTable: { scale: number; epp: number }[] | null = null;

function driveTableGet(): { scale: number; epp: number }[] {
  if (driveTable) return driveTable;
  const rand = mulberry32(20261228);
  const rows: { scale: number; epp: number }[] = [];
  for (let s = 0.35; s <= 2.3; s += 0.05) {
    const scale = Math.round(s * 1000) / 1000;
    rows.push({ scale, epp: meanDrive(rand, scale) });
  }
  driveTable = rows;
  return rows;
}

function scaleForEpp(target: number): number {
  const table = driveTableGet();
  const first = table[0];
  const last = table[table.length - 1];
  if (!first || !last) return 1;
  if (target <= first.epp) return first.scale;
  if (target >= last.epp) return last.scale;
  for (let i = 1; i < table.length; i++) {
    const hi = table[i];
    const lo = table[i - 1];
    if (!hi || !lo) continue;
    if (target <= hi.epp) {
      const span = hi.epp - lo.epp || 1;
      const t = (target - lo.epp) / span;
      return lo.scale + t * (hi.scale - lo.scale);
    }
  }
  return last.scale;
}

function expectedPoints(offEpa: number, defAllowed: number, boost: number): number {
  return Math.max(7, LEAGUE_PPG + (offEpa + defAllowed) * PLAYS + boost);
}

function stat(label: string, values: Float64Array, n: number): StatLine {
  const copy = Array.from(values.subarray(0, n)).sort((a, b) => a - b);
  const mean = copy.reduce((a, b) => a + b, 0) / Math.max(n, 1);
  return { label, mean, p10: quantile(copy, 0.1), p90: quantile(copy, 0.9) };
}

function shareDraw(total: number, weights: number[], rand: Rng): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (total <= 0 || sum <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => {
    const mean = (total * w) / sum;
    return Math.max(0, normal(rand, mean, Math.sqrt(Math.max(mean, 0.4)) * 0.85));
  });
  const rawSum = raw.reduce((a, b) => a + b, 0) || 1;
  const rounded = raw.map((v) => Math.max(0, Math.round((v / rawSum) * total)));
  let drift = total - rounded.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => i).sort((a, b) => (raw[b] ?? 0) - (raw[a] ?? 0));
  let k = 0;
  while (drift !== 0 && order.length) {
    const idx = order[k % order.length] ?? 0;
    if (drift > 0) {
      rounded[idx] = (rounded[idx] ?? 0) + 1;
      drift--;
    } else if ((rounded[idx] ?? 0) > 0) {
      rounded[idx] = (rounded[idx] ?? 0) - 1;
      drift++;
    }
    k++;
    if (k > 30) break;
  }
  return rounded;
}

function scoreSide(rand: Rng, scale: number, record: boolean): { pts: number; path: number[] } {
  const drives = Math.round(clamp(normal(rand, MEAN_DRIVES, 0.9), 8, 14));
  let pts = 0;
  const path: number[] = [];
  for (let d = 0; d < drives; d++) {
    const add = drivePoints(rand, scale);
    pts += add;
    if (record) path.push(pts);
  }
  return { pts, path };
}

function roleNote(players: PlayerInput[], index: number): string {
  const me = players[index];
  if (!me) return "";
  const group = me.pos === "QB" ? "QB" : me.pos === "RB" ? "RB" : "skill";
  const gone = players.filter((player, i) => {
    if (i === index || player.availability !== "out") return false;
    const theirs = player.pos === "QB" ? "QB" : player.pos === "RB" ? "RB" : "skill";
    return theirs === group;
  });
  const role = /quarterback|lead back|wideout|tight end/i.test(me.name);
  const parts = [
    role ? "Role label, not a named player. No prop." : "",
    gone.length ? `${gone.map((player) => player.name).join(", ")} is out, so this share picks up that work. It is not a snap count.` : "",
    "Attempts, carries, and targets come before yards. There is no route or game log, so this is not a calibrated chance.",
  ];
  return parts.filter(Boolean).join(" ");
}

export function simulateNfl(opts: {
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
  const hN = home.players.length;
  const aN = away.players.length;
  const hAtt = Array.from({ length: hN }, () => new Float64Array(n));
  const hCar = Array.from({ length: hN }, () => new Float64Array(n));
  const hTgt = Array.from({ length: hN }, () => new Float64Array(n));
  const hPass = Array.from({ length: hN }, () => new Float64Array(n));
  const aAtt = Array.from({ length: aN }, () => new Float64Array(n));
  const aCar = Array.from({ length: aN }, () => new Float64Array(n));
  const aTgt = Array.from({ length: aN }, () => new Float64Array(n));
  const hRush = Array.from({ length: hN }, () => new Float64Array(n));
  const hRec = Array.from({ length: hN }, () => new Float64Array(n));
  const hCatch = Array.from({ length: hN }, () => new Float64Array(n));
  const hPtd = Array.from({ length: hN }, () => new Float64Array(n));
  const hRtd = Array.from({ length: hN }, () => new Float64Array(n));
  const hCtd = Array.from({ length: hN }, () => new Float64Array(n));
  const aPass = Array.from({ length: aN }, () => new Float64Array(n));
  const aRush = Array.from({ length: aN }, () => new Float64Array(n));
  const aRec = Array.from({ length: aN }, () => new Float64Array(n));
  const aCatch = Array.from({ length: aN }, () => new Float64Array(n));
  const aPtd = Array.from({ length: aN }, () => new Float64Array(n));
  const aRtd = Array.from({ length: aN }, () => new Float64Array(n));
  const aCtd = Array.from({ length: aN }, () => new Float64Array(n));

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

  const fill = (
    players: PlayerInput[],
    outs: boolean[],
    pts: number,
    oppPts: number,
    oppDef: number,
    i: number,
    attA: Float64Array[],
    carA: Float64Array[],
    tgtA: Float64Array[],
    passA: Float64Array[],
    rushA: Float64Array[],
    recA: Float64Array[],
    catchA: Float64Array[],
    ptdA: Float64Array[],
    rtdA: Float64Array[],
    ctdA: Float64Array[],
  ) => {
    const plays = Math.round(clamp(normal(rand, 63, 3.2), 54, 74));
    let passRate = 0.57;
    if (pts + 7 < oppPts) passRate += 0.05;
    if (pts > oppPts + 10) passRate -= 0.04;
    passRate = clamp(passRate, 0.46, 0.68);
    const attempts = Math.round(plays * passRate);
    const carries = Math.max(0, plays - attempts);
    const targets = Math.round(attempts * 0.9);
    const live = (pick: (p: PlayerInput) => number) => players.map((p, idx) => (outs[idx] ? 0 : Math.max(0, pick(p))));
    const att = shareDraw(attempts, live((p) => (p.pos === "QB" ? Math.max(p.passYds, 1) : 0)), rand);
    const car = shareDraw(carries, live((p) => p.rushYds), rand);
    const tgt = shareDraw(targets, live((p) => (p.pos === "QB" ? 0 : p.receptions)), rand);
    const defense = clamp(1 + oppDef * 0.9, 0.82, 1.18);
    const passTd = Math.max(0, Math.round(normal(rand, pts * 0.068, 0.8)));
    const rushTd = Math.max(0, Math.round(normal(rand, pts * 0.032, 0.6)));
    const passYds = att.map((n, idx) => {
      const prior = players[idx]?.passYds ?? 0;
      if (n <= 0 || prior <= 0) return 0;
      const ypa = clamp((prior / Math.max(prior / 7.1, 20)) * defense, 5.4, 9.2);
      return Math.max(0, Math.round(n * normal(rand, ypa, 0.85)));
    });
    const rushYds = car.map((n, idx) => {
      const prior = players[idx]?.rushYds ?? 0;
      if (n <= 0 || prior <= 0) return 0;
      const ypc = clamp(4.3 * defense, 3.1, 5.6);
      return Math.max(0, Math.round(n * normal(rand, ypc, 0.7)));
    });
    const catches = tgt.map((n) => (n <= 0 ? 0 : Math.max(0, Math.round(normal(rand, n * 0.64, Math.sqrt(n) * 0.35)))));
    const recYds = tgt.map((n, idx) => {
      const priorY = players[idx]?.recYds ?? 0;
      const priorC = players[idx]?.receptions ?? 0;
      if (n <= 0 || priorY <= 0 || priorC <= 0) return 0;
      const ypt = clamp((priorY / Math.max(priorC / 0.64, 1)) * defense, 5, 14);
      return Math.max(0, Math.round(n * normal(rand, ypt, 1.1)));
    });
    const ptd = shareDraw(passTd, live((p) => (p.pos === "QB" ? Math.max(p.passTd, 0.01) : 0)), rand);
    const rtd = shareDraw(rushTd, live((p) => p.rushTd), rand);
    const ctd = shareDraw(passTd, live((p) => (p.pos === "QB" ? 0 : p.recTd)), rand);
    const bags = [attA, carA, tgtA, passA, rushA, recA, catchA, ptdA, rtdA, ctdA];
    const written = [att, car, tgt, passYds, rushYds, recYds, catches, ptd, rtd, ctd];
    for (let c = 0; c < bags.length; c++) {
      const col = written[c] ?? [];
      const bag = bags[c] ?? [];
      for (let p = 0; p < players.length; p++) {
        const row = bag[p];
        if (row) row[i] = col[p] ?? 0;
      }
    }
  };

  for (let i = 0; i < n; i++) {
    const hOut = home.players.map((p) => isOut(p, rand));
    const aOut = away.players.map((p) => isOut(p, rand));
    const hOff = home.offEpa - home.players.reduce((s, p, idx) => s + (hOut[idx] ? p.off : 0), 0);
    const aOff = away.offEpa - away.players.reduce((s, p, idx) => s + (aOut[idx] ? p.off : 0), 0);
    const hExp = expectedPoints(hOff, away.defEpa, homeField ? HCA : 0);
    const aExp = expectedPoints(aOff, home.defEpa, 0);
    const hRun = scoreSide(rand, scaleForEpp(hExp / MEAN_DRIVES), i === 0);
    const aRun = scoreSide(rand, scaleForEpp(aExp / MEAN_DRIVES), i === 0);
    let hp = hRun.pts;
    let ap = aRun.pts;
    if (hp === ap) {
      const recvHome = rand() < 0.5;
      const firstScale = recvHome ? scaleForEpp(hExp / MEAN_DRIVES) : scaleForEpp(aExp / MEAN_DRIVES);
      const secondScale = recvHome ? scaleForEpp(aExp / MEAN_DRIVES) : scaleForEpp(hExp / MEAN_DRIVES);
      const first = drivePoints(rand, firstScale);
      const second = first >= 6 ? 0 : drivePoints(rand, secondScale);
      if (recvHome) {
        hp += first;
        ap += second;
      } else {
        ap += first;
        hp += second;
      }
      if (hp === ap) {
        if (rand() < 0.46) hp += 3;
        else if (rand() < 0.92) ap += 3;
      }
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
    fill(home.players, hOut, hp, ap, away.defEpa, i, hAtt, hCar, hTgt, hPass, hRush, hRec, hCatch, hPtd, hRtd, hCtd);
    fill(away.players, aOut, ap, hp, home.defEpa, i, aAtt, aCar, aTgt, aPass, aRush, aRec, aCatch, aPtd, aRtd, aCtd);

    if (i === 0) {
      const len = Math.max(hRun.path.length, aRun.path.length);
      for (let d = 0; d < len; d++) {
        sampleQuarters.push({
          q: `D${d + 1}`,
          home: hRun.path[Math.min(d, Math.max(0, hRun.path.length - 1))] ?? hp,
          away: aRun.path[Math.min(d, Math.max(0, aRun.path.length - 1))] ?? ap,
        });
      }
    }
  }

  const project = (
    players: PlayerInput[],
    attA: Float64Array[],
    carA: Float64Array[],
    tgtA: Float64Array[],
    passA: Float64Array[],
    rushA: Float64Array[],
    recA: Float64Array[],
    catchA: Float64Array[],
    ptdA: Float64Array[],
    rtdA: Float64Array[],
    ctdA: Float64Array[],
  ): PlayerProjection[] =>
    players.map((p, idx) => {
      const stats: StatLine[] = [];
      if (p.pos === "QB") {
        stats.push(stat("ATT", attA[idx] ?? new Float64Array(), n));
        stats.push(stat("PASS", passA[idx] ?? new Float64Array(), n));
        stats.push(stat("P TD", ptdA[idx] ?? new Float64Array(), n));
        stats.push(stat("RUSH", rushA[idx] ?? new Float64Array(), n));
      } else if (p.pos === "RB") {
        stats.push(stat("CAR", carA[idx] ?? new Float64Array(), n));
        stats.push(stat("RUSH", rushA[idx] ?? new Float64Array(), n));
        stats.push(stat("TGT", tgtA[idx] ?? new Float64Array(), n));
        stats.push(stat("REC", catchA[idx] ?? new Float64Array(), n));
      } else {
        stats.push(stat("TGT", tgtA[idx] ?? new Float64Array(), n));
        stats.push(stat("YDS", recA[idx] ?? new Float64Array(), n));
        stats.push(stat("REC", catchA[idx] ?? new Float64Array(), n));
        stats.push(stat("TD", ctdA[idx] ?? new Float64Array(), n));
      }
      return { name: p.name, pos: p.pos, stats, note: roleNote(players, idx) };
    });

  const homeSorted = Array.from(homeScores).sort((a, b) => a - b);
  const awaySorted = Array.from(awayScores).sort((a, b) => a - b);
  const margins = Array.from(homeScores, (h, i) => h - (awayScores[i] ?? 0));
  const totals = Array.from(homeScores, (h, i) => h + (awayScores[i] ?? 0));
  const meanHome = homeSorted.reduce((a, b) => a + b, 0) / n;
  const meanAway = awaySorted.reduce((a, b) => a + b, 0) / n;
  const meanMargin = margins.reduce((a, b) => a + b, 0) / n;
  const marginSd = Math.sqrt(margins.reduce((a, b) => a + (b - meanMargin) ** 2, 0) / n);
  const specs: { label: string; test: (x: number) => boolean }[] = [
    { label: `${home.label} by 14+`, test: (x) => x >= 14 },
    { label: `${home.label} by 8–13`, test: (x) => x >= 8 && x <= 13 },
    { label: `${home.label} by 1–7`, test: (x) => x >= 1 && x <= 7 },
    { label: "Tie", test: (x) => x === 0 },
    { label: `${away.label} by 1–7`, test: (x) => x <= -1 && x >= -7 },
    { label: `${away.label} by 8–13`, test: (x) => x <= -8 && x >= -13 },
    { label: `${away.label} by 14+`, test: (x) => x <= -14 },
  ];

  return {
    sport: "nfl",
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
    homePlayers: project(home.players, hAtt, hCar, hTgt, hPass, hRush, hRec, hCatch, hPtd, hRtd, hCtd),
    awayPlayers: project(away.players, aAtt, aCar, aTgt, aPass, aRush, aRec, aCatch, aPtd, aRtd, aCtd),
    marginHist: histogram(margins, -28, 29, 3),
    totalHist: histogram(totals, 17, 71, 3, false),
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
