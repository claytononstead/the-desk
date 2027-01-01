type Json = Record<string, unknown>;

export type LogRow = {
  pts: number;
  reb: number;
  ast: number;
  minutes: number;
  opp: string;
};

export type BoxLine = {
  name: string;
  pts: number;
  reb: number;
  ast: number;
};

async function getJson(url: string): Promise<Json | null> {
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    return (await res.json()) as Json;
  } catch {
    return null;
  }
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function minutes(value: unknown): number {
  if (typeof value !== "string") return num(value);
  if (value.includes(":")) {
    const [m, s] = value.split(":").map(Number);
    return Number.isFinite(m) && Number.isFinite(s) ? m + s / 60 : 0;
  }
  return num(value);
}

function statIndex(labels: string[], names: string[]): number {
  return labels.findIndex((label) =>
    names.includes(label.toLowerCase().replace(/[^a-z0-9]/g, "")),
  );
}

export async function recentLog(id: string): Promise<LogRow[]> {
  if (!id) return [];

  const data = await getJson(
    `https://site.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${id}/gamelog`,
  );

  if (!data) return [];

  const labels = (Array.isArray(data.labels)
    ? data.labels
    : Array.isArray(data.names)
      ? data.names
      : []) as string[];

  const minIndex = statIndex(labels, ["min", "minutes"]);
  const rebIndex = statIndex(labels, ["reb", "totalrebounds"]);
  const astIndex = statIndex(labels, ["ast", "assists"]);
  const ptsIndex = statIndex(labels, ["pts", "points"]);

  if ([minIndex, rebIndex, astIndex, ptsIndex].some((index) => index < 0)) {
    return [];
  }

  const seasons = Array.isArray(data.seasonTypes)
    ? (data.seasonTypes as Json[])
    : [];

  const regular =
    seasons.find((row) => /regular/i.test(String(row.displayName ?? ""))) ??
    seasons[0];

  const categories = Array.isArray(regular?.categories)
    ? (regular.categories as Json[])
    : [];

  const eventsById = (data.events ?? {}) as Record<string, Json>;
  const rows = new Map<string, LogRow & { date: string }>();

  for (const category of categories) {
    const events = Array.isArray(category.events)
      ? (category.events as Json[])
      : [];

    for (const row of events) {
      const eventId = String(row.eventId ?? "");
      if (!eventId || rows.has(eventId)) continue;

      const stats = Array.isArray(row.stats) ? row.stats : [];
      const event = eventsById[eventId];
      const opponent = event?.opponent as Json | undefined;

      rows.set(eventId, {
        pts: num(stats[ptsIndex]),
        reb: num(stats[rebIndex]),
        ast: num(stats[astIndex]),
        minutes: minutes(stats[minIndex]),
        opp: String(opponent?.abbreviation ?? ""),
        date: String(event?.gameDate ?? ""),
      });
    }
  }

  return [...rows.values()]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 15)
    .map(({ date: _date, ...row }) => row);
}

export async function boxLines(eventId: string): Promise<BoxLine[]> {
  if (!eventId) return [];

  const data = await getJson(
    `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${eventId}`,
  );

  const boxscore = data?.boxscore as Json | undefined;
  const sides = Array.isArray(boxscore?.players)
    ? (boxscore.players as Json[])
    : [];

  const out: BoxLine[] = [];

  for (const side of sides) {
    const stats = Array.isArray(side.statistics)
      ? (side.statistics as Json[])
      : [];

const names = Array.isArray(stats[0]?.labels)
  ? (stats[0].labels as string[])
  : Array.isArray(stats[0]?.names)
    ? (stats[0].names as string[])
    : [];

    const pts = names.indexOf("PTS");
    const reb = names.indexOf("REB");
    const ast = names.indexOf("AST");

    const athletes = Array.isArray(stats[0]?.athletes)
      ? (stats[0].athletes as Json[])
      : [];

    for (const row of athletes) {
      const athlete = row.athlete as Json | undefined;
      const line = Array.isArray(row.stats) ? row.stats : [];
      const name = String(athlete?.displayName ?? "");

      if (!name) continue;

      out.push({
        name,
        pts: num(line[pts]),
        reb: num(line[reb]),
        ast: num(line[ast]),
      });
    }
  }

  return out;
}
