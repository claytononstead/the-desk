export type Verdict = "KEEP" | "DROP" | "RECHECK";

export type Setup = {
  leagues: string;
  teams: string;
  markets: string;
  legs: number;
  stakeParlay: number;
  stakeSingle: number;
  bookmakers: string;
  minEdge: number;
  modelWeight: number;
};

export type MatchInput = {
  id: string;
  home: string;
  away: string;
  kickoff: string;
  homeGf: number | null;
  homeGa: number | null;
  homeXg: number | null;
  homeXga: number | null;
  awayGf: number | null;
  awayGa: number | null;
  awayXg: number | null;
  awayXga: number | null;
  oddsHome: number | null;
  oddsDraw: number | null;
  oddsAway: number | null;
  oddsBttsYes: number | null;
  oddsBttsNo: number | null;
  oddsOver: number | null;
  oddsUnder: number | null;
  bookmaker: string;
  source: string;
  pricedAt: string;
  injuries: string;
  lineupKnown: boolean;
  newsChecked: boolean;
  filler: boolean;
};

export type Leg = {
  id: string;
  matchId: string;
  match: string;
  market: string;
  odds: number | null;
  implied: number | null;
  model: number | null;
  marketFair: number | null;
  final: number | null;
  edge: number | null;
  fairPrice: number | null;
  reasons: { level: "drop" | "recheck"; text: string }[];
  verdict: Verdict;
};

export type Analysis = {
  lambdas: { home: number | null; away: number | null; thin: boolean };
  legs: Leg[];
};

export type Slip = {
  legs: Leg[];
  totalOdds: number | null;
  chance: number | null;
  parlayStake: number;
  note: string;
};

export type LogRow = {
  id: string;
  label: string;
  odds: number;
  stake: number;
  kind: "single" | "parlay";
  confirmed: boolean;
  result: "open" | "won" | "lost";
  profit: number | null;
};

export const DEFAULT_SETUP: Setup = {
  leagues: "",
  teams: "all",
  markets: "1X2, BTTS, Over 2.5",
  legs: 3,
  stakeParlay: 25,
  stakeSingle: 50,
  bookmakers: "",
  minEdge: 0.03,
  modelWeight: 0.55,
};

export function emptyMatch(): MatchInput {
  return {
    id: rid(),
    home: "",
    away: "",
    kickoff: "",
    homeGf: null,
    homeGa: null,
    homeXg: null,
    homeXga: null,
    awayGf: null,
    awayGa: null,
    awayXg: null,
    awayXga: null,
    oddsHome: null,
    oddsDraw: null,
    oddsAway: null,
    oddsBttsYes: null,
    oddsBttsNo: null,
    oddsOver: null,
    oddsUnder: null,
    bookmaker: "",
    source: "",
    pricedAt: "",
    injuries: "",
    lineupKnown: false,
    newsChecked: false,
    filler: false,
  };
}

export function rid(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function poisson(k: number, lambda: number): number {
  if (k < 0 || lambda < 0) return 0;
  let p = Math.exp(-lambda);
  for (let i = 1; i <= k; i++) p = (p * lambda) / i;
  return p;
}

export function scoreMatrix(lh: number, la: number, n = 10): number[][] {
  const raw: number[][] = [];
  let sum = 0;
  for (let h = 0; h <= n; h++) {
    const row: number[] = [];
    const ph = poisson(h, lh);
    for (let a = 0; a <= n; a++) {
      const p = ph * poisson(a, la);
      row.push(p);
      sum += p;
    }
    raw.push(row);
  }
  if (sum <= 0) return raw;
  return raw.map((row) => row.map((p) => p / sum));
}

export function marketChances(grid: number[][]): {
  home: number;
  draw: number;
  away: number;
  btts: number;
  over: number;
} {
  let home = 0;
  let draw = 0;
  let away = 0;
  let btts = 0;
  let over = 0;
  for (let h = 0; h < grid.length; h++) {
    const row = grid[h] ?? [];
    for (let a = 0; a < row.length; a++) {
      const p = row[a] ?? 0;
      if (h > a) home += p;
      else if (h === a) draw += p;
      else away += p;
      if (h > 0 && a > 0) btts += p;
      if (h + a >= 3) over += p;
    }
  }
  return { home, draw, away, btts, over };
}

export function devig(odds: (number | null)[]): number[] | null {
  if (odds.some((o) => o == null || !(o > 1))) return null;
  const implied = odds.map((o) => 1 / (o as number));
  const sum = implied.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) return null;
  return implied.map((p) => p / sum);
}

function blend(a: number | null, b: number | null): number | null {
  if (a != null && b != null && a >= 0 && b >= 0) return (a + b) / 2;
  if (a != null && a >= 0) return a;
  if (b != null && b >= 0) return b;
  return null;
}

export function lambdas(m: MatchInput): { home: number | null; away: number | null; thin: boolean } {
  const homeAttack = blend(m.homeGf, m.homeXg);
  const awayConcede = blend(m.awayGa, m.awayXga);
  const awayAttack = blend(m.awayGf, m.awayXg);
  const homeConcede = blend(m.homeGa, m.homeXga);
  const home =
    homeAttack != null && awayConcede != null ? (homeAttack + awayConcede) / 2 : (homeAttack ?? awayConcede);
  const away =
    awayAttack != null && homeConcede != null ? (awayAttack + homeConcede) / 2 : (awayAttack ?? homeConcede);
  const thin = home == null || away == null || homeAttack == null || awayAttack == null;
  return {
    home: home == null ? null : clamp(home, 0.15, 4.5),
    away: away == null ? null : clamp(away, 0.15, 4.5),
    thin,
  };
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function numOrNull(n: number | null): number | null {
  return n != null && Number.isFinite(n) ? n : null;
}

type Draft = {
  market: string;
  odds: number | null;
  model: number | null;
  marketFair: number | null;
  groupComplete: boolean;
};

function finishLeg(m: MatchInput, setup: Setup, d: Draft, thin: boolean): Leg {
  const odds = numOrNull(d.odds);
  const sourced = Boolean(m.source.trim() && m.pricedAt.trim() && odds != null && odds > 1);
  const model = d.model;
  const marketFair = d.marketFair;
  let final: number | null = null;
  if (model != null && marketFair != null) {
    const w = clamp(setup.modelWeight, 0, 1);
    final = w * model + (1 - w) * marketFair;
  } else if (model != null && odds == null) {
    final = model;
  } else if (model != null && marketFair == null) {
    final = null;
  }
  const edge = final != null && odds != null && odds > 1 ? final * odds - 1 : null;
  const fairPrice = final != null && final > 0 ? 1 / final : null;
  const reasons: Leg["reasons"] = [];

  if (odds == null || !(odds > 1)) {
    reasons.push({ level: "drop", text: "Price. No number, so the leg stops. Write price: check." });
  } else if (!m.source.trim() || !m.pricedAt.trim()) {
    reasons.push({ level: "drop", text: "Price. A number with no page or no time is not a price." });
  }
  if (!d.groupComplete) {
    reasons.push({ level: "drop", text: "Margin. The other outcomes in this market are missing, so the vig stays in." });
  }
  if (model != null && marketFair != null && Math.abs(model - marketFair) > 0.08) {
    reasons.push({ level: "recheck", text: "RECHECK. Model and no-vig price disagree by more than 8 points." });
  }
  if (!m.newsChecked) {
    reasons.push({ level: "recheck", text: "News. Injuries and the lineup are not marked as checked." });
  }
  if (m.filler) {
    reasons.push({ level: "drop", text: "Filler. This leg was added to fatten the odds." });
  }
  if (thin || model == null) {
    reasons.push({ level: "recheck", text: "Thin data. Goals or xG are missing, so the chance is not priced." });
  }
  if (edge != null && edge < setup.minEdge) {
    reasons.push({
      level: "drop",
      text: `Edge. ${(edge * 100).toFixed(1)}% is under the ${(setup.minEdge * 100).toFixed(1)}% floor.`,
    });
  }

  const drops = reasons.some((r) => r.level === "drop");
  const rechecks = reasons.some((r) => r.level === "recheck");
  const verdict: Verdict = drops ? "DROP" : rechecks ? "RECHECK" : "KEEP";
  return {
    id: `${m.id}:${d.market}`,
    matchId: m.id,
    match: `${m.home || "Home"} v ${m.away || "Away"}`,
    market: d.market,
    odds,
    implied: odds != null && odds > 1 ? 1 / odds : null,
    model,
    marketFair,
    final: verdict === "DROP" && (odds == null || model == null) ? final : final,
    edge,
    fairPrice,
    reasons,
    verdict,
  };
}

export function analyze(setup: Setup, match: MatchInput): Analysis {
  const lam = lambdas(match);
  const grid = lam.home != null && lam.away != null ? scoreMatrix(lam.home, lam.away) : null;
  const chances = grid ? marketChances(grid) : null;
  const fair1 = devig([match.oddsHome, match.oddsDraw, match.oddsAway]);
  const fairB = devig([match.oddsBttsYes, match.oddsBttsNo]);
  const fairT = devig([match.oddsOver, match.oddsUnder]);

  const drafts: Draft[] = [
    {
      market: `${match.home || "Home"} to win`,
      odds: match.oddsHome,
      model: chances?.home ?? null,
      marketFair: fair1?.[0] ?? null,
      groupComplete: fair1 != null,
    },
    {
      market: "Draw",
      odds: match.oddsDraw,
      model: chances?.draw ?? null,
      marketFair: fair1?.[1] ?? null,
      groupComplete: fair1 != null,
    },
    {
      market: `${match.away || "Away"} to win`,
      odds: match.oddsAway,
      model: chances?.away ?? null,
      marketFair: fair1?.[2] ?? null,
      groupComplete: fair1 != null,
    },
    {
      market: "Both teams to score",
      odds: match.oddsBttsYes,
      model: chances?.btts ?? null,
      marketFair: fairB?.[0] ?? null,
      groupComplete: fairB != null,
    },
    {
      market: "BTTS no",
      odds: match.oddsBttsNo,
      model: chances ? 1 - chances.btts : null,
      marketFair: fairB?.[1] ?? null,
      groupComplete: fairB != null,
    },
    {
      market: "Over 2.5",
      odds: match.oddsOver,
      model: chances?.over ?? null,
      marketFair: fairT?.[0] ?? null,
      groupComplete: fairT != null,
    },
    {
      market: "Under 2.5",
      odds: match.oddsUnder,
      model: chances ? 1 - chances.over : null,
      marketFair: fairT?.[1] ?? null,
      groupComplete: fairT != null,
    },
  ];

  const wanted = setup.markets.toLowerCase();
  const legs = drafts
    .filter((d) => {
      if (!wanted.trim()) return true;
      const name = d.market.toLowerCase();
      if (wanted.includes("1x2") && (name.includes("to win") || name === "draw")) return true;
      if (wanted.includes("btts") && name.includes("btts") || (wanted.includes("btts") && name.includes("both teams")))
        return true;
      if ((wanted.includes("over") || wanted.includes("2.5")) && (name.includes("over") || name.includes("under")))
        return true;
      return false;
    })
    .map((d) => finishLeg(match, setup, d, lam.thin));

  return { lambdas: lam, legs };
}

export function buildSlip(legs: Leg[], setup: Setup): Slip {
  const keep = legs
    .filter((l) => l.verdict === "KEEP" && l.odds != null && l.final != null)
    .sort((a, b) => (b.edge ?? 0) - (a.edge ?? 0));
  const size = Math.max(1, Math.round(setup.legs) || 1);
  const picked = keep.slice(0, size);
  if (picked.length === 0) {
    return {
      legs: [],
      totalOdds: null,
      chance: null,
      parlayStake: setup.stakeParlay,
      note: "Nothing survived. The slip stays empty. A filler leg does not go in to make the odds longer.",
    };
  }
  const totalOdds = picked.reduce((p, l) => p * (l.odds as number), 1);
  const chance = picked.reduce((p, l) => p * (l.final as number), 1);
  const short = picked.length < size;
  return {
    legs: picked,
    totalOdds,
    chance,
    parlayStake: setup.stakeParlay,
    note: short
      ? `Only ${picked.length} leg${picked.length === 1 ? "" : "s"} cleared the checks. The slip is shorter on purpose.`
      : "Re-check every price at the book before you stake anything. This desk does not place the bet.",
  };
}

export function grade(rows: LogRow[]): { settled: number; staked: number; profit: number; roi: number | null; hit: number | null; note: string } {
  const confirmed = rows.filter((r) => r.confirmed && r.result !== "open");
  const staked = confirmed.reduce((s, r) => s + r.stake, 0);
  const profit = confirmed.reduce((s, r) => s + (r.profit ?? 0), 0);
  const wins = confirmed.filter((r) => r.result === "won").length;
  const roi = staked > 0 ? profit / staked : null;
  const hit = confirmed.length ? wins / confirmed.length : null;
  const note =
    confirmed.length < 30
      ? "Too few legs. A short log cannot prove the chances were honest."
      : "Sample is large enough to read without flinching. Still not a promise.";
  return { settled: confirmed.length, staked, profit, roi, hit, note };
}

export function settle(odds: number, stake: number, won: boolean): number {
  const raw = won ? odds * stake - stake : -stake;
  return Math.round(raw * 100) / 100;
}

export function edgeOf(finalProb: number, odds: number): number {
  return finalProb * odds - 1;
}
