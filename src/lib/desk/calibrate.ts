export type SettledCall = {
  sport: string;
  market: string;
  model: number;
  hit: boolean;
};

const MIN_SAMPLE = 40;

function band(model: number): string {
  if (model < 0.6) return "50–59%";
  if (model < 0.7) return "60–69%";
  if (model < 0.8) return "70–79%";
  if (model < 0.9) return "80–89%";
  return "90%+";
}

/** Move a probability only by the settled gap for that sport and market. Never pull it toward 50% by a fixed amount. */
export function calibrate(
  model: number,
  sport: string,
  market: string,
  rows: SettledCall[],
): { probability: number; note: string } {
  const bucket = rows.filter((row) => row.sport === sport && row.market === market && band(row.model) === band(model));
  if (bucket.length < MIN_SAMPLE) {
    return {
      probability: model,
      note: `${sport.toUpperCase()} ${market}, ${band(model)}: ${bucket.length} settled. Not enough to adjust. The sim number is left alone.`,
    };
  }
  const predicted = bucket.reduce((sum, row) => sum + row.model, 0) / bucket.length;
  const actual = bucket.filter((row) => row.hit).length / bucket.length;
  const adjusted = Math.min(0.97, Math.max(0.03, model + (actual - predicted)));
  return {
    probability: adjusted,
    note: `${sport.toUpperCase()} ${market}, ${band(model)}: said ${Math.round(predicted * 100)}%, hit ${Math.round(actual * 100)}% on ${bucket.length}. Moved by that gap, not toward 50%.`,
  };
}
