export type Sport = "nba" | "nfl" | "nhl";
export type Availability = "in" | "q" | "out";

export type NbaPlayerPrior = {
  name: string;
  pos: string;
  ppg: number;
  rpg: number;
  apg: number;
  off: number;
  def: number;
};

export type NbaTeam = {
  id: string;
  name: string;
  city: string;
  conf: "East" | "West";
  ortg: number;
  drtg: number;
  pace: number;
  l10: string;
  players: NbaPlayerPrior[];
};

export type NflPlayerPrior = {
  name: string;
  pos: string;
  passYds: number;
  rushYds: number;
  recYds: number;
  receptions: number;
  passTd: number;
  rushTd: number;
  recTd: number;
  off: number;
};

export type NflTeam = {
  id: string;
  name: string;
  city: string;
  conf: "AFC" | "NFC";
  div: string;
  offEpa: number;
  defEpa: number;
  record: string;
  players: NflPlayerPrior[];
};

export type PlayerInput = {
  name: string;
  pos: string;
  availability: Availability;
  ppg: number;
  rpg: number;
  apg: number;
  off: number;
  def: number;
  passYds: number;
  rushYds: number;
  recYds: number;
  receptions: number;
  passTd: number;
  rushTd: number;
  recTd: number;
};

export type SideInput = {
  id: string;
  label: string;
  ortg: number;
  drtg: number;
  pace: number;
  offEpa: number;
  defEpa: number;
  players: PlayerInput[];
};

export type StatLine = {
  label: string;
  mean: number;
  p10: number;
  p90: number;
};

export type PlayerProjection = {
  name: string;
  pos: string;
  stats: StatLine[];
  note: string;
};

export type HistBin = { bucket: string; games: number; start: number };

export type SimResult = {
  sport: Sport;
  n: number;
  seed: number;
  ms: number;
  homeLabel: string;
  awayLabel: string;
  homeWins: number;
  awayWins: number;
  ties: number;
  meanHome: number;
  meanAway: number;
  medianHome: number;
  medianAway: number;
  p10Home: number;
  p90Home: number;
  p10Away: number;
  p90Away: number;
  marginSd: number;
  homePlayers: PlayerProjection[];
  awayPlayers: PlayerProjection[];
  marginHist: HistBin[];
  totalHist: HistBin[];
  spread: number | null;
  totalLine: number | null;
  homeCover: number;
  awayCover: number;
  spreadPush: number;
  over: number;
  under: number;
  totalPush: number;
  buckets: { label: string; count: number }[];
  sampleQuarters: { q: string; home: number; away: number }[];
  projectedHome: number;
  projectedAway: number;
};
