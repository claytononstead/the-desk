export type RankedBet = {
  id: string;
  sport: string;
  title: string;
  ev: number;
  confidence: number;
  quality: number;
  reliability: number;
  score: number;
  note: string;
  price: string;
  profitPer100: number;
  support: string;
  risk: string;
  win: number | null;
  cover: number | null;
  raw: number;
  sims: number;
  method: string;
  take?: boolean;
};

export type RankInput = {
  id: string;
  sport: string;
  title: string;
  ev: number;
  confidence: number;
  quality: number;
  reliability: number;
  note: string;
  price: string;
  profitPer100: number;
  support: string;
  risk: string;
  win: number | null;
  cover: number | null;
  raw: number;
  sims: number;
  method: string;
  take?: boolean;
};

const SPORTS = [
  { id: "nba", label: "NBA" },
  { id: "nfl", label: "NFL" },
  { id: "nhl", label: "NHL" },
  { id: "cbb", label: "College basketball" },
  { id: "tennis", label: "Tennis" },
] as const;

export type SportBest = {
  sport: string;
  label: string;
  bet: RankedBet | null;
  reason: string;
};

function gameOf(title: string): string {
  const bits = title.split(" · ");
  return (bits.length > 1 ? bits[bits.length - 1] : title).toLowerCase().replace(/\s+/g, "");
}

/** One best ticket per sport, ranked by expected profit per $100. One bet per game. */
export function bestBySport(rows: RankInput[]): SportBest[] {
  const ranked = rows
    .filter((row) => {
      if (row.take === false || row.price === "no price" || row.confidence <= 0.5 || row.confidence >= 0.92) return false;
      const floor = row.sport === "tennis" ? 0.04 : 0.05;
      return row.ev >= floor && row.ev <= 0.18;
    })
    .map((row) => ({ ...row, score: row.profitPer100 * row.reliability }))
    .sort((a, b) => b.score - a.score || b.profitPer100 - a.profitPer100);
  const seen = new Set<string>();
  return SPORTS.map((sport) => {
    const bet = ranked.find((row) => {
      if (row.sport !== sport.id) return false;
      const game = `${row.sport}:${gameOf(row.title)}`;
      if (seen.has(game)) return false;
      seen.add(game);
      return true;
    });
    return { sport: sport.id, label: sport.label, bet: bet ?? null, reason: "" };
  });
}

function rankRows(rows: RankInput[], sport: string | null): RankedBet[] {
  const seen = new Set<string>();
  return rows
    .filter((row) => (sport == null || row.sport === sport) && row.price !== "no price")
    .map((row) => ({
  ...row,
  score: row.profitPer100 * row.reliability,
  take: row.take !== false,
}))
    .sort((a, b) => Number(b.take) - Number(a.take) || b.score - a.score || b.profitPer100 - a.profitPer100)
    .filter((row) => {
      const game = `${row.sport}:${gameOf(row.title)}`;
      if (seen.has(game)) return false;
      seen.add(game);
      return true;
    });
}

/** Top tickets for one sport. Bets rank ahead of passes. One per game. */
export function topForSport(rows: RankInput[], sport: string, n = 3): RankedBet[] {
  return rankRows(rows, sport).slice(0, n);
}

/** Best bets of the day across sports. Passes are left out. */
export function topOverall(rows: RankInput[], n = 3): RankedBet[] {
  return rankRows(rows, null)
    .filter((row) => row.take && row.ev >= (row.sport === "tennis" ? 0.04 : 0.05) && row.ev <= 0.18 && row.confidence > 0.5 && row.confidence < 0.92)
    .slice(0, n);
}

export function qualityLabel(quality: number): string {
  if (quality >= 0.75) return "clean report";
  if (quality >= 0.6) return "usable report";
  return "thin report";
}
