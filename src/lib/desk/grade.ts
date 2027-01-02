export type OpenBet = {
  id: string;
  game: string;
  kind: string;
  line: number | null;
  side: "home" | "away" | null;
  contract: number;
  title: string;
};

export type GradedBet = {
  id: string;
  game: string;
  title: string;
  contract: number;
  hit: boolean;
  result?: "push";
  recommended?: boolean;
};

export function gradeContract(bet: OpenBet, awayScore: number, homeScore: number): boolean | "push" | null {
  if (!Number.isFinite(awayScore) || !Number.isFinite(homeScore)) return null;
  if (bet.kind === "ml" && bet.side === "home") return homeScore === awayScore ? "push" : homeScore > awayScore;
  if (bet.kind === "ml" && bet.side === "away") return homeScore === awayScore ? "push" : awayScore > homeScore;
  if (bet.kind === "spread" && bet.side === "home" && bet.line != null) {
    const margin = homeScore - awayScore + bet.line;
    return margin === 0 ? null : margin > 0;
  }
  if (bet.kind === "spread" && bet.side === "away" && bet.line != null) {
    const margin = awayScore - homeScore + bet.line;
    return margin === 0 ? null : margin > 0;
  }
  if (bet.kind === "over" && bet.line != null) {
    const margin = awayScore + homeScore - bet.line;
    return margin === 0 ? null : margin > 0;
  }
  if (bet.kind === "under" && bet.line != null) {
    const margin = bet.line - (awayScore + homeScore);
    return margin === 0 ? null : margin > 0;
  }
  return null;
}

export function calibration(rows: GradedBet[]): { label: string; n: number; predicted: number; actual: number | null }[] {
  const bands = [
    [0.5, 0.6, "50–59%"],
    [0.6, 0.7, "60–69%"],
    [0.7, 0.8, "70–79%"],
    [0.8, 0.96, "80%+"],
  ] as const;
  return bands.map(([lo, hi, label]) => {
    const bucket = rows.filter((row) => row.result !== "push" && row.contract >= lo && row.contract < hi);
    const hits = bucket.filter((row) => row.hit).length;
    const predicted = bucket.length ? bucket.reduce((sum, row) => sum + row.contract, 0) / bucket.length : 0;
    return { label, n: bucket.length, predicted, actual: bucket.length ? hits / bucket.length : null };
  });
}
