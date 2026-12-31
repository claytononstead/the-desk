/** Posted football player markets. A game can list any subset. One that is not posted is skipped. */
export const FOOTBALL_MARKETS = [
  "passing yards",
  "rushing yards",
  "receiving yards",
  "receptions",
  "touchdowns",
  "interceptions",
  "attempts",
  "completions",
  "longest reception",
  "scrimmage yards",
  "ppr",
] as const;

export type SplitCall = {
  projection?: number;
  line: number;
  side: "over" | "under";
  odds?: number | null;
  recommended?: boolean;
};

export type SplitScore = {
  statError: number | null;
  betProfit: number | null;
};

/** Absolute stat error, and profit per $100 only when the price was a recommendation. */
export function splitScore(call: SplitCall, actual: number): SplitScore | null {
  if (!Number.isFinite(actual) || !Number.isFinite(call.line) || actual === call.line) return null;
  const statError = typeof call.projection === "number" && Number.isFinite(call.projection) ? Math.abs(actual - call.projection) : null;
  const hit = call.side === "under" ? actual < call.line : actual > call.line;
  const odds = call.odds;
  const betProfit =
    call.recommended && typeof odds === "number"
      ? hit
        ? odds < 0
          ? 10000 / Math.abs(odds)
          : odds
        : -100
      : null;
  return { statError, betProfit };
}

export function summarizeSplits(rows: SplitScore[]): { statN: number; meanAbs: number | null; betN: number; profit: number | null } {
  const stats = rows.map((row) => row.statError).filter((n): n is number => n != null);
  const bets = rows.map((row) => row.betProfit).filter((n): n is number => n != null);
  return {
    statN: stats.length,
    meanAbs: stats.length ? stats.reduce((sum, n) => sum + n, 0) / stats.length : null,
    betN: bets.length,
    profit: bets.length ? bets.reduce((sum, n) => sum + n, 0) / bets.length : null,
  };
}
