
import { saveFeedSnapshot } from "./feed-store";

type EspnTeam = {
  id: string;
  displayName?: string;
  name?: string;
  abbreviation?: string;
};

type RosterSnapshot = {
  sport: "nba" | "nfl";
  source: string;
  refreshedAt: string;
  teams: {
    id: string;
    name: string;
    abbreviation: string;
    roster: unknown[];
  }[];
};

type NbaPlayerStat = {
  id: string;
  name: string;
  team: string;
  position: string;
  games: number;
  ppg: number;
  rpg: number;
  apg: number;
  spg: number;
  bpg: number;
};

type NbaStatsSnapshot = {
  sport: "nba";
  source: string;
  season: string;
  refreshedAt: string;
  totalPlayers: number;
  players: NbaPlayerStat[];
};

const FEEDS = [
  {
    sport: "nba" as const,
    path: "basketball/nba",
    expectedTeams: 30,
    minimumPlayers: 10,
  },
  {
    sport: "nfl" as const,
    path: "football/nfl",
    expectedTeams: 32,
    minimumPlayers: 20,
  },
];

const RETRY_DELAYS_MS = [500, 1_500] as const;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJson(url: string): Promise<any> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(20000),
      });

      if (!response.ok) {
        throw new Error(`ESPN returned ${response.status} for ${url}`);
      }

      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt < RETRY_DELAYS_MS.length) {
        await wait(RETRY_DELAYS_MS[attempt]);
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error("ESPN request failed");
}

async function fetchRoster(
  url: string,
  team: EspnTeam,
  feed: (typeof FEEDS)[number],
): Promise<unknown[]> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      const data = await fetchJson(url);
      const roster = getAthletes(data);

      if (roster.length < feed.minimumPlayers) {
        throw new Error(
          `${team.displayName ?? team.name ?? team.id} has only ${roster.length} roster entries`,
        );
      }

      return roster;
    } catch (error) {
      lastError = error;
      if (attempt < RETRY_DELAYS_MS.length) {
        await wait(RETRY_DELAYS_MS[attempt]);
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error("ESPN roster request failed");
}

function getTeams(data: any): EspnTeam[] {
  const entries = data?.sports?.[0]?.leagues?.[0]?.teams;

  if (!Array.isArray(entries)) {
    throw new Error("ESPN team list has an unexpected format");
  }

  return entries
    .map((entry: any) => entry?.team ?? entry)
    .filter((team: any) => team?.id)
    .map((team: any) => ({
      id: String(team.id),
      displayName: team.displayName,
      name: team.name,
      abbreviation: team.abbreviation,
    }));
}

function getAthletes(data: any): unknown[] {
  if (!Array.isArray(data?.athletes)) {
    throw new Error("ESPN roster has an unexpected format");
  }

  const groupedPlayers = data.athletes.flatMap((group: any) =>
    Array.isArray(group?.items) ? group.items : []
  );

  const directPlayers = data.athletes.filter(
    (athlete: any) => athlete?.id && athlete?.fullName
  );

  const players =
    groupedPlayers.length > 0 ? groupedPlayers : directPlayers;

  if (players.length === 0) {
    throw new Error("ESPN roster contains no players");
  }

  return players;
}

async function refreshLeague(
  feed: (typeof FEEDS)[number],
): Promise<RosterSnapshot> {
  const base = `https://site.api.espn.com/apis/site/v2/sports/${feed.path}`;

  const teamData = await fetchJson(`${base}/teams`);
  const teams = getTeams(teamData);

  if (teams.length !== feed.expectedTeams) {
    throw new Error(
      `${feed.sport.toUpperCase()} feed returned ${teams.length} teams; expected ${feed.expectedTeams}`,
    );
  }

  const rosters: RosterSnapshot["teams"] = [];
  let nextTeam = 0;

  async function worker(): Promise<void> {
    while (nextTeam < teams.length) {
      const index = nextTeam++;
      const team = teams[index];

      const roster = await fetchRoster(
        `${base}/teams/${team.id}/roster`,
        team,
        feed,
      );

      rosters[index] = {
        id: team.id,
        name: team.displayName ?? team.name ?? team.id,
        abbreviation: team.abbreviation ?? "",
        roster,
      };
    }
  }

  await Promise.all(
    Array.from({ length: 3 }, () => worker()),
  );

  return {
    sport: feed.sport,
    source: "ESPN",
    refreshedAt: new Date().toISOString(),
    teams: rosters,
  };
}

async function refreshNbaPlayerStats(): Promise<NbaStatsSnapshot> {
  const base =
    "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete";

  const firstPage = await fetchJson(`${base}?limit=50`);
  const pages = Number(firstPage?.pagination?.pages);

  if (!Number.isInteger(pages) || pages < 1 || pages > 20) {
    throw new Error("NBA statistics pagination is invalid");
  }

  const pageData = await Promise.all(
    Array.from({ length: pages - 1 }, (_, index) =>
      fetchJson(`${base}?limit=50&page=${index + 2}`)
    ),
  );

  const allPages = [firstPage, ...pageData];
  const players: NbaPlayerStat[] = [];

  for (const page of allPages) {
    const categories = page?.categories;
    const athletes = page?.athletes;

    if (!Array.isArray(categories) || !Array.isArray(athletes)) {
      throw new Error("NBA statistics response has an unexpected format");
    }

    const categoryIndexes = {
      general: categories.findIndex((item: any) => item.name === "general"),
      offensive: categories.findIndex((item: any) => item.name === "offensive"),
      defensive: categories.findIndex((item: any) => item.name === "defensive"),
    };

    if (Object.values(categoryIndexes).some((index) => index < 0)) {
      throw new Error("NBA statistics categories are incomplete");
    }

    for (const entry of athletes) {
      const athlete = entry?.athlete;
      const general = entry.categories?.[categoryIndexes.general]?.values;
      const offensive = entry.categories?.[categoryIndexes.offensive]?.values;
      const defensive = entry.categories?.[categoryIndexes.defensive]?.values;

      if (
        !athlete?.id ||
        !athlete?.displayName ||
        !Array.isArray(general) ||
        !Array.isArray(offensive) ||
        !Array.isArray(defensive) ||
        general.length < 12 ||
        offensive.length < 12 ||
        defensive.length < 2
      ) {
        continue;
      }

      const stat: NbaPlayerStat = {
        id: String(athlete.id),
        name: athlete.displayName,
        team: String(athlete.teamShortName ?? ""),
        position: String(athlete.position?.abbreviation ?? ""),
        games: Number(general[0]),
        ppg: Number(offensive[0]),
        rpg: Number(general[11]),
        apg: Number(offensive[10]),
        spg: Number(defensive[0]),
        bpg: Number(defensive[1]),
      };

      if (
        !Object.values(stat).slice(4).every(
          (value) => typeof value === "number" && Number.isFinite(value) && value >= 0,
        )
      ) {
        continue;
      }

      players.push(stat);
    }
  }

  const uniquePlayers = [
    ...new Map(players.map((player) => [player.id, player])).values(),
  ];

  const expectedCount = Number(firstPage?.pagination?.count);

  if (
    uniquePlayers.length < 250 ||
    uniquePlayers.length > expectedCount
  ) {
    throw new Error(
      `NBA stats validation failed: received ${uniquePlayers.length} unique players; expected approximately ${expectedCount}`,
    );
  }

  return {
    sport: "nba",
    source: "ESPN",
    season: String(firstPage?.currentSeason?.displayName ?? "unknown"),
    refreshedAt: new Date().toISOString(),
    totalPlayers: uniquePlayers.length,
    players: uniquePlayers,
  };
}

export type FeedRefreshStatus = {
  source: "nba-rosters" | "nfl-rosters" | "nba-player-stats";
  ok: boolean;
  count: number;
  error: string | null;
};

/** Refresh each source independently so one bad ESPN endpoint cannot discard successful feeds. */
export async function refreshSportsFeeds(): Promise<{
  nbaTeams: number;
  nflTeams: number;
  nbaPlayers: number;
  refreshedAt: string;
  sources: FeedRefreshStatus[];
  ok: boolean;
}> {
  const sources: FeedRefreshStatus[] = [];
  let nbaTeams = 0;
  let nflTeams = 0;
  let nbaPlayers = 0;

  const run = async (
    source: FeedRefreshStatus["source"],
    refresh: () => Promise<{ count: number; payload: unknown }>,
    save: (payload: unknown) => Promise<void>,
  ) => {
    try {
      const result = await refresh();
      await save(result.payload);
      sources.push({ source, ok: true, count: result.count, error: null });
    } catch (error) {
      sources.push({
        source,
        ok: false,
        count: 0,
        error: error instanceof Error ? error.message : "Unknown feed error",
      });
    }
  };

  await Promise.all([
    run("nba-rosters", async () => {
      const snapshot = await refreshLeague(FEEDS[0]);
      nbaTeams = snapshot.teams.length;
      return { count: nbaTeams, payload: snapshot };
    }, (payload) => saveFeedSnapshot("nba-rosters", payload)),
    run("nfl-rosters", async () => {
      const snapshot = await refreshLeague(FEEDS[1]);
      nflTeams = snapshot.teams.length;
      return { count: nflTeams, payload: snapshot };
    }, (payload) => saveFeedSnapshot("nfl-rosters", payload)),
    run("nba-player-stats", async () => {
      const snapshot = await refreshNbaPlayerStats();
      nbaPlayers = snapshot.totalPlayers;
      return { count: nbaPlayers, payload: snapshot };
    }, (payload) => saveFeedSnapshot("nba-player-stats", payload)),
  ]);

  return {
    nbaTeams,
    nflTeams,
    nbaPlayers,
    refreshedAt: new Date().toISOString(),
    sources,
    ok: sources.every((source) => source.ok),
  };
}
