import { loadClub, loadSkaters } from "./nhl";

export type SlateSport = "nba" | "nfl" | "nhl";

export type SkaterRate = { name: string; pos: string; teamId: string; gpg: number; apg: number; ppg: number };

export type PropSide = "over" | "under";

export type PropLine = {
  line: string;
  side: PropSide | null;
  price: string | null;
  openPrice: string | null;
  openLine: string | null;
  posted: boolean;
};

export type PropPlayer = {
  name: string;
  id: string;
  lines: PropLine[];
};

export type PropMarket = {
  name: string;
  players: PropPlayer[];
};

export type RecentGame = {
  result: string;
  opponent: string;
  place: string;
  score: string;
  date?: string;
};

export type SideForm = {
  record: string;
  homeRecord: string;
  roadRecord: string;
  last10: string;
  recent: RecentGame[];
};

export type Meeting = {
  date: string;
  away: string;
  home: string;
  awayScore: string;
  homeScore: string;
};

export type SlateGame = {
  sport: SlateSport;
  id: string;
  status: string;
  eventStart: string;
  state: "pre" | "in" | "post";
  away: string;
  home: string;
  awayAbbr: string;
  homeAbbr: string;
  awayId: string;
  homeId: string;
  awayScore: string;
  homeScore: string;
  provider: string | null;
  spreadHome: string | null;
  spreadPriceHome: string | null;
  spreadPriceAway: string | null;
  total: string | null;
  overPrice: string | null;
  underPrice: string | null;
  mlHome: string | null;
  mlAway: string | null;
  mlHomeOpen: string | null;
  mlAwayOpen: string | null;
  injuries: { team: string; name: string; status: string }[];
  awayForm: SideForm;
  homeForm: SideForm;
  series: string;
  meetings: Meeting[];
  markets: PropMarket[];
  propNote: string;
  skaters: { name: string; pos: string; teamId: string; gpg: number; apg: number; ppg: number }[];
  rates: { homeGf: number; homeGa: number; awayGf: number; awayGa: number } | null;
};

export type Slate = {
  fetchedAt: string;
  source: string;
  games: SlateGame[];
  warnings: string[];
};

const NBA_FIX: Record<string, string> = { GS: "GSW", NO: "NOP", NY: "NYK", SA: "SAS", WSH: "WAS", UTAH: "UTA", PHO: "PHX" };
const NFL_FIX: Record<string, string> = { WSH: "WAS" };

function sportPath(sport: SlateSport): string {
  if (sport === "nba") return "basketball";
  if (sport === "nfl") return "football";
  return "hockey";
}

export function canonAbbr(sport: SlateSport, abbr: string): string {
  const key = abbr.toUpperCase();
  if (sport === "nba") return NBA_FIX[key] ?? key;
  if (sport === "nfl") return NFL_FIX[key] ?? key;
  return key;
}

type Json = Record<string, unknown>;

let activeFetches = 0;
const fetchWaiters: (() => void)[] = [];

function takeSlot(): Promise<void> {
  if (activeFetches < 1) {
    activeFetches += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    fetchWaiters.push(() => {
      activeFetches += 1;
      resolve();
    });
  });
}

function freeSlot() {
  activeFetches = Math.max(0, activeFetches - 1);
  const next = fetchWaiters.shift();
  if (next) next();
}

async function getJson(url: string, ms = 8000): Promise<Json> {
  await takeSlot();
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(ms),
    });
    if (!res.ok) throw new Error(`feed ${res.status}`);
    const text = await res.text();
    if (!text.startsWith("{") && !text.startsWith("[")) throw new Error("feed blocked");
    return JSON.parse(text) as Json;
  } finally {
    freeSlot();
  }
}

function asArray(value: unknown): Json[] {
  return Array.isArray(value) ? (value as Json[]) : [];
}

function american(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    if (Math.abs(value) < 100) return null;
    return value > 0 ? `+${value}` : String(value);
  }
  if (typeof value !== "string") return null;
  const t = value.trim();
  if (!t || t === "0" || t === "EVEN") return t === "EVEN" ? "+100" : null;
  const n = Number(t.replace("+", ""));
  if (!Number.isFinite(n) || Math.abs(n) < 100) return null;
  return n > 0 ? `+${n}` : String(n);
}

function lineText(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string" && value.trim()) return value.trim();
  return null;
}

function athleteId(ref: unknown): string {
  if (typeof ref !== "string") return "";
  return ref.match(/athletes\/(\d+)/)?.[1] ?? "";
}

function juiceDistance(price: string | null): number {
  if (!price) return 99;
  const n = Number(price);
  if (!Number.isFinite(n) || Math.abs(n) < 100) return 99;
  const implied = n < 0 ? Math.abs(n) / (Math.abs(n) + 100) : 100 / (n + 100);
  return Math.abs(implied - 0.5238);
}

async function propItems(path: string, sport: string, eventId: string): Promise<{ items: Json[]; total: number; truncated: boolean }> {
  const root = `https://sports.core.api.espn.com/v2/sports/${path}/leagues/${sport}/events/${eventId}/competitions/${eventId}/odds`;
  const bases: string[] = [];
  try {
    const index = await getJson(`${root}?limit=20`);
    for (const item of asArray(index.items)) {
      const ref = String(item.$ref ?? "").replace(/\?.*$/, "");
      if (ref) bases.push(`${ref}/propBets`);
    }
  } catch {
    /* no odds index */
  }
  bases.push(`${root}/100/propBets`, `${root}/58/propBets`);
  const seen = new Set<string>();
  for (const base of bases) {
    if (seen.has(base)) continue;
    seen.add(base);
    try {
      const first = await getJson(`${base}?limit=500`);
      const items = asArray(first.items);
      if (!items.length) continue;
      const total = typeof first.count === "number" ? first.count : items.length;
      return { items, total, truncated: items.length < total };
    } catch {
      /* this book has no prop page */
    }
  }
  return { items: [], total: 0, truncated: false };
}

function groupProps(items: Json[], names: Map<string, string>): PropMarket[] {
  const groups = new Map<string, Map<string, PropLine[]>>();
  for (const item of items) {
    const market = String((item.type as Json | undefined)?.name ?? "Prop");
    const id = athleteId((item.athlete as Json | undefined)?.$ref);
    if (!id) continue;
    const odds = item.odds as Json | undefined;
    const americanOdds = odds?.american as Json | undefined;
    const total = odds?.total as Json | undefined;
    const current = item.current as Json | undefined;
    const open = item.open as Json | undefined;
    const line =
      lineText(total?.value) ??
      lineText((current?.target as Json | undefined)?.displayValue) ??
      lineText((current?.target as Json | undefined)?.value);
    if (!line) continue;
    const row: PropLine = {
      line,
      side: item.side === "over" || item.side === "under" ? item.side : null,
      price: american(americanOdds?.value),
      openPrice: american(americanOdds?.open),
      openLine: lineText(total?.open) ?? lineText((open?.target as Json | undefined)?.displayValue),
      posted: false,
    };
    const byPlayer = groups.get(market) ?? new Map<string, PropLine[]>();
    const key = `${id}|${names.get(id) ?? ""}`;
    byPlayer.set(key, [...(byPlayer.get(key) ?? []), row]);
    groups.set(market, byPlayer);
  }
  const markets: PropMarket[] = [];
  for (const [name, players] of groups) {
    const list: PropPlayer[] = [];
    for (const [key, lines] of players) {
      const id = key.split("|")[0] ?? "";
      const known = names.get(id);
      const ranked = [...lines].sort((a, b) => juiceDistance(a.price) - juiceDistance(b.price));
      if (ranked[0]?.price) ranked[0].posted = true;
      list.push({ name: known ?? "", id, lines: ranked.slice(0, 8) });
    }
    list.sort((a, b) => a.name.localeCompare(b.name));
    markets.push({ name, players: list.filter((player) => player.name) });
  }
  markets.sort((a, b) => a.name.localeCompare(b.name));
  return markets;
}

function remember(athlete: Json, names: Map<string, string>) {
  const id = String(athlete.id ?? "");
  const name = String(athlete.displayName ?? athlete.fullName ?? "");
  if (id && name) names.set(id, name);
}

async function rosterNames(sportPath: string, league: string, teamId: string): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (!teamId) return names;
  try {
    const roster = await getJson(
      `https://site.api.espn.com/apis/site/v2/sports/${sportPath}/${league}/teams/${teamId}/roster`,
    );
    for (const group of asArray(roster.athletes)) {
      const nested = asArray(group.items);
      if (nested.length > 0) {
        for (const player of nested) remember(player, names);
      } else {
        remember(group, names);
      }
    }
  } catch {
    /* roster miss stays unnamed until the athlete lookup */
  }
  return names;
}

async function fillNames(sportPath: string, league: string, items: Json[], names: Map<string, string>) {
  const missing = new Set<string>();
  for (const item of items) {
    const id = athleteId((item.athlete as Json | undefined)?.$ref);
    if (id && !names.has(id)) missing.add(id);
  }
  const ids = [...missing].slice(0, 4);
  let cursor = 0;
  async function worker() {
    while (cursor < ids.length) {
      const id = ids[cursor++]!;
      try {
        const athlete = await getJson(
          `https://sports.core.api.espn.com/v2/sports/${sportPath}/leagues/${league}/athletes/${id}?lang=en`,
        );
        remember(athlete, names);
      } catch {
        /* leave that player off the card */
      }
    }
  }
  if (ids.length > 0) await worker();
}

function readInjuries(summary: Json, names: Map<string, string>): SlateGame["injuries"] {
  const out: SlateGame["injuries"] = [];
  for (const block of asArray(summary.injuries)) {
    const team = String((block.team as Json | undefined)?.abbreviation ?? "");
    for (const row of asArray(block.injuries)) {
      const athlete = row.athlete as Json | undefined;
      const id = String(athlete?.id ?? "");
      const name = String(athlete?.displayName ?? "");
      const status = String(row.status ?? "");
      if (id && name) names.set(id, name);
      if (name && status) out.push({ team, name, status });
    }
  }
  return out;
}

function emptyForm(): SideForm {
  return { record: "", homeRecord: "", roadRecord: "", last10: "", recent: [] };
}

function scoreText(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (value && typeof value === "object") return String((value as Json).displayValue ?? "");
  return "";
}

function readSideForm(summary: Json | null, competitor: Json | undefined): SideForm {
  const records = asArray(competitor?.records);
  const rec = (type: string) => String(records.find((row) => row.type === type)?.summary ?? "");
  const form = emptyForm();
  form.record = rec("total");
  form.homeRecord = rec("home");
  form.roadRecord = rec("road");
  if (!summary) return form;
  const teamId = String((competitor?.team as Json | undefined)?.id ?? "");
  const teams = asArray((summary.boxscore as Json | undefined)?.teams);
  const block = teams.find((team) => String((team.team as Json | undefined)?.id) === teamId);
  const l10 = asArray(block?.statistics).find((stat) => stat.abbreviation === "L10" || stat.name === "Last Ten Games");
  form.last10 = String(l10?.displayValue ?? "");
  const five = asArray(summary.lastFiveGames).find((team) => String((team.team as Json | undefined)?.id) === teamId);
  const events = asArray(five?.events).sort((a, b) => String(b.gameDate).localeCompare(String(a.gameDate)));
  form.recent = events.slice(0, 5).map((event) => ({
    result: String(event.gameResult ?? ""),
    opponent: String((event.opponent as Json | undefined)?.abbreviation ?? ""),
    place: String(event.atVs ?? ""),
    score: String(event.score ?? ""),
    date: String(event.gameDate ?? "").slice(0, 10),
  }));
  return form;
}

function readSeries(summary: Json | null): { series: string; meetings: Meeting[] } {
  const block = asArray(summary?.seasonseries)[0];
  if (!block) return { series: "", meetings: [] };
  const meetings = asArray(block.events)
    .filter((event) => event.status === "post" || (event.statusType as Json | undefined)?.completed === true)
    .map((event) => {
      const comps = asArray(event.competitors);
      const home = comps.find((row) => row.homeAway === "home");
      const away = comps.find((row) => row.homeAway === "away");
      return {
        date: String(event.date ?? "").slice(0, 10),
        away: String((away?.team as Json | undefined)?.abbreviation ?? ""),
        home: String((home?.team as Json | undefined)?.abbreviation ?? ""),
        awayScore: scoreText(away?.score),
        homeScore: scoreText(home?.score),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 4);
  return { series: String(block.summary ?? block.shortSummary ?? ""), meetings };
}

function readOdds(odds: Json | null): Pick<
  SlateGame,
  | "provider"
  | "spreadHome"
  | "spreadPriceHome"
  | "spreadPriceAway"
  | "total"
  | "overPrice"
  | "underPrice"
  | "mlHome"
  | "mlAway"
  | "mlHomeOpen"
  | "mlAwayOpen"
> {
  if (!odds) {
    return {
      provider: null,
      spreadHome: null,
      spreadPriceHome: null,
      spreadPriceAway: null,
      total: null,
      overPrice: null,
      underPrice: null,
      mlHome: null,
      mlAway: null,
      mlHomeOpen: null,
      mlAwayOpen: null,
    };
  }
  const home = odds.homeTeamOdds as Json | undefined;
  const away = odds.awayTeamOdds as Json | undefined;
  const homeCur = (home?.current as Json | undefined) ?? home;
  const awayCur = (away?.current as Json | undefined) ?? away;
  const homeOpen = home?.open as Json | undefined;
  const awayOpen = away?.open as Json | undefined;
  return {
    provider: String((odds.provider as Json | undefined)?.name ?? "DraftKings"),
    spreadHome: lineText((homeCur?.pointSpread as Json | undefined)?.american) ?? lineText(odds.spread),
    spreadPriceHome: american((homeCur?.spread as Json | undefined)?.american) ?? american(home?.spreadOdds),
    spreadPriceAway: american((awayCur?.spread as Json | undefined)?.american) ?? american(away?.spreadOdds),
    total: lineText(odds.overUnder),
    overPrice: american(odds.overOdds),
    underPrice: american(odds.underOdds),
    mlHome: american((homeCur?.moneyLine as Json | undefined)?.american) ?? american(home?.moneyLine),
    mlAway: american((awayCur?.moneyLine as Json | undefined)?.american) ?? american(away?.moneyLine),
    mlHomeOpen: american((homeOpen?.moneyLine as Json | undefined)?.american),
    mlAwayOpen: american((awayOpen?.moneyLine as Json | undefined)?.american),
  };
}

const logFlights = new Map<string, Promise<TeamLog>>();

type LoggedGame = {
  date: string;
  opponentId: string;
  recent: RecentGame;
  away: string;
  home: string;
  awayScore: string;
  homeScore: string;
};

type TeamLog = { last10: string; recent: RecentGame[]; games: LoggedGame[] };

async function teamLog(sportPath: string, league: string, teamId: string): Promise<TeamLog> {
  const key = `${league}:${teamId}`;
  const existing = logFlights.get(key);
  if (existing) return existing;
  const job = loadTeamLog(sportPath, league, teamId).catch((error) => {
    logFlights.delete(key);
    throw error;
  });
  logFlights.set(key, job);
  return job;
}

async function loadTeamLog(sportPath: string, league: string, teamId: string): Promise<TeamLog> {
  const empty: TeamLog = { last10: "", recent: [], games: [] };
  if (!teamId) return empty;
  const board = await getJson(
    `https://site.api.espn.com/apis/site/v2/sports/${sportPath}/${league}/teams/${teamId}/schedule`,
    12000,
  );
  const games: LoggedGame[] = [];
  for (const event of asArray(board.events)) {
    const comp = asArray(event.competitions)[0];
    const status = (comp?.status as Json | undefined)?.type as Json | undefined;
    if (status?.completed !== true && status?.state !== "post") continue;
    const comps = asArray(comp?.competitors);
    const me = comps.find((row) => String((row.team as Json | undefined)?.id) === teamId);
    const opp = comps.find((row) => row !== me);
    if (!me || !opp) continue;
    const result = me.winner === true ? "W" : opp.winner === true ? "L" : "T";
    const homeSide = me.homeAway === "home" ? me : opp;
    const awaySide = me.homeAway === "home" ? opp : me;
    games.push({
      date: String(event.date ?? "").slice(0, 10),
      opponentId: String((opp.team as Json | undefined)?.id ?? ""),
      recent: {
        result,
        opponent: String((opp.team as Json | undefined)?.abbreviation ?? ""),
        place: me.homeAway === "home" ? "vs" : "@",
        score: `${scoreText(me.score)}-${scoreText(opp.score)}`,
        date: String(event.date ?? "").slice(0, 10),
      },
      away: String((awaySide.team as Json | undefined)?.abbreviation ?? ""),
      home: String((homeSide.team as Json | undefined)?.abbreviation ?? ""),
      awayScore: scoreText(awaySide.score),
      homeScore: scoreText(homeSide.score),
    });
  }
  games.sort((a, b) => b.date.localeCompare(a.date));
  const recent = games.slice(0, 10).map((game) => game.recent);
  const wins = recent.filter((game) => game.result === "W").length;
  const losses = recent.filter((game) => game.result === "L").length;
  const ties = recent.filter((game) => game.result === "T").length;
  const last10 = recent.length === 0 ? "" : ties > 0 ? `${wins}-${losses}-${ties}` : `${wins}-${losses}`;
  return { last10, recent, games };
}

function centralDates(): string[] {
  const central = new Date(Date.now() - 6 * 3600 * 1000);
  return [0, 1].map((offset) => {
    const day = new Date(central.getTime() + offset * 86400000);
    const y = day.getUTCFullYear();
    const m = String(day.getUTCMonth() + 1).padStart(2, "0");
    const d = String(day.getUTCDate()).padStart(2, "0");
    return `${y}${m}${d}`;
  });
}

async function loadSport(sport: SlateSport): Promise<{ games: SlateGame[]; warnings: string[] }> {
  const path = sportPath(sport);
  const league = sport;
  const warnings: string[] = [];
  const boards: Json[] = [];
  const urls =
    sport === "nfl"
      ? [`https://site.api.espn.com/apis/site/v2/sports/${path}/${league}/scoreboard`]
      : centralDates().map((day) => `https://site.api.espn.com/apis/site/v2/sports/${path}/${league}/scoreboard?dates=${day}`);
  for (const url of urls) boards.push(await getJson(url));
  const events: Json[] = [];
  const seen = new Set<string>();
  for (const board of boards) {
    for (const event of asArray(board.events)) {
      const id = String(event.id ?? "");
      if (!id || seen.has(id)) continue;
      seen.add(id);
      events.push(event);
    }
  }
  const games: SlateGame[] = [];
  for (const event of events) {
    const id = String(event.id ?? "");
    const comp = asArray(event.competitions)[0];
    const teams = asArray(comp?.competitors);
    const home = teams.find((t) => t.homeAway === "home");
    const away = teams.find((t) => t.homeAway === "away");
    const homeTeam = home?.team as Json | undefined;
    const awayTeam = away?.team as Json | undefined;
    const statusObj = ((event.status as Json | undefined)?.type ?? {}) as Json;
    const stateRaw = String(statusObj.state ?? "");
    const statusName = String(statusObj.name ?? "");
    const done = statusObj.completed === true || statusName === "STATUS_FINAL" || statusName === "STATUS_FULL_TIME" || stateRaw === "post";
    const live = !done && (stateRaw === "in" || /IN_PROGRESS|HALFTIME|END_PERIOD/.test(statusName));
    const state: SlateGame["state"] = done ? "post" : live ? "in" : "pre";
    const status = String(statusObj.shortDetail ?? "");
    let odds: Json | null = null;
    if (state !== "post") {
      try {
        odds = await getJson(
          `https://sports.core.api.espn.com/v2/sports/${path}/leagues/${league}/events/${id}/competitions/${id}/odds/100?lang=en&region=us`,
        );
      } catch {
        odds = null;
      }
    }
    const prices = readOdds(odds);
    const awayAbbr = canonAbbr(sport, String(awayTeam?.abbreviation ?? "Away"));
    const homeAbbr = canonAbbr(sport, String(homeTeam?.abbreviation ?? "Home"));
    const blank = !prices.mlHome && !prices.mlAway && !prices.spreadHome && !prices.total;
    if (state !== "post" && blank) warnings.push(`${awayAbbr} @ ${homeAbbr}: no book price. Not a bet.`);
    const scoreOrBlank = (value: unknown) => (state === "pre" ? "" : String(value ?? ""));
    games.push({
      sport,
      id,
      status,
      eventStart: String(event.date ?? ""),
      state,
      away: String(awayTeam?.displayName ?? awayTeam?.abbreviation ?? "Away"),
      home: String(homeTeam?.displayName ?? homeTeam?.abbreviation ?? "Home"),
      awayAbbr,
      homeAbbr,
      awayId: String(awayTeam?.id ?? ""),
      homeId: String(homeTeam?.id ?? ""),
      awayScore: scoreOrBlank(away?.score),
      homeScore: scoreOrBlank(home?.score),
      injuries: [],
      awayForm: readSideForm(null, away),
      homeForm: readSideForm(null, home),
      series: "",
      meetings: [],
      markets: [],
      propNote: state === "post" ? "Final. Props are not reloaded." : "Props load after the lines.",
      skaters: [],
      rates: null,
      ...prices,
    });
  }
  return { games, warnings };
}

function headToHead(awayLog: TeamLog | null, homeId: string, awayAbbr: string, homeAbbr: string): { series: string; meetings: Meeting[] } {
  const games = (awayLog?.games ?? []).filter((game) => game.opponentId === homeId);
  if (games.length === 0) return { series: "", meetings: [] };
  const awayWins = games.filter((game) => game.recent.result === "W").length;
  const homeWins = games.filter((game) => game.recent.result === "L").length;
  const series =
    awayWins === homeWins ? `Series tied ${awayWins}-${homeWins}` : awayWins > homeWins ? `${awayAbbr} leads ${awayWins}-${homeWins}` : `${homeAbbr} leads ${homeWins}-${awayWins}`;
  return {
    series,
    meetings: games.slice(0, 4).map((game) => ({
      date: game.date,
      away: game.away,
      home: game.home,
      awayScore: game.awayScore,
      homeScore: game.homeScore,
    })),
  };
}

export type GameForm = {
  injuries: SlateGame["injuries"];
  awayForm: SideForm;
  homeForm: SideForm;
  series: string;
  meetings: Meeting[];
  skaters: SkaterRate[];
  rates: SlateGame["rates"];
};

export async function buildForm(input: {
  sport: SlateSport;
  eventId: string;
  homeId: string;
  awayId: string;
  homeAbbr: string;
  awayAbbr: string;
}): Promise<GameForm> {
  const path = sportPath(input.sport);
  const league = input.sport;
  const empty = emptyForm();
  let injuries: SlateGame["injuries"] = [];
  let series = "";
  let meetings: Meeting[] = [];
  try {
    const summary = await getJson(
      `https://site.api.espn.com/apis/site/v2/sports/${path}/${league}/summary?event=${input.eventId}`,
    );
    injuries = readInjuries(summary, new Map());
    const head = readSeries(summary);
    series = head.series;
    meetings = head.meetings;
  } catch {
    injuries = [];
  }
  const awayLog = await teamLog(path, league, input.awayId).catch(() => null);
  const homeLog = await teamLog(path, league, input.homeId).catch(() => null);
  const fromLog = headToHead(awayLog, input.homeId, input.awayAbbr, input.homeAbbr);
  let skaters: SkaterRate[] = [];
  let rates: SlateGame["rates"] = null;
  if (input.sport === "nhl") {
    const [homeClub, awayClub, board] = await Promise.all([
      loadClub(input.homeId),
      loadClub(input.awayId),
      loadSkaters().catch(() => [] as SkaterRate[]),
    ]);
    if (homeClub && awayClub) {
      rates = { homeGf: homeClub.gf, homeGa: homeClub.ga, awayGf: awayClub.gf, awayGa: awayClub.ga };
    }
    skaters = board.filter((row) => row.teamId === input.homeId || row.teamId === input.awayId);
  }
  return {
    injuries,
    awayForm: awayLog?.recent.length ? { ...empty, last10: awayLog.last10, recent: awayLog.recent } : empty,
    homeForm: homeLog?.recent.length ? { ...empty, last10: homeLog.last10, recent: homeLog.recent } : empty,
    series: fromLog.series || series,
    meetings: fromLog.meetings.length > 0 ? fromLog.meetings : meetings,
    skaters,
    rates,
  };
}

export type PropPack = { markets: PropMarket[]; propNote: string };

const propCache = new Map<string, { at: number; pack: PropPack }>();

export async function buildProps(input: {
  sport: SlateSport;
  eventId: string;
  homeId: string;
  awayId: string;
}): Promise<PropPack> {
  const key = `${input.sport}:${input.eventId}`;
  const hit = propCache.get(key);
  if (hit && Date.now() - hit.at < 45_000) return hit.pack;
  const path = sportPath(input.sport);
  const props = await propItems(path, input.sport, input.eventId);
  const homeNames = await rosterNames(path, input.sport, input.homeId);
  const awayNames = await rosterNames(path, input.sport, input.awayId);
  const names = new Map<string, string>([...homeNames, ...awayNames]);
  await fillNames(path, input.sport, props.items, names);
  const markets = groupProps(props.items, names).filter((market) => keepMarket(input.sport, market.name));
  const priced = markets.reduce(
    (n, market) => n + market.players.reduce((k, player) => k + player.lines.filter((line) => line.price).length, 0),
    0,
  );
  const sided = markets.reduce(
    (n, market) => n + market.players.reduce((k, player) => k + player.lines.filter((line) => line.side && line.price).length, 0),
    0,
  );
  const propNote =
    input.sport === "nhl"
      ? "Goals, assists, and points only."
      : props.truncated
        ? `Showing ${props.items.length} of ${props.total} prop rows. No juice means price: check.`
        : priced === 0
          ? "Lines are listed. The feed did not include the juice, so every price says check."
          : "Needs is the break-even on that one price. It is not a fair hit rate.";
  const pack = { markets, propNote };
  propCache.set(key, { at: Date.now(), pack });
  return pack;
}

function keepMarket(sport: SlateSport, name: string): boolean {
  if (sport !== "nhl") return true;
  if (/shot|first|last|save|hit|block|faceoff|penalty/i.test(name)) return false;
  return /goal|assist|point/i.test(name);
}

let slateCache = new Map<SlateSport, { at: number; slate: Slate }>();
let slateFlight = new Map<SlateSport, Promise<Slate>>();

export function buildSlate(sport: SlateSport = "nba"): Promise<Slate> {
  const hit = slateCache.get(sport);
  if (hit && Date.now() - hit.at < 45_000) return Promise.resolve(hit.slate);
  const pending = slateFlight.get(sport);
  if (pending) return pending;
  const job = buildSlateFresh(sport)
    .then((slate) => {
      slateCache.set(sport, { at: Date.now(), slate });
      return slate;
    })
    .finally(() => {
      slateFlight.delete(sport);
    });
  slateFlight.set(sport, job);
  return job;
}

async function buildSlateFresh(sport: SlateSport): Promise<Slate> {
  const games: SlateGame[] = [];
  const warnings: string[] = [];
  try {
    const result = await loadSport(sport);
    games.push(...result.games);
    warnings.push(...result.warnings);
  } catch (err) {
    warnings.push(err instanceof Error ? err.message : "A league did not load");
  }
  const order = { in: 0, pre: 1, post: 2 };
  games.sort((a, b) => order[a.state] - order[b.state] || a.status.localeCompare(b.status) || a.sport.localeCompare(b.sport));
  return {
    fetchedAt: new Date().toISOString(),
    source: "DraftKings via ESPN. One book, not a full shop. A blank price is not a bet.",
    games,
    warnings,
  };
}
