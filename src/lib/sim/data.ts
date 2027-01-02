import type { NbaPlayerPrior, NbaTeam, NflPlayerPrior, NflTeam } from "./types.ts";

export const NBA_RATINGS_AS_OF = "2026-12-27";
export const NFL_RATINGS_AS_OF = "2026-12-27";
export const RATINGS_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Strictly validate an ISO calendar date and reject stale or future rating snapshots. */
export function ratingsFresh(asOf: string, now = Date.now(), maxAgeMs = RATINGS_MAX_AGE_MS): boolean {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(asOf) || !Number.isFinite(now)) return false;
  const [year, month, day] = asOf.split("-").map(Number);
  const timestamp = Date.UTC(year, month - 1, day);
  const date = new Date(timestamp);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return false;
  const age = now - timestamp;
  return Number.isFinite(age) && age >= 0 && age <= maxAgeMs;
}
export function nbaRatingsFresh(now = Date.now(), maxAgeMs = RATINGS_MAX_AGE_MS): boolean {
  return ratingsFresh(NBA_RATINGS_AS_OF, now, maxAgeMs);
}
export function nflRatingsFresh(now = Date.now(), maxAgeMs = RATINGS_MAX_AGE_MS): boolean {
  return ratingsFresh(NFL_RATINGS_AS_OF, now, maxAgeMs);
}

function np(
  name: string,
  pos: string,
  ppg: number,
  rpg: number,
  apg: number,
  off: number,
  def: number,
): NbaPlayerPrior {
  return { name, pos, ppg, rpg, apg, off, def };
}

function team(
  id: string,
  name: string,
  city: string,
  conf: "East" | "West",
  ortg: number,
  drtg: number,
  pace: number,
  l10: string,
  players: NbaPlayerPrior[],
): NbaTeam {
  return { id, name, city, conf, ortg, drtg, pace, l10, players };
}

/**
 * Season-to-date ratings through Dec 27, 2026 (net / off / def / pace).
 * Named players are scoring-board priors from the same week, not a full rotation.
 * Everyone else is simulated as "Rest of rotation."
 */
export const NBA_TEAMS: NbaTeam[] = [
  team("SAS", "Spurs", "San Antonio", "West", 116.6, 106.1, 98.3, "9-1", [
    np("Victor Wembanyama", "C", 31.9, 12.7, 3.4, 8.2, 3.4),
  ]),
  team("BOS", "Celtics", "Boston", "East", 116.5, 106.0, 97.3, "10-0", [
    np("Jayson Tatum", "F", 27.8, 8.4, 5.1, 5.8, 1.3),
  ]),
  team("HOU", "Rockets", "Houston", "West", 120.9, 112.3, 97.4, "6-4", [
    np("Alperen Sengun", "C", 23.0, 9.6, 5.4, 4.6, 1.1),
  ]),
  team("MEM", "Grizzlies", "Memphis", "West", 117.1, 110.3, 98.1, "6-4", []),
  team("MIN", "Timberwolves", "Minnesota", "West", 114.3, 107.9, 100.2, "4-6", [
    np("Anthony Edwards", "G", 26.4, 5.4, 4.6, 5.4, 0.6),
  ]),
  team("LAL", "Lakers", "Los Angeles", "West", 117.2, 113.1, 99.1, "7-3", [
    np("Luka Doncic", "G", 36.0, 8.2, 8.4, 8.4, 0.4),
    np("Austin Reaves", "G", 25.7, 4.6, 5.8, 4.2, 0.3),
  ]),
  team("DET", "Pistons", "Detroit", "East", 113.7, 110.4, 97.1, "5-5", [
    np("Cade Cunningham", "G", 24.2, 5.8, 8.3, 5.2, 0.5),
  ]),
  team("OKC", "Thunder", "Oklahoma City", "West", 116.0, 113.0, 97.8, "7-3", [
    np("Shai Gilgeous-Alexander", "G", 30.7, 5.2, 6.2, 7.2, 1.1),
  ]),
  team("DAL", "Mavericks", "Dallas", "West", 115.9, 113.2, 98.7, "7-3", [
    np("Cooper Flagg", "F", 27.6, 7.4, 4.2, 5.6, 1.2),
  ]),
  team("DEN", "Nuggets", "Denver", "West", 116.1, 113.9, 99.5, "7-3", [
    np("Jamal Murray", "G", 26.6, 4.2, 6.1, 4.8, 0.3),
    np("Nikola Jokic", "C", 23.3, 11.4, 9.1, 7.4, 1.4),
  ]),
  team("NYK", "Knicks", "New York", "East", 113.5, 111.4, 95.5, "4-6", [
    np("Jalen Brunson", "G", 25.7, 3.4, 7.2, 5.6, 0.2),
    np("Karl-Anthony Towns", "C", 20.4, 13.4, 2.8, 3.6, 0.8),
  ]),
  team("POR", "Trail Blazers", "Portland", "West", 112.0, 110.1, 99.7, "2-8", [
    np("Donovan Clingan", "C", 12.4, 10.2, 1.6, 1.8, 1.6),
  ]),
  team("ORL", "Magic", "Orlando", "East", 113.0, 111.7, 96.3, "6-4", [
    np("Franz Wagner", "F", 24.7, 5.8, 4.8, 4.4, 0.7),
    np("Paolo Banchero", "F", 24.5, 7.6, 4.9, 4.8, 0.5),
  ]),
  team("ATL", "Hawks", "Atlanta", "East", 112.4, 111.1, 100.6, "5-5", [
    np("Trae Young", "G", 22.8, 3.2, 8.9, 5.2, 0.1),
  ]),
  team("IND", "Pacers", "Indiana", "East", 113.6, 113.2, 100.0, "6-4", [
    np("Myles Turner", "C", 16.2, 7.1, 1.6, 2.2, 1.8),
  ]),
  team("MIA", "Heat", "Miami", "East", 116.0, 116.0, 101.0, "6-4", [
    np("Giannis Antetokounmpo", "F", 27.2, 12.4, 5.6, 6.4, 1.6),
  ]),
  team("GSW", "Warriors", "Golden State", "West", 113.8, 114.4, 98.8, "4-6", [
    np("Stephen Curry", "G", 28.4, 4.4, 5.8, 6.6, 0.2),
  ]),
  team("CLE", "Cavaliers", "Cleveland", "East", 115.9, 116.8, 99.4, "5-5", [
    np("Donovan Mitchell", "G", 25.3, 4.4, 4.8, 5.0, 0.4),
  ]),
  team("PHI", "76ers", "Philadelphia", "East", 113.0, 114.2, 98.3, "4-6", [
    np("Tyrese Maxey", "G", 24.7, 3.6, 6.2, 5.0, 0.3),
  ]),
  team("TOR", "Raptors", "Toronto", "East", 113.3, 114.8, 97.1, "4-6", [
    np("Scottie Barnes", "F", 28.1, 8.2, 6.4, 5.8, 1.0),
  ]),
  team("PHX", "Suns", "Phoenix", "West", 114.6, 116.4, 97.4, "5-5", [
    np("Devin Booker", "G", 26.6, 4.2, 6.6, 5.4, 0.3),
  ]),
  team("CHI", "Bulls", "Chicago", "East", 113.8, 117.0, 100.9, "5-5", [
    np("Josh Giddey", "G", 16.8, 7.8, 8.9, 3.2, 0.4),
  ]),
  team("CHA", "Hornets", "Charlotte", "East", 111.7, 115.1, 94.1, "8-2", [
    np("LaMelo Ball", "G", 22.4, 5.2, 7.4, 4.6, 0.3),
  ]),
  team("BKN", "Nets", "Brooklyn", "East", 112.1, 116.4, 97.4, "5-5", []),
  team("UTA", "Jazz", "Utah", "West", 110.5, 116.0, 100.5, "4-6", [
    np("Walker Kessler", "C", 12.8, 11.1, 1.4, 1.6, 2.0),
  ]),
  team("NOP", "Pelicans", "New Orleans", "West", 110.5, 116.6, 100.0, "1-9", [
    np("Zion Williamson", "F", 22.7, 6.4, 4.8, 4.6, 0.4),
  ]),
  team("WAS", "Wizards", "Washington", "East", 109.8, 115.9, 98.8, "4-6", [
    np("Anthony Davis", "F", 24.2, 11.3, 3.2, 4.8, 2.2),
  ]),
  team("LAC", "Clippers", "Los Angeles", "West", 108.4, 116.2, 99.3, "1-9", []),
  team("MIL", "Bucks", "Milwaukee", "East", 108.8, 119.8, 99.9, "0-10", []),
  team("SAC", "Kings", "Sacramento", "West", 107.3, 119.0, 99.9, "2-8", [
    np("Darius Acuff Jr.", "G", 25.0, 4.1, 5.6, 5.2, 0.2),
    np("Domantas Sabonis", "C", 17.6, 12.7, 6.2, 3.2, 0.6),
  ]),
];

function roster(): NflPlayerPrior[] {
  return [
    {
      name: "Quarterback",
      pos: "QB",
      passYds: 248,
      rushYds: 22,
      recYds: 0,
      receptions: 0,
      passTd: 1.55,
      rushTd: 0.18,
      recTd: 0,
      off: 0.05,
    },
    {
      name: "Lead back",
      pos: "RB",
      passYds: 0,
      rushYds: 72,
      recYds: 24,
      receptions: 3.4,
      passTd: 0,
      rushTd: 0.42,
      recTd: 0.08,
      off: 0.012,
    },
    {
      name: "Wideout 1",
      pos: "WR",
      passYds: 0,
      rushYds: 2,
      recYds: 74,
      receptions: 5.6,
      passTd: 0,
      rushTd: 0,
      recTd: 0.38,
      off: 0.01,
    },
    {
      name: "Wideout 2",
      pos: "WR",
      passYds: 0,
      rushYds: 1,
      recYds: 52,
      receptions: 4.1,
      passTd: 0,
      rushTd: 0,
      recTd: 0.22,
      off: 0.006,
    },
    {
      name: "Tight end",
      pos: "TE",
      passYds: 0,
      rushYds: 0,
      recYds: 36,
      receptions: 3.3,
      passTd: 0,
      rushTd: 0,
      recTd: 0.18,
      off: 0.004,
    },
  ];
}

function nfl(
  id: string,
  name: string,
  city: string,
  conf: "AFC" | "NFC",
  div: string,
  offEpa: number,
  defEpa: number,
  record: string,
): NflTeam {
  return { id, name, city, conf, div, offEpa, defEpa, record, players: roster() };
}

/**
 * Opponent-adjusted EPA per play through Dec 27, 2026 (week 16 in progress).
 * Defense is EPA allowed: negative is a good defense.
 * Skill names are roles — rename them before you read a player prop.
 */
export const NFL_TEAMS: NflTeam[] = [
  nfl("SF", "49ers", "San Francisco", "NFC", "West", 0.18, -0.03, "13-1"),
  nfl("JAX", "Jaguars", "Jacksonville", "AFC", "South", 0.06, -0.09, "10-4"),
  nfl("KC", "Chiefs", "Kansas City", "AFC", "West", 0.09, -0.05, "9-5"),
  nfl("CHI", "Bears", "Chicago", "NFC", "North", 0.09, -0.02, "12-3"),
  nfl("SEA", "Seahawks", "Seattle", "NFC", "West", 0.03, -0.07, "10-5"),
  nfl("DET", "Lions", "Detroit", "NFC", "North", 0.11, 0.02, "11-3"),
  nfl("BUF", "Bills", "Buffalo", "AFC", "East", 0.12, 0.03, "13-2"),
  nfl("LAR", "Rams", "Los Angeles", "NFC", "West", 0.05, -0.03, "8-7"),
  nfl("GB", "Packers", "Green Bay", "NFC", "North", 0.05, -0.02, "8-7"),
  nfl("CIN", "Bengals", "Cincinnati", "AFC", "North", 0.12, 0.06, "9-5"),
  nfl("CAR", "Panthers", "Carolina", "NFC", "South", 0.08, 0.04, "8-6"),
  nfl("MIN", "Vikings", "Minnesota", "NFC", "North", -0.07, -0.09, "10-4"),
  nfl("DEN", "Broncos", "Denver", "AFC", "West", 0.01, -0.01, "11-4"),
  nfl("NYG", "Giants", "New York", "NFC", "East", 0.04, 0.02, "8-5-1"),
  nfl("NE", "Patriots", "New England", "AFC", "East", 0.02, 0.0, "8-6"),
  nfl("BAL", "Ravens", "Baltimore", "AFC", "North", 0.01, 0.01, "4-9-1"),
  nfl("TB", "Buccaneers", "Tampa Bay", "NFC", "South", -0.02, -0.03, "5-9"),
  nfl("DAL", "Cowboys", "Dallas", "NFC", "East", 0.11, 0.13, "5-9"),
  nfl("HOU", "Texans", "Houston", "AFC", "South", 0.0, 0.01, "6-9"),
  nfl("WAS", "Commanders", "Washington", "NFC", "East", 0.0, 0.01, "6-7-1"),
  nfl("NYJ", "Jets", "New York", "AFC", "East", 0.0, 0.02, "5-9"),
  nfl("CLE", "Browns", "Cleveland", "AFC", "North", -0.02, 0.01, "8-6"),
  nfl("PIT", "Steelers", "Pittsburgh", "AFC", "North", -0.06, -0.02, "8-5-1"),
  nfl("NO", "Saints", "New Orleans", "NFC", "South", -0.02, 0.03, "4-10"),
  nfl("ATL", "Falcons", "Atlanta", "NFC", "South", -0.07, 0.04, "4-10"),
  nfl("LV", "Raiders", "Las Vegas", "AFC", "West", 0.02, 0.13, "5-9"),
  nfl("IND", "Colts", "Indianapolis", "AFC", "South", -0.06, 0.05, "4-10"),
  nfl("PHI", "Eagles", "Philadelphia", "NFC", "East", -0.07, 0.05, "4-11"),
  nfl("MIA", "Dolphins", "Miami", "AFC", "East", -0.06, 0.08, "1-13"),
  nfl("LAC", "Chargers", "Los Angeles", "AFC", "West", -0.11, 0.04, "2-12"),
  nfl("TEN", "Titans", "Tennessee", "AFC", "South", -0.04, 0.11, "3-11"),
  nfl("ARI", "Cardinals", "Arizona", "NFC", "West", -0.09, 0.08, "4-10"),
];

export const NBA_BY_ID = new Map(NBA_TEAMS.map((t) => [t.id, t]));
export const NFL_BY_ID = new Map(NFL_TEAMS.map((t) => [t.id, t]));

export function leagueNbaPpp(): number {
  const sum = NBA_TEAMS.reduce((a, t) => a + t.ortg, 0);
  return sum / NBA_TEAMS.length / 100;
}

export const DATA_AS_OF = "Dec 27, 2026";
