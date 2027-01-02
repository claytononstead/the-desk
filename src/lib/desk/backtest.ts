import { calibrate, type SettledCall } from "./calibrate.ts";

export type BacktestCall = {
  id: string;
  sport: string;
  market: string;
  eventStart: string;
  predictionAt: string;
  settledAt?: string | null;
  rawModelProbability: number;
  marketPrice: number;
  marketMid?: number | null;
  result: "hit" | "miss" | "push" | null;
  recommended: boolean;
  closingMid?: number | null;
};

export type WalkForwardRow = {
  sport: string;
  market: string;
  samples: number;
  rawBrier: number | null;
  calibratedBrier: number | null;
  marketBrier: number | null;
  recommendedRoi: number | null;
  averageClvCents: number | null;
  calibrationSamples: number;
};

/**
 * Strict chronological replay. A prediction can only use outcomes from events
 * that had settled before the next prediction was recorded. Pushes are excluded from probability scoring and ROI.
 * This is a replay of captured records, not a substitute for missing old odds.
 */
export function walkForwardBacktest(calls: BacktestCall[]): WalkForwardRow[] {
  const ordered = calls
    .filter((row) =>
      Number.isFinite(Date.parse(row.eventStart)) &&
      Number.isFinite(Date.parse(row.predictionAt)) &&
      Number.isFinite(row.rawModelProbability) &&
      row.rawModelProbability >= 0 &&
      row.rawModelProbability <= 1 &&
      Number.isFinite(row.marketPrice) &&
      row.marketPrice > 0 &&
      row.marketPrice < 1,
    )
    .slice()
    .sort((a, b) => Date.parse(a.predictionAt) - Date.parse(b.predictionAt) || a.id.localeCompare(b.id));

  const groups = new Map<string, {
    raw: number[];
    calibrated: number[];
    market: number[];
    roi: number[];
    clv: number[];
    calibrationSamples: number[];
  }>();

  const history: (SettledCall & { sport: string; market: string; settledAt: number })[] = [];
  for (const call of ordered) {
    const predictionAt = Date.parse(call.predictionAt);
    const key = `${call.sport}:${call.market}`;
    const group = groups.get(key) ?? { raw: [], calibrated: [], market: [], roi: [], clv: [], calibrationSamples: [] };
    const prior = history.filter((row) => row.settledAt <= predictionAt);
    const adjusted = calibrate(
      call.rawModelProbability,
      call.sport,
      call.market,
      prior,
    ).probability;

    if (call.result === "hit" || call.result === "miss") {
      const actual = call.result === "hit" ? 1 : 0;
      group.raw.push((call.rawModelProbability - actual) ** 2);
      group.calibrated.push((adjusted - actual) ** 2);
      group.market.push(((call.marketMid ?? call.marketPrice) - actual) ** 2);
      if (call.recommended) {
        group.roi.push(call.result === "hit"
          ? (1 - call.marketPrice) / call.marketPrice
          : -1);
      }
      if (call.marketMid != null && Number.isFinite(call.marketMid) && Number.isFinite(call.closingMid) && call.closingMid != null) {
        group.clv.push((call.closingMid - call.marketMid) * 100);
      }
      group.calibrationSamples.push(prior.filter((row) =>
        row.sport === call.sport &&
        row.market === call.market &&
        Math.floor(row.model * 10) === Math.floor(call.rawModelProbability * 10),
      ).length);
    }

    // Add this outcome only after scoring the current prediction.
    const settledAt = call.settledAt ? Date.parse(call.settledAt) : Number.NaN;
    if ((call.result === "hit" || call.result === "miss") && Number.isFinite(settledAt)) {
      history.push({
        sport: call.sport,
        market: call.market,
        model: call.rawModelProbability,
        hit: call.result === "hit",
        settledAt,
      });
    }
    groups.set(key, group);
  }

  return [...groups.entries()].map(([key, group]) => {
    const [sport, market] = key.split(":");
    const avg = (values: number[]) =>
      values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    return {
      sport: sport ?? "",
      market: market ?? "",
      samples: group.raw.length,
      rawBrier: avg(group.raw),
      calibratedBrier: avg(group.calibrated),
      marketBrier: avg(group.market),
      recommendedRoi: avg(group.roi),
      averageClvCents: avg(group.clv),
      calibrationSamples: group.calibrationSamples.length
        ? Math.max(...group.calibrationSamples)
        : 0,
    };
  }).sort((a, b) => a.sport.localeCompare(b.sport) || a.market.localeCompare(b.market));
}
