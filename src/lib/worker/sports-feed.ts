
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

async function fetchJson(url: string): Promise<any> {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(20000),
  });

  if (!response.ok) {
    throw new Error(`ESPN returned ${response.status} for ${url}`);
  }

  return response.json();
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

      const data = await fetchJson(
        `${base}/teams/${team.id}/roster`,
      );

      const roster = getAthletes(data);

      if (roster.length < feed.minimumPlayers) {
        throw new Error(
          `${team.displayName ?? team.name ?? team.id} has only ${roster.length} roster entries`,
        );
      }

      rosters[index] = {
        id: team.id,
        name: team.displayName ?? team.name ?? team.id,
        abbreviation: team.abbreviation ?? "",
        roster,
      };
    }
  }

  await Promise.all(
    Array.from({ length: 6 }, () => worker()),
  );

  return {
    sport: feed.sport,
    source: "ESPN",
    refreshedAt: new Date().toISOString(),
    teams: rosters,
  };
}

/** Refresh and save validated NBA and NFL roster snapshots. */
export async function refreshSportsFeeds(): Promise<{
  nbaTeams: number;
  nflTeams: number;
  refreshedAt: string;
}> {
  const [nba, nfl] = await Promise.all(
    FEEDS.map((feed) => refreshLeague(feed)),
  );

  await saveFeedSnapshot("nba-rosters", nba);
  await saveFeedSnapshot("nfl-rosters", nfl);

  return {
    nbaTeams: nba.teams.length,
    nflTeams: nfl.teams.length,
    refreshedAt: new Date().toISOString(),
  };
}
