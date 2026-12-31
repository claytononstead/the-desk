type Json = Record<string, unknown>;

export type LogRow = { pts: number; reb: number; ast: number; opp: string };
export type BoxLine = { name: string; pts: number; reb: number; ast: number };

async function getJson(url: string): Promise<Json | null> {
  try {
    const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return (await res.json()) as Json;
  } catch {
    return null;
  }
}

function num(value: string | undefined): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export async function recentLog(id: string): Promise<LogRow[]> {
  if (!id) return [];
  const data = await getJson(`https://site.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${id}/gamelog`);
  const seasons = Array.isArray(data?.seasonTypes) ? (data.seasonTypes as Json[]) : [];
  const regular = seasons.find((row) => /regular/i.test(String(row.displayName ?? ""))) ?? seasons[0];
  const categories = Array.isArray(regular?.categories) ? (regular.categories as Json[]) : [];
  const events = Array.isArray(categories[0]?.events) ? (categories[0].events as Json[]) : [];
  const eventsById = (data?.events ?? {}) as Record<string, Json>;
  return events.slice(0, 15).map((row) => {
    const stats = Array.isArray(row.stats) ? (row.stats as string[]) : [];
    const event = eventsById[String(row.eventId ?? "")];
    const opponent = event?.opponent as Json | undefined;
    return { pts: num(stats[13]), reb: num(stats[7]), ast: num(stats[8]), opp: String(opponent?.abbreviation ?? "") };
  });
}

export async function boxLines(eventId: string): Promise<BoxLine[]> {
  if (!eventId) return [];
  const data = await getJson(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${eventId}`);
  const sides = Array.isArray((data?.boxscore as Json | undefined)?.players) ? (((data?.boxscore as Json).players as Json[]) ?? []) : [];
  const out: BoxLine[] = [];
  for (const side of sides) {
    const stats = Array.isArray(side.statistics) ? (side.statistics as Json[]) : [];
    const names = Array.isArray(stats[0]?.names) ? (stats[0].names as string[]) : [];
    const pts = names.indexOf("PTS");
    const reb = names.indexOf("REB");
    const ast = names.indexOf("AST");
    const athletes = Array.isArray(stats[0]?.athletes) ? (stats[0].athletes as Json[]) : [];
    for (const row of athletes) {
      const athlete = row.athlete as Json | undefined;
      const line = Array.isArray(row.stats) ? (row.stats as string[]) : [];
      const name = String(athlete?.displayName ?? "");
      if (!name) continue;
      out.push({ name, pts: num(line[pts]), reb: num(line[reb]), ast: num(line[ast]) });
    }
  }
  return out;
}
