export type NflMarket = "moneyline" | "spread" | "total";

export type NflTrack = {
  id: string;
  market: NflMarket;
  range: string;
  model: number;
  marketProb: number;
  title: string;
  game: string;
  key: string;
  line: number | null;
  side: "home" | "away" | "over" | "under";
  result: "hit" | "miss" | "push" | null;
};

export function probabilityRange(model: number): string {
  if (model < 0.6) return "50–59%";
  if (model < 0.7) return "60–69%";
  if (model < 0.8) return "70–79%";
  return "80%+";
}

export function gradeNfl(
  row: { market: NflMarket; line: number | null; side: NflTrack["side"] },
  away: number,
  home: number,
): "hit" | "miss" | "push" | null {
  if (!Number.isFinite(away) || !Number.isFinite(home)) return null;
  if (row.market === "moneyline") {
    if (home === away) return "push";
    const homeWon = home > away;
    return (row.side === "home") === homeWon ? "hit" : "miss";
  }
  if (row.market === "spread" && row.line != null) {
    const margin = (row.side === "home" ? home - away : away - home) + row.line;
    if (margin === 0) return "push";
    return margin > 0 ? "hit" : "miss";
  }
  if (row.market === "total" && row.line != null) {
    const total = home + away;
    if (total === row.line) return "push";
    const over = total > row.line;
    return (row.side === "over") === over ? "hit" : "miss";
  }
  return null;
}

export function nflReport(rows: NflTrack[]): { logged: number; settled: number; lines: string[] } {
  const settled = rows.filter((row) => row.result === "hit" || row.result === "miss");
  const lines: string[] = [];
  for (const market of ["moneyline", "spread", "total"] as const) {
    for (const range of ["50–59%", "60–69%", "70–79%", "80%+"]) {
      const bucket = settled.filter((row) => row.market === market && row.range === range);
      if (!bucket.length) continue;
      const hits = bucket.filter((row) => row.result === "hit").length;
      lines.push(`${market} ${range}: ${hits} of ${bucket.length} hit.`);
    }
  }
  return { logged: rows.length, settled: settled.length, lines };
}

export function rangeSettled(rows: NflTrack[], market: NflMarket, model: number): number {
  const range = probabilityRange(model);
  return rows.filter((row) => row.market === market && row.range === range && (row.result === "hit" || row.result === "miss")).length;
}
