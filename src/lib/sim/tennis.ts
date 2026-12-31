import { mulberry32, type Rng } from "./rng.ts";

export type TennisTour = "atp" | "wta";

export type TennisSim = {
  n: number;
  win: number;
  straight: number;
  sets: string;
  gamesFor: number;
  gamesAgainst: number;
  serve: number;
  set1: number;
  spread: number;
};

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function servePoint(ownPoints: number, oppPoints: number, tour: TennisTour): number {
  const base = tour === "atp" ? 0.645 : 0.575;
  const span = tour === "atp" ? 0.04 : 0.035;
  const edge = Math.tanh(Math.log(ownPoints / oppPoints) / 2) * span;
  return clamp(base + edge, 0.5, 0.78);
}

function pointWon(rand: Rng, serverIsA: boolean, serveA: number, serveB: number): boolean {
  return rand() < (serverIsA ? serveA : 1 - serveB);
}

function winGame(rand: Rng, serverIsA: boolean, serveA: number, serveB: number): boolean {
  let a = 0;
  let b = 0;
  while (a < 4 && b < 4) {
    if (pointWon(rand, serverIsA, serveA, serveB)) a += 1;
    else b += 1;
  }
  while (Math.abs(a - b) < 2) {
    if (pointWon(rand, serverIsA, serveA, serveB)) a += 1;
    else b += 1;
  }
  return a > b;
}

function tiebreakServer(index: number, starterIsA: boolean): boolean {
  if (index === 0) return starterIsA;
  const block = Math.floor((index - 1) / 2);
  return block % 2 === 0 ? !starterIsA : starterIsA;
}

function winTiebreak(rand: Rng, starterIsA: boolean, serveA: number, serveB: number): boolean {
  let a = 0;
  let b = 0;
  let i = 0;
  while ((a < 7 && b < 7) || Math.abs(a - b) < 2) {
    if (pointWon(rand, tiebreakServer(i, starterIsA), serveA, serveB)) a += 1;
    else b += 1;
    i += 1;
    if (i > 80) break;
  }
  return a > b;
}

function winSet(rand: Rng, aServesFirst: boolean, serveA: number, serveB: number): { a: boolean; gamesA: number; gamesB: number; nextServeA: boolean } {
  let gamesA = 0;
  let gamesB = 0;
  let serveANow = aServesFirst;
  while (true) {
    const played = gamesA + gamesB;
    if (played === 12) {
      const aWins = winTiebreak(rand, serveANow, serveA, serveB);
      if (aWins) gamesA += 1;
      else gamesB += 1;
      return { a: aWins, gamesA, gamesB, nextServeA: !serveANow };
    }
    if (winGame(rand, serveANow, serveA, serveB)) gamesA += 1;
    else gamesB += 1;
    serveANow = !serveANow;
    if ((gamesA >= 6 || gamesB >= 6) && Math.abs(gamesA - gamesB) >= 2) {
      return { a: gamesA > gamesB, gamesA, gamesB, nextServeA: serveANow };
    }
  }
}

export function simulateTennis(opts: {
  ownPoints?: number;
  oppPoints?: number;
  tour: TennisTour;
  n?: number;
  seed?: number;
  bestOf?: 3 | 5;
  serveA?: number;
  serveB?: number;
}): TennisSim {
  const n = opts.n ?? 2000;
  const bestOf = opts.bestOf ?? 3;
  const need = bestOf === 5 ? 3 : 2;
  const serveA = opts.serveA ?? servePoint(opts.ownPoints ?? 1, opts.oppPoints ?? 1, opts.tour);
  const serveB = opts.serveB ?? servePoint(opts.oppPoints ?? 1, opts.ownPoints ?? 1, opts.tour);
  const rand = mulberry32(opts.seed ?? 20261228);
  let wins = 0;
  let straight = 0;
  let gamesFor = 0;
  let gamesAgainst = 0;
  let set1 = 0;
  const scores = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    let setsA = 0;
    let setsB = 0;
    let gA = 0;
    let gB = 0;
    let serveANow = rand() < 0.5;
    let first = true;
    while (setsA < need && setsB < need) {
      const set = winSet(rand, serveANow, serveA, serveB);
      if (first && set.a) set1 += 1;
      first = false;
      gA += set.gamesA;
      gB += set.gamesB;
      if (set.a) setsA += 1;
      else setsB += 1;
      serveANow = set.nextServeA;
    }
    if (setsA > setsB) wins += 1;
    if (setsA === need && setsB === 0) straight += 1;
    gamesFor += gA;
    gamesAgainst += gB;
    const key = `${setsA}-${setsB}`;
    scores.set(key, (scores.get(key) ?? 0) + 1);
  }
  let sets = "2-1";
  let best = -1;
  for (const [key, count] of scores) {
    if (count > best) {
      best = count;
      sets = key;
    }
  }
  return {
    n,
    win: wins / n,
    straight: straight / n,
    sets,
    gamesFor: gamesFor / n,
    gamesAgainst: gamesAgainst / n,
    serve: serveA,
    set1: set1 / n,
    spread: (gamesFor - gamesAgainst) / n,
  };
}
