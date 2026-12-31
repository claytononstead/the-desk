export type PriceRow = {
  id: string;
  sport: string;
  title: string;
  ask: number;
  model: number;
};

export type PriceAlert = {
  id: string;
  sport: string;
  title: string;
  model: number;
  qualifiedAsk: number;
  peakAsk: number;
  lastAsk: number;
  state: "live" | "pulled" | "back";
};

const MOVE = 0.08;

/** Remember the ask that made a play +EV. Flag a jump. Bring it back when the ask returns. */
export function nextAlerts(saved: PriceAlert[], rows: PriceRow[]): PriceAlert[] {
  const byId = new Map(saved.map((row) => [row.id, { ...row }]));
  for (const row of rows) {
    if (!(row.ask > 0.05) || !(row.ask < 0.95) || !Number.isFinite(row.model)) continue;
    const ev = row.model - row.ask;
    const prev = byId.get(row.id);
    if (!prev) {
      if (ev < 0.05 || ev > 0.18) continue;
      byId.set(row.id, {
        id: row.id,
        sport: row.sport,
        title: row.title,
        model: row.model,
        qualifiedAsk: row.ask,
        peakAsk: row.ask,
        lastAsk: row.ask,
        state: "live",
      });
      continue;
    }
    prev.lastAsk = row.ask;
    prev.model = row.model;
    prev.peakAsk = Math.max(prev.peakAsk, row.ask);
    prev.title = row.title;
    const ran = row.ask >= prev.qualifiedAsk + MOVE || ev < 0.02;
    const returned = row.ask <= prev.qualifiedAsk + 0.01 && ev >= 0.05;
    if (prev.state === "live" && ran) prev.state = "pulled";
    else if (prev.state === "pulled" && returned) prev.state = "back";
    else if (prev.state === "back" && ran) prev.state = "pulled";
  }
  return [...byId.values()].slice(-40);
}
