import type { RecentGame, SlateSport } from "./build";

const SCORING_BASELINE: Record<SlateSport, number> = {
  nba: 114,
  nfl: 22,
  nhl: 3,
};

export function scoreShift(sport: SlateSport, recent: RecentGame[]): { off: number; def: number } {
  const rows = recent.slice(0, 10).flatMap((game) => {
    const match = game.score.match(/(\d+)\s*-\s*(\d+)/);
    if (!match) return [];
    return [{ pf: Number(match[1]), pa: Number(match[2]) }];
  });
  if (rows.length < 5) return { off: 0, def: 0 };
  const pf = rows.reduce((sum, row) => sum + row.pf, 0) / rows.length;
  const pa = rows.reduce((sum, row) => sum + row.pa, 0) / rows.length;
  const baseline = SCORING_BASELINE[sport];
  return {
    off: Math.max(-3, Math.min(3, (pf - baseline) * 0.25)),
    def: Math.max(-3, Math.min(3, (pa - baseline) * 0.25)),
  };
}

export function tipDay(status: string, now = new Date()): string | null {
  const match = status.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/);
  if (!match) return null;
  const month = Number(match[1]);
  const day = Number(match[2]);
  const explicitYear = match[3] ? Number(match[3]) : null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const todayParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(now);
  const today = Object.fromEntries(todayParts.map((part) => [part.type, part.value]));
  const todayYear = Number(today.year);
  const todayDate = Date.UTC(todayYear, Number(today.month) - 1, Number(today.day));
  const firstYear = explicitYear ?? todayYear;
  const lastYear = explicitYear ?? todayYear + 8;

  for (let year = firstYear; year <= lastYear; year += 1) {
    const candidate = new Date(Date.UTC(year, month - 1, day));
    if (candidate.getUTCFullYear() !== year || candidate.getUTCMonth() !== month - 1 || candidate.getUTCDate() !== day) {
      if (explicitYear) return null;
      continue;
    }
    if (explicitYear || candidate.getTime() >= todayDate) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return null;
}
