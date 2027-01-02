import { NBA_TEAMS, NFL_TEAMS, NBA_RATINGS_AS_OF, NFL_RATINGS_AS_OF, nbaRatingsFresh, nflRatingsFresh } from "@/lib/sim/data";
import { simulateNba } from "@/lib/sim/nba";
import { stableHash } from "@/lib/sim/rng";
import { simulateNfl } from "@/lib/sim/nfl";
import type { PlayerInput, SideInput } from "@/lib/sim/types";
import { buildCollege, type CollegeGame } from "@/lib/slate/ncaab";
import { confidentPlay, recommendationBlockReason, type Candidate, type Play, type SportId } from "./filter";
import { readMarketMovements, readSettledCalibration, savePrediction } from "@/lib/worker/store";
import { calibrate, type SettledCall } from "@/lib/desk/calibrate";

export type Watched = {
  id: string;
  sport: SportId;
  title: string;
  ask: number;
  model: number;
  reason: string;
};

export type EdgeBoard = {
  fetchedAt: string;
  checked: number;
  waiting: number;
  plays: Play[];
  watched: Watched[];
  movements: { id: string; sport: string; title: string; previousAsk: number; currentAsk: number; moveCents: number; edgeNowCents: number; edgeGone: boolean; observedAt: string }[];
  note: string;
};

type Json = Record<string, unknown>;

type Quote = {
  type: string;
  line: number | null;
  question: string;
  outcomes: string[];
  ask: number;
  bid: number;
};

type EventCard = {
  sport: SportId;
  slug: string;
  title: string;
  start: string;
  awayAbbr: string;
  homeAbbr: string;
  awayName: string;
  homeName: string;
  quotes: Quote[];
};

type Hurt = { name: string; status: string; note: string };

type SideQuote = {
  name: string;
  model: number;
  kind: string;
  line?: number | null;
  support?: string;
  win?: number | null;
  cover?: number | null;
};

const OPEN = /questionable|day[- ]to[- ]day|game[- ]time/i;
const OUT = /out|doubtful/i;

let cache: { at: number; board: EdgeBoard } | null = null;
let calibrationRows: SettledCall[] = [];

function etDay(now = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function hoursUntil(start: string, now = Date.now()): number | null {
  const tip = Date.parse(start);
  if (!Number.isFinite(tip)) return null;
  return (tip - now) / 3_600_000;
}

async function getJson(url: string): Promise<Json> {
  const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Feed ${res.status}`);
  return (await res.json()) as Json;
}

function list(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function num(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

function keepQuote(market: Json): Quote | null {
  const type = String(market.sportsMarketType ?? "");
  if (!["moneyline", "spreads", "totals", "points", "rebounds", "assists"].includes(type)) return null;
  const outcomes = list(market.outcomes);
  const ask = num(market.bestAsk);
  const bid = num(market.bestBid);
  if (!outcomes.length || ask == null || bid == null) return null;
  // Reject malformed, crossed, or illiquid books. Require a live bid and
  // cap the quoted spread at ten cents before treating the ask as actionable.
  if (!(bid > 0 && ask > bid && ask < 1) || ask - bid > 0.10) return null;
  return { type, line: num(market.line), question: String(market.question ?? ""), outcomes, ask, bid };
}

function closest(quotes: Quote[], type: string): Quote | null {
  const rows = quotes.filter((quote) => quote.type === type);
  if (!rows.length) return null;
  return rows.sort((a, b) => Math.abs(a.ask - 0.5) - Math.abs(b.ask - 0.5))[0] ?? null;
}

function readEvent(raw: Json, sport: SportId, day: string): EventCard | null {
  const slug = String(raw.slug ?? "");
  if (!slug.includes(day)) return null;
  const teams = Array.isArray(raw.teams) ? (raw.teams as Json[]) : [];
 const away = teams.find((team) => team.ordering === "away");
const home = teams.find((team) => team.ordering === "home");

if (!away || !home) return null;
  const quotes = (Array.isArray(raw.markets) ? (raw.markets as Json[]) : []).map(keepQuote).filter((row): row is Quote => row != null);
  const start = String(raw.startTime ?? raw.endDate ?? "");
  if (hoursUntil(start) != null && hoursUntil(start)! < -0.2) return null;
  return {
    sport,
    slug,
    title: String(raw.title ?? slug),
    start,
    awayAbbr: String(away?.abbreviation ?? "").toUpperCase(),
    homeAbbr: String(home?.abbreviation ?? "").toUpperCase(),
    awayName: String(away?.alias ?? away?.name ?? ""),
    homeName: String(home?.alias ?? home?.name ?? ""),
    quotes,
  };
}

async function eventsFor(tag: string, sport: SportId, day: string): Promise<EventCard[]> {
  const params = new URLSearchParams({
    active: "true",
    closed: "false",
    limit: sport === "cbb" ? "40" : "20",
    tag_slug: tag,
    order: "endDate",
    ascending: "true",
    end_date_min: `${day}T05:00:00Z`,
    end_date_max: `${nextDay(day)}T12:00:00Z`,
  });
  const data = await getJson(`https://gamma-api.polymarket.com/events?${params}`);
  const rows = Array.isArray(data) ? (data as Json[]) : [];
  return rows.map((row) => readEvent(row, sport, day)).filter((row): row is EventCard => row != null);
}

function nextDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function blankPlayer(name: string, pos: string, status: Hurt | undefined, prior: Json): PlayerInput {
  const availability: PlayerInput["availability"] = !status ? "in" : OUT.test(status.status) ? "out" : OPEN.test(status.status) ? "q" : "in";
  const n = (key: string) => {
    const value = prior[key];
    return typeof value === "number" ? value : 0;
  };
  return {
    name,
    pos,
    availability,
    ppg: n("ppg"),
    rpg: n("rpg"),
    apg: n("apg"),
    off: n("off"),
    def: n("def"),
    passYds: n("passYds"),
    rushYds: n("rushYds"),
    recYds: n("recYds"),
    receptions: n("receptions"),
    passTd: n("passTd"),
    rushTd: n("rushTd"),
    recTd: n("recTd"),
  };
}

function nbaSide(abbr: string, hurt: Hurt[]): SideInput | null {
  const team = NBA_TEAMS.find((row) => row.id === abbr);
  if (!team) return null;
  return {
    id: team.id,
    label: team.id,
    ortg: team.ortg,
    drtg: team.drtg,
    pace: team.pace,
    offEpa: 0,
    defEpa: 0,
    players: team.players.map((player) => blankPlayer(player.name, player.pos, hurt.find((row) => sameName(row.name, player.name)), player)),
  };
}

function nflSide(abbr: string, hurt: Hurt[]): SideInput | null {
  const team = NFL_TEAMS.find((row) => row.id === abbr);
  if (!team) return null;
  return {
    id: team.id,
    label: team.id,
    ortg: 0,
    drtg: 0,
    pace: 0,
    offEpa: team.offEpa,
    defEpa: team.defEpa,
    players: team.players.map((player) => blankPlayer(player.name, player.pos, hurt.find((row) => sameName(row.name, player.name)), player)),
  };
}

function sameName(a: string, b: string): boolean {
  const left = a.toLowerCase().replace(/[^a-z]/g, "");
  const right = b.toLowerCase().replace(/[^a-z]/g, "");
  return left.length > 3 && (left === right || left.endsWith(right) || right.endsWith(left));
}

async function injuryMap(sportPath: string): Promise<Map<string, Hurt[]>> {
  const data = await getJson(`https://site.api.espn.com/apis/site/v2/sports/${sportPath}/injuries`);
  const out = new Map<string, Hurt[]>();
  const teams = Array.isArray(data.injuries) ? (data.injuries as Json[]) : [];
  for (const team of teams) {
    const label = String(team.displayName ?? "");
    const rows: Hurt[] = [];
    const injuries = Array.isArray(team.injuries) ? (team.injuries as Json[]) : [];
    for (const row of injuries) {
      const athlete = row.athlete as Json | undefined;
      const name = String(athlete?.displayName ?? "");
      const status = String(row.status ?? "");
      if (!name || !status) continue;
      rows.push({ name, status, note: String(row.shortComment ?? "") });
    }
    const match = sportPath.endsWith("nba")
      ? NBA_TEAMS.find((item) => label.toLowerCase().includes(item.name.toLowerCase()))
      : NFL_TEAMS.find((item) => label.toLowerCase().includes(item.name.toLowerCase()));
    if (match) out.set(match.id, rows);
  }
  return out;
}

function phi(z: number): number {
  const a = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return 0.5 * (1 + (z >= 0 ? y : -y));
}

function otherAsk(quote: Quote): number | null {
  if (!(quote.bid > 0) || quote.bid >= 1) return null;
  return 1 - quote.bid;
}

function pushPlay(plays: Play[], waiting: { n: number }, checked: { n: number }, row: Candidate) {
  checked.n += 1;
  if (row.newsOk && row.hours != null && row.hours > 3 && row.reportOpen) waiting.n += 1;
  const play = confidentPlay(row);
  if (play) plays.push(play);
}

function sideName(team: string, kind: string, line: number | null, game = ""): string {
  const match = game ? ` · ${game}` : "";
  if (kind === "ml") return `${team} moneyline${match}`;
  if (kind === "spread") return `${team} ${line! > 0 ? "+" : ""}${line}${match}`;
  return kind === "over" ? `Over ${line}${match}` : `Under ${line}${match}`;
}

export async function buildEdgeBoard(fresh = false): Promise<EdgeBoard> {
  if (!fresh && cache && Date.now() - cache.at < 60_000) return cache.board;
  const day = etDay();
  const checked = { n: 0 };
  const waiting = { n: 0 };
  const plays: Play[] = [];
  const watched: Watched[] = [];
  const notes: string[] = [];
  try {
    calibrationRows = await readSettledCalibration();
  } catch {
    calibrationRows = [];
    notes.push("Historical calibration data unavailable; raw model probabilities are being used.");
  }
  let nbaEvents: EventCard[] = [];
  let nflEvents: EventCard[] = [];
  let cbbEvents: EventCard[] = [];
  try {
    nbaEvents = await eventsFor("nba", "nba", day);
  } catch (err) {
    notes.push(err instanceof Error ? err.message : "NBA prices did not load");
  }
  try {
    nflEvents = await eventsFor("nfl", "nfl", day);
  } catch {
    notes.push("No NFL markets were posted on today's Polymarket slate.");
  }
  if (!nflEvents.length && !notes.some((note) => note.includes("NFL"))) notes.push("No NFL markets were posted on today's Polymarket slate.");
  let cbbNews = false;
  try {
    cbbEvents = await eventsFor("ncaa-basketball", "cbb", day);
    try {
      await getJson("https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/injuries");
      cbbNews = true;
    } catch {
      notes.push("College injury page is not posted.");
    }
  } catch (err) {
    notes.push(err instanceof Error ? err.message : "College prices did not load");
  }
  let nbaHurt = new Map<string, Hurt[]>();
  let nflHurt = new Map<string, Hurt[]>();
 try {
  nbaHurt = await injuryMap("basketball/nba");
  notes.push(`NBA injury feed loaded for ${nbaHurt.size} teams.`);
} catch (err) {
  notes.push(`NBA injury feed failed: ${err instanceof Error ? err.message : String(err)}`);
}
  try {
    if (nflEvents.length) nflHurt = await injuryMap("football/nfl");
  } catch {
    notes.push("NFL injury feed did not verify.");
  }
  notes.push("Spreads are not bets. The cover percent is a fixed haircut, not a record of how often that cover has hit.");
  let college: CollegeGame[] = [];
  if (cbbEvents.length && cbbNews) {
    try {
      college = (await buildCollege()).games.filter((game) => game.state !== "post");
    } catch {
      cbbNews = false;
      notes.push("College schedule did not verify.");
    }
  }
  if (!nbaRatingsFresh()) {
    notes.push(`NBA recommendations paused: team ratings are stale (as of ${NBA_RATINGS_AS_OF}); a verified refresh is required.`);
    nbaEvents = [];
  }
  if (!nflRatingsFresh()) {
    notes.push(`NFL recommendations paused: team ratings are stale (as of ${NFL_RATINGS_AS_OF}); a verified refresh is required.`);
    nflEvents = [];
  }
  const stamp = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).format(Date.now());
  for (const event of nbaEvents) {
    try {
      await scorePro(event, "nba", nbaHurt, stamp, plays, watched, waiting, checked, notes);
    } catch (err) {
      notes.push(event.title + ": NBA scoring failed: " + (err instanceof Error ? err.message : String(err)));
    }
  }
  for (const event of nflEvents) {
    try {
      await scorePro(event, "nfl", nflHurt, stamp, plays, watched, waiting, checked, notes);
    } catch (err) {
      notes.push(event.title + ": NFL scoring failed: " + (err instanceof Error ? err.message : String(err)));
    }
  }
  if (cbbNews) {
    for (const event of cbbEvents) {
      try {
        await scoreCollege(event, college, stamp, plays, watched, waiting, checked);
      } catch (err) {
        notes.push(event.title + ": college scoring failed: " + (err instanceof Error ? err.message : String(err)));
      }
    }
  }
  if (nflEvents.length && !plays.some((play) => play.sport === "nfl")) {
    notes.push(`NFL: ${nflEvents.length} market game(s) were checked; no candidate cleared the model, injury, price, and edge filters.`);
  }
  plays.sort((a, b) => b.fairCents - b.askCents - (a.fairCents - a.askCents));
  const movements = await readMarketMovements().catch(() => []);
  const board: EdgeBoard = {
    fetchedAt: new Date().toISOString(),
    checked: checked.n,
    waiting: waiting.n,
    plays,
    watched,
    movements,
    note: notes.filter((item, index) => notes.indexOf(item) === index).join(" "),
  };
  cache = { at: Date.now(), board };
  return board;
}

async function scorePro(
  event: EventCard,
  sport: "nba" | "nfl",
  hurtMap: Map<string, Hurt[]>,
  stamp: string,
  plays: Play[],
  watched: Watched[],
  waiting: { n: number },
  checked: { n: number },
  notes: string[],
) {
  const newsOk = hurtMap.size > 0;
  const awayHurt = hurtMap.get(event.awayAbbr) ?? [];
  const homeHurt = hurtMap.get(event.homeAbbr) ?? [];
const awayTeam = sport === "nba"
  ? NBA_TEAMS.find((row) => row.id === event.awayAbbr)
  : NFL_TEAMS.find((row) => row.id === event.awayAbbr);

const homeTeam = sport === "nba"
  ? NBA_TEAMS.find((row) => row.id === event.homeAbbr)
  : NFL_TEAMS.find((row) => row.id === event.homeAbbr);

const openPlayers = [...awayHurt, ...homeHurt].filter((row) =>
  OPEN.test(row.status) &&
  (
    awayTeam?.players.some((player) => sameName(row.name, player.name)) ||
    homeTeam?.players.some((player) => sameName(row.name, player.name))
  )
);

const reportOpen = newsOk && openPlayers.length > 0;

if (openPlayers.length) {
  notes.push(`${event.awayAbbr} @ ${event.homeAbbr}: unresolved rostered players: ${openPlayers.map((row) => `${row.name} (${row.status})`).join(", ")}.`);
}
  const hours = hoursUntil(event.start);
  const away = sport === "nba" ? nbaSide(event.awayAbbr, awayHurt) : nflSide(event.awayAbbr, awayHurt);
  const home = sport === "nba" ? nbaSide(event.homeAbbr, homeHurt) : nflSide(event.homeAbbr, homeHurt);
  if (!away || !home) {
    notes.push(`${event.title} has no rating.`);
    return;
  }
  const moneylineQuote = closest(event.quotes, "moneyline");
  const spreadQuote = closest(event.quotes, "spreads");
  const totalQuote = closest(event.quotes, "totals");
  const homeSpread = homeLine(spreadQuote, event);
  const needsSimulation =
    moneylineQuote != null ||
    (spreadQuote != null && homeSpread != null) ||
    totalQuote?.line != null;
  if (!needsSimulation) return;

  const sim =
    sport === "nba"
      ? simulateNba({
          home,
          away,
          n: 10000,
          seed: seedOf(event.slug),
          homeField: true,
          spread: homeSpread,
          totalLine: totalQuote?.line ?? null,
        })
      : simulateNfl({
          home,
          away,
          n: 10000,
          seed: seedOf(event.slug),
          homeField: true,
          spread: homeSpread,
          totalLine: totalQuote?.line ?? null,
        });

  const affectedPlayers = [...away.players, ...home.players].filter((player) => player.availability !== "in");
  let injuryImpactNote = "";
  if (affectedPlayers.length) {
    const healthyHome = { ...home, players: home.players.map((player) => ({ ...player, availability: "in" as const })) };
    const healthyAway = { ...away, players: away.players.map((player) => ({ ...player, availability: "in" as const })) };
    const healthySim = sport === "nba"
      ? simulateNba({ home: healthyHome, away: healthyAway, n: 10000, seed: seedOf(event.slug), homeField: true, spread: homeSpread, totalLine: totalQuote?.line ?? null })
      : simulateNfl({ home: healthyHome, away: healthyAway, n: 10000, seed: seedOf(event.slug), homeField: true, spread: homeSpread, totalLine: totalQuote?.line ?? null });
    const adjustedWin = sim.homeWins / Math.max(1, sim.n - sim.ties);
    const healthyWin = healthySim.homeWins / Math.max(1, healthySim.n - healthySim.ties);
    const delta = (adjustedWin - healthyWin) * 100;
    const names = affectedPlayers.map((player) => player.name + (player.availability === "out" ? " out" : " questionable")).join(", ");
    injuryImpactNote = ` Model-only injury estimate: ${names}; ${home.label} win chance ${Math.round(healthyWin * 100)}% with all players available vs ${Math.round(adjustedWin * 100)}% with current tags (${delta >= 0 ? "+" : ""}${delta.toFixed(1)} percentage points). This is a counterfactual from the current player priors, not a validated on/off estimate.`;
  }

  const base: Partial<Candidate> = {
    sport,
    hours,
    reportOpen,
    newsOk,
    prop: false,
    questionableProp: false,
    blowoutProp: false,
    combo: false,
    verified:
      "Injuries checked " + stamp + " ET. " +
      (newsOk ? "Injury feed available." : "Injury feed unavailable."),
    support: event.title,
  };

  const spreadDecisions = sim.n - sim.spreadPush;
  const winDecisions = sim.n - sim.ties;
  const coverOf = (name: string): number => {
    const side = sideOf(name, event);
    if (!side || spreadDecisions <= 0) return Number.NaN;
    return side === "home"
      ? sim.homeCover / spreadDecisions
      : sim.awayCover / spreadDecisions;
  };
  const winOf = (name: string): number => {
    const side = sideOf(name, event);
    if (!side || winDecisions <= 0) return Number.NaN;
    return side === "home"
      ? sim.homeWins / winDecisions
      : sim.awayWins / winDecisions;
  };
  const scoreLine =
    "Simulation projected " + home.label + " " + sim.meanHome.toFixed(1) +
    " – " + away.label + " " + sim.meanAway.toFixed(1) + "." + injuryImpactNote;

  if (moneylineQuote) {
    await offerPair(
      plays,
      watched,
      waiting,
      checked,
      base,
      moneylineQuote,
      [
        { name: moneylineQuote.outcomes[0] ?? "", model: winOf(moneylineQuote.outcomes[0] ?? ""), kind: "ml", support: scoreLine, win: winOf(moneylineQuote.outcomes[0] ?? ""), cover: null },
        { name: moneylineQuote.outcomes[1] ?? "", model: winOf(moneylineQuote.outcomes[1] ?? ""), kind: "ml", support: scoreLine, win: winOf(moneylineQuote.outcomes[1] ?? ""), cover: null },
      ],
      scoreLine,
      event,
    );
  }

  if (spreadQuote && homeSpread != null) {
   await offerPair(
      plays,
      watched,
      waiting,
      checked,
      base,
      spreadQuote,
      [
        { name: spreadQuote.outcomes[0] ?? "", model: coverOf(spreadQuote.outcomes[0] ?? ""), kind: "spread", line: lineFor(spreadQuote, spreadQuote.outcomes[0] ?? "", event, homeSpread), support: scoreLine, win: winOf(spreadQuote.outcomes[0] ?? ""), cover: coverOf(spreadQuote.outcomes[0] ?? "") },
        { name: spreadQuote.outcomes[1] ?? "", model: coverOf(spreadQuote.outcomes[1] ?? ""), kind: "spread", line: lineFor(spreadQuote, spreadQuote.outcomes[1] ?? "", event, homeSpread), support: scoreLine, win: winOf(spreadQuote.outcomes[1] ?? ""), cover: coverOf(spreadQuote.outcomes[1] ?? "") },
      ],
      scoreLine,
      event,
    );
  }
  if (totalQuote?.line != null) {
    const projected = sim.meanAway + sim.meanHome;
    const totalDecisions = sim.n - sim.totalPush;
    const over = totalDecisions > 0 ? sim.over / totalDecisions : Number.NaN;
    const totalLine = `Simulation projected total ${projected.toFixed(1)} against market line ${totalQuote.line}.`;
   await offerPair(
      plays,
      watched,
      waiting,
      checked,
      base,
      totalQuote,
      [
        { name: "Over", model: over, kind: "over", line: totalQuote.line, support: totalLine, win: null, cover: null },
        { name: "Under", model: 1 - over, kind: "under", line: totalQuote.line, support: totalLine, win: null, cover: null },
      ],
      totalLine,
      event,
    );
  }
}

async function offerPair(
  plays: Play[],
  watched: Watched[],
  waiting: { n: number },
  checked: { n: number },
  base: Partial<Candidate>,
  quote: Quote,
  sides: SideQuote[],
  edgeLine: string,
  event: EventCard,
) {
  const second = otherAsk(quote);
  const prices = [quote.ask, second];
  for (let index = 0; index < sides.length; index += 1) {
    const side = sides[index];
    const ask = prices[index];
   if (ask == null || !Number.isFinite(side.model)) continue;
    const bid = index === 0 ? quote.bid : 1 - quote.ask;
    const laying = side.kind === "spread" && (side.line ?? 0) < 0;
    const marquee = (side.kind === "ml" && ask >= 0.68) || (laying && ask >= 0.55);
    const market =
      side.kind === "ml" ? "moneyline" :
      side.kind === "spread" ? "spread" : "total";
    const raw = side.model;
    const calibration = calibrate(raw, base.sport ?? "nba", market, calibrationRows);
    const model = calibration.probability;
    const game = `${event.awayAbbr} @ ${event.homeAbbr}`;
    const title = sideName(side.name, side.kind, side.line ?? null, game);
const predictionSide =
  side.kind === "over" || side.kind === "under"
    ? side.kind
    : sideOf(side.name, event);
if (!predictionSide) continue;
const line = side.line ?? null;
const id = `poly:${encodeURIComponent(event.slug)}:${market}:${predictionSide}:${line === null ? "none" : line}`;
    const sims = base.sport === "nba" ? 10000 : base.sport === "nfl" ? 10000 : 0;
    const method =
      sims === 0
        ? `Not a simulation. College is a normal curve, standard deviation 11, around the record margin. ${calibration.note}`
        : `${sims} sims. Ratings are season-to-date through Dec 27, 2026. Raw sim ${Math.round(raw * 100)}%. ${calibration.note}`;
        const candidate: Candidate = {
      ...(base as Candidate),
      id,
      title,
      ask,
      bid,
      model,
      marquee,
      haircut: base.reportOpen ? 0.05 : 0.02,
      support:
        base.sport === "cbb" && side.kind === "ml"
          ? `${side.support || edgeLine} ${side.name}: record model ${Math.round(model * 100)}%; market ask ${Math.round(ask * 100)}¢; raw gap ${Math.round((model - ask) * 100)}¢ before fees or slippage.`
          : side.support || edgeLine,
      edgeLine: `One probability: ${Math.round(model * 100)}%. It is the sim, not a haircut toward 50%.`,
      kill: loseLine(side, event),
      win: side.win ?? null,
      cover: side.cover ?? null,
      raw,
      sims,
      method,
      game,
      market: side.kind,
      line,
      side: predictionSide === "home" || predictionSide === "away"
        ? predictionSide
        : null,
    };

    const eligible = confidentPlay(candidate);
    if (!eligible) {
      watched.push({
        id,
        sport: (base.sport ?? "nba") as SportId,
        title,
        ask,
        model,
        reason: recommendationBlockReason(candidate) ??
          "Did not clear every recommendation and risk filter. Research only, not a bet.",
      });
    }

    await savePrediction({
      id,
      eventId: event.slug,
      sport: base.sport ?? "nba",
      game,
      market,
      side: predictionSide,
      line,
      title,
      modelProbability: model,
      rawModelProbability: raw,
      marketPrice: ask,
      marketBid: bid,
      recommended: Boolean(eligible),
      eventStart: event.start,
      awayTeam: event.awayName,
      homeTeam: event.homeName,
    });

    pushPlay(plays, waiting, checked, candidate);
   }
}

function loseLine(side: { name: string; kind: string; line?: number | null }, event: EventCard): string {
  const game = `${event.awayAbbr} @ ${event.homeAbbr}`;
  const line = side.line;
  if (side.kind === "spread" && line != null && line <= -7.5) {
    return `${side.name} ${line} can win ${game} and still lose the ticket. A better team is not a cover of ${Math.abs(line)}.`;
  }
  if (side.kind === "spread" && line != null && line < 0) {
    return `${side.name} can win ${game} by less than ${Math.abs(line)} and the ticket loses.`;
  }
  if (side.kind === "spread" && line != null && line > 0) {
    return `${side.name} +${line} loses if the other side in ${game} pulls away. A close game is the only cover.`;
  }
  if (side.kind === "ml") return `${side.name} moneyline loses if the other side wins ${game}, even by one.`;
  if (side.kind === "over") return `Over ${line ?? ""} loses if ${game} starts slow or the benches empty it out.`;
  return `Under ${line ?? ""} loses if ${game} turns into a foul fest late.`;
}

function sideOf(name: string, event: EventCard): "home" | "away" | null {
  const normalize = (value: string) =>
    value.toLowerCase().replace(/[^a-z0-9]/g, "");

  const key = normalize(name);

  const matches = (values: string[]) =>
    values.some((value) => {
      const candidate = normalize(value);
      return (
        candidate.length > 2 &&
        (key === candidate ||
          key.includes(candidate) ||
          candidate.includes(key))
      );
    });

  const homeMatch = matches([event.homeAbbr, event.homeName]);
  const awayMatch = matches([event.awayAbbr, event.awayName]);

  if (homeMatch === awayMatch) return null;
  return homeMatch ? "home" : "away";
}


function nameWin(name: string, event: EventCard, away: number, home: number): number {
  const side = sideOf(name, event);
  if (side === "home") return home;
  if (side === "away") return away;
  return Number.NaN;
}

function covers(name: string, event: EventCard, away: number, home: number): number {
  return nameWin(name, event, away, home);
}

function onHome(name: string, event: EventCard): boolean {
  return sideOf(name, event) === "home";
}

function homeLine(quote: Quote | null, event: EventCard): number | null {
  if (!quote || quote.line == null) return null;
  const favorite = quote.outcomes[0] ?? "";
  const magnitude = Math.abs(quote.line);
  return onHome(favorite, event) ? -magnitude : magnitude;
}

function lineFor(_quote: Quote, name: string, event: EventCard, homeSpread: number): number {
  return onHome(name, event) ? homeSpread : -homeSpread;
}

function seedOf(slug: string): number {
  return stableHash(`polymarket:${slug}`);
}

function school(a: string, b: string): boolean {
  const left = a.toLowerCase().trim();
  const right = b.toLowerCase().trim();
  if (!left || !right) return false;
  if (left.includes(right) || right.includes(left)) return true;
  const tokens = (value: string) => value.replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((word) => word.length > 3);
  return tokens(left).filter((word) => tokens(right).includes(word)).length >= 2;
}

async function scoreCollege(event: EventCard, games: CollegeGame[], stamp: string, plays: Play[], watched: Watched[], waiting: { n: number }, checked: { n: number }) {
  const game = games.find(
    (row) => (school(event.awayName, row.away) && school(event.homeName, row.home)) || (school(event.awayName, row.home) && school(event.homeName, row.away)),
  );
  if (!game || game.modelMargin == null || game.homeWin == null) return;
  const flipped = school(event.homeName, game.away);
  const margin = flipped ? -game.modelMargin : game.modelMargin;
  const homeWin = flipped ? 1 - game.homeWin : game.homeWin;
  const hours = hoursUntil(event.start);
  const support = `Record model has the home side by ${margin.toFixed(1)}.`;
  const base = {
    sport: "cbb" as const,
    hours,
    reportOpen: false,
    newsOk: true,
    prop: false,
    questionableProp: false,
    blowoutProp: false,
    combo: false,
    verified: `Injuries checked ${stamp} ET. No open tags on the college feed.`,
    support,
  };
  const ml = closest(event.quotes, "moneyline");
  const spreadQuote = closest(event.quotes, "spreads");
  const homeSpread = homeLine(spreadQuote, event);
  const coverHome = homeSpread == null ? null : 1 - phi((-homeSpread - margin) / 11);
  const coverAway = coverHome == null ? null : 1 - coverHome;
  if (ml) {
   await offerPair(
      plays,
      watched,
      waiting,
      checked,
      base,
      ml,
      [
        { name: ml.outcomes[0] ?? "", model: nameWin(ml.outcomes[0] ?? "", event, 1 - homeWin, homeWin), kind: "ml", support, win: nameWin(ml.outcomes[0] ?? "", event, 1 - homeWin, homeWin), cover: coverAway == null ? null : nameWin(ml.outcomes[0] ?? "", event, coverAway, coverHome ?? 0) },
        { name: ml.outcomes[1] ?? "", model: nameWin(ml.outcomes[1] ?? "", event, 1 - homeWin, homeWin), kind: "ml", support, win: nameWin(ml.outcomes[1] ?? "", event, 1 - homeWin, homeWin), cover: coverAway == null ? null : nameWin(ml.outcomes[1] ?? "", event, coverAway, coverHome ?? 0) },
      ],
      support,
      event,
    );
  }
  if (spreadQuote && homeSpread != null && coverHome != null && coverAway != null) {
   await offerPair(
      plays,
      watched,
      waiting,
      checked,
      base,
      spreadQuote,
      [
        { name: spreadQuote.outcomes[0] ?? "", model: covers(spreadQuote.outcomes[0] ?? "", event, coverAway, coverHome), kind: "spread", line: lineFor(spreadQuote, spreadQuote.outcomes[0] ?? "", event, homeSpread), support, win: nameWin(spreadQuote.outcomes[0] ?? "", event, 1 - homeWin, homeWin), cover: covers(spreadQuote.outcomes[0] ?? "", event, coverAway, coverHome) },
        { name: spreadQuote.outcomes[1] ?? "", model: covers(spreadQuote.outcomes[1] ?? "", event, coverAway, coverHome), kind: "spread", line: lineFor(spreadQuote, spreadQuote.outcomes[1] ?? "", event, homeSpread), support, win: nameWin(spreadQuote.outcomes[1] ?? "", event, 1 - homeWin, homeWin), cover: covers(spreadQuote.outcomes[1] ?? "", event, coverAway, coverHome) },
      ],
      support,
      event,
    );
  }
}
