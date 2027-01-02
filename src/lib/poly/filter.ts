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

/** Explain why a candidate is not eligible, so the watch list is actionable. */
export function recommendationBlockReason(row: Candidate): string | null {
  if (!row.newsOk) return "Injury information could not be verified.";
  if (row.reportOpen) return "An important rostered player has an unresolved injury designation.";
  if (row.prop && (row.questionableProp || row.blowoutProp)) return "Prop has unresolved player or blowout risk.";
  if (row.combo) return "Combined markets are not eligible for single-market recommendations.";
  if (row.market === "spread") return "Spread recommendations are disabled pending validation.";
  if (row.sport === "cbb" && row.market === "ml") return "College moneylines use an unvalidated record-based model.";
  const edge = row.model - row.ask;
  if (row.market === "ml" && edge < 0.05) return "Moneyline edge is below the 5¢ minimum.";
  if (row.market === "ml" && edge > 0.10) return "Moneyline model/market disagreement exceeds the 10¢ safety limit.";
  if (row.market !== "ml" && edge < 0.05) return "Edge is below the 5¢ minimum.";
  // Large model/market gaps are often data, injury, or model-specification
  // errors. Keep them visible for review rather than treating them as value.
  if (row.market !== "ml" && edge > 0.12) return "Model/market disagreement exceeds the 12¢ safety limit; research only until independently validated.";
  return null;
}

/** A bet must clear data, injury, market-type, and conservative edge safeguards. */
export function confidentPlay(row: Candidate): Play | null {
  if (recommendationBlockReason(row)) return null;
  const edge = row.model - row.ask;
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
