export type SportId = "nba" | "nfl" | "cbb";

export type Candidate = {
  id: string;
  sport: SportId;
  title: string;
  ask: number;
  bid: number;
  model: number;
  hours: number | null;
  reportOpen: boolean;
  newsOk: boolean;
  prop: boolean;
  questionableProp: boolean;
  blowoutProp: boolean;
  combo: boolean;
  marquee: boolean;
  haircut: number;
  edgeLine: string;
  support?: string;
  verified: string;
  kill: string;
  win?: number | null;
  cover?: number | null;
  raw?: number;
  sims?: number;
  method?: string;
  game?: string;
  market?: string;
  line?: number | null;
  side?: "home" | "away" | null;
};

export type Play = {
  id: string;
  sport: SportId;
  title: string;
  askCents: number;
  fairCents: number;
  maxBuyCents: number;
  stakePct: number;
  edge: string;
  support: string;
  verified: string;
  kill: string;
  tier: "MAX PLAY" | "STRONG LEAN";
  winCents: number | null;
  coverCents: number | null;
  rawCents: number;
  sims: number;
  method: string;
  game: string;
  market: string;
  line: number | null;
  side: "home" | "away" | null;
};

/** A bet worth taking is +EV first. Model minus the ask, at least 5¢, and not a gap so wide the ratings are behind the market. */
export function confidentPlay(row: Candidate): Play | null {
  if (!row.newsOk) return null;
  if (row.reportOpen) return null;
  if (row.prop && (row.questionableProp || row.blowoutProp)) return null;
  if (row.combo) return null;
  if (row.market === "spread") return null;
  // College moneylines currently use a win-record heuristic, not a validated
  // predictive model. Keep them visible in watch/history, never recommend.
  if (row.sport === "cbb" && row.market === "ml") return null;
  const edge = row.model - row.ask;

// Moneylines need stronger evidence before becoming recommendations.
if (row.market === "ml" && (edge < 0.05 || edge > 0.10)) return null;

// Other eligible markets retain the existing edge limits.
if (row.market !== "ml" && (edge < 0.05 || edge > 0.18)) return null;
  const fairCents = Math.round(row.model * 100);
  const askCents = Math.round(row.ask * 100);
  return {
    id: row.id,
    sport: row.sport,
    title: row.title,
    askCents,
    fairCents,
    maxBuyCents: askCents,
    stakePct: 0,
    edge: row.edgeLine,
    support: row.support || row.edgeLine,
    verified: row.verified,
    kill: row.kill,
    tier: "MAX PLAY",
    winCents: row.win == null ? null : Math.round(row.win * 100),
    coverCents: row.cover == null ? null : Math.round(row.cover * 100),
    rawCents: Math.round((row.raw ?? row.model) * 100),
    sims: row.sims ?? 0,
    method: row.method || row.edgeLine,
    game: row.game || "",
    market: row.market || "",
    line: row.line ?? null,
    side: row.side ?? null,
  };
}
