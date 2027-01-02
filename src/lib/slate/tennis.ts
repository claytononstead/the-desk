import { simulateTennis, type TennisTour } from "../sim/tennis.ts";
import { loadTennisBook, playerRate, servePoint as pointOnServe, type Surface } from "../sim/tennis-book.ts";
import { loadLower } from "./lower.ts";

export type TennisEvent = {
  name: string;
  tour: string;
  start: string;
  end: string;
  drawn: number;
};

export type TennisRow = {
  tour: "ATP" | "WTA" | "ITF men" | "ITF women" | "UTR men" | "UTR women";
  player: string;
  rank: number;
  opponent: string;
  opponentRank: number;
  win: number;
  pick: string;
  pickModel: number;
  ask: number | null;
  edge: number | null;
  bet: boolean;
  state: "pre" | "in" | "post";
  detail: string;
  settlement: "pending" | "walkover" | "retirement" | "final";
  winner: string;
  scheduled: boolean;
  surface: string;
  bestOf: 3 | 5;
  read: string;
  block: string;
};

export type TennisSlate = {
  fetchedAt: string;
  source: string;
  note: string;
  events: TennisEvent[];
  rows: TennisRow[];
};

type Json = Record<string, unknown>;

async function getJson(url: string): Promise<Json> {
  const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Tennis feed ${res.status}`);
  return (await res.json()) as Json;
}

type Ranked = { name: string; rank: number; points: number };

type Pair = {
  tour: TennisTour;
  a: string;
  b: string;
  state: "pre" | "in" | "post";
  detail: string;
  winner: string;
  event: string;
  surface: Surface | "";
  bestOf: 3 | 5;
  standard: boolean;
};

function readRanks(payload: Json): Ranked[] {
  const rankings = payload.rankings as { ranks?: Json[] }[] | undefined;
  const ranks = rankings?.[0]?.ranks ?? [];
  const out: Ranked[] = [];
  for (const row of ranks) {
    const athlete = row.athlete as { displayName?: string } | undefined;
    const name = athlete?.displayName;
    const rank = Number(row.current);
    const points = Number(row.points);
    if (!name || !Number.isFinite(rank) || !Number.isFinite(points) || points <= 0) continue;
    out.push({ name, rank, points });
  }
  out.sort((a, b) => a.rank - b.rank);
  return out;
}

function day(iso: unknown): string {
  const text = String(iso ?? "");
  const date = text.slice(0, 10);
  return date || "Date not posted";
}

function readEvents(payload: Json, fallbackTour: string): { events: TennisEvent[]; pairs: Pair[] } {
  const events = (payload.events as Json[] | undefined) ?? [];
  const now = Date.now();
  const out: TennisEvent[] = [];
  const pairs: Pair[] = [];
  for (const event of events) {
    const end = Date.parse(String(event.endDate ?? ""));
    if (Number.isFinite(end) && end < now - 36 * 60 * 60 * 1000) continue;
    const groupings = (event.groupings as Json[] | undefined) ?? [];
    let drawn = 0;
    for (const group of groupings) {
      const grouping = group.grouping as { displayName?: string } | undefined;
      const label = `${grouping?.displayName ?? ""}`.toLowerCase();
      if (label.includes("double")) continue;
      const tour: TennisTour = label.includes("women") ? "wta" : label.includes("men") ? "atp" : fallbackTour === "WTA" ? "wta" : "atp";
      const comps = (group.competitions as Json[] | undefined) ?? [];
      for (const comp of comps) {
        const status = (comp.status as Json | undefined)?.type as Json | undefined;
        const state = String(status?.state ?? "pre");
        const detail = String(status?.shortDetail ?? status?.detail ?? status?.description ?? "");
        const players = (comp.competitors as Json[] | undefined) ?? [];
        const names = players.map((player) => {
          const athlete = player.athlete as { displayName?: string } | undefined;
          return athlete?.displayName ?? "";
        });
        if (names.length < 2 || names.some((name) => !name || name === "TBD" || name === "Bye" || name.includes("/"))) continue;
        drawn += 1;
        if (pairs.length < 16 && (fallbackTour === "WTA" ? tour === "wta" : tour === "atp")) {
          const winnerIndex = players.findIndex((player) => player.winner === true);
          pairs.push({
            tour,
            a: names[0] ?? "",
            b: names[1] ?? "",
            state: state === "in" || state === "post" ? state : "pre",
            detail,
            winner: winnerIndex === 0 ? (names[0] ?? "") : winnerIndex === 1 ? (names[1] ?? "") : "",
            event: String(event.shortName ?? event.name ?? ""),
            surface: eventSurface(String(event.shortName ?? event.name ?? "")),
            bestOf: Number(((comp.format as Json | undefined)?.regulation as Json | undefined)?.periods) === 5 ? 5 : 3,
            standard: !/next gen/i.test(String(event.shortName ?? event.name ?? "")),
          });
        }
      }
    }
    out.push({
      name: String(event.shortName ?? event.name ?? "Tournament"),
      tour: fallbackTour,
      start: day(event.date),
      end: day(event.endDate),
      drawn,
    });
  }
  return { events: out, pairs };
}

function settlementOf(detail: string, state: string): TennisRow["settlement"] {
  const text = detail.toLowerCase();
  if (/walkover|walk over|\bw\/o\b/.test(text)) return "walkover";
  if (/retir/.test(text)) return "retirement";
  if (state === "post") return "final";
  return "pending";
}

function eventSurface(name: string): Surface | "" {
  const text = name.toLowerCase();
  if (/australian|us open|indian wells|miami|cincinnati|canada|montreal|toronto|shanghai|beijing|paris|vienna|basel|tokyo|next gen|atp finals|wta finals|dubai|doha|adelaide|brisbane|auckland/.test(text)) return "Hard";
  if (/roland|french|madrid|rome|monte|barcelona|hamburg|rio|buenos|estoril|lyon|geneva|bastad|umag|kitzbuhel|gstaad/.test(text)) return "Clay";
  if (/wimbledon|halle|queen|s-hertogenbosch|mallorca|eastbourne|stuttgart|bad homburg|newport/.test(text)) return "Grass";
  return "";
}

function project(tour: TennisTour, player: Ranked, opponent: Ranked, pair: Pair, askA: number | null, askB: number | null): TennisRow {
  const surface = pair.surface;
  const bestOf: 3 | 5 = tour === "wta" ? 3 : pair.bestOf;
  const a = surface ? playerRate(player.name, surface, tour) : null;
  const b = surface ? playerRate(opponent.name, surface, tour) : null;
  const blocks: string[] = [];
  if (!surface) blocks.push("Surface is not known, so hard-court points are not used on it.");
  if (!pair.standard) blocks.push("This event does not use standard sets.");
  if (!a?.usable || !b?.usable) blocks.push("Serve and return sample on this surface is too small. Rankings are not used as strength.");
  if (a?.fatigue || b?.fatigue) blocks.push("Short rest or a crowded week. Match length is not in the feed.");
  const serveA = a && b ? pointOnServe(a, b, tour) : 0.62;
  const serveB = a && b ? pointOnServe(b, a, tour) : 0.62;
  const sim = simulateTennis({ tour, n: 50000, seed: player.rank * 1000 + opponent.rank, bestOf, serveA, serveB });
  let win = sim.win;
  if (blocks.length) win = 0.5 + (win - 0.5) * 0.35;
  const settlement = settlementOf(pair.detail, pair.state);
  const sideA = sideValue(win, askA);
  const sideB = sideValue(1 - win, askB);
  const pick = sideB.edge != null && (sideA.edge == null || sideB.edge > sideA.edge) ? "b" : "a";
  const chosen = pick === "a" ? sideA : sideB;
  if (chosen.ask != null && (chosen.ask < 0.08 || chosen.ask > 0.92)) blocks.push("An ask that far from even is not treated as a clean price.");
  if (chosen.edge != null && chosen.edge > 0.15) blocks.push("That gap against the ask is too large without a second price.");
  const open = pair.state === "pre" && settlement === "pending";
  const read = !a || !b || !surface
    ? "No surface serve and return sample. Nothing is filled in from the ranking list."
    : `${surface}, best of ${bestOf}. ${player.name.split(" ").slice(-1)} wins ${Math.round(a.first == null ? a.serve * 100 : a.first * 100)}% of charted first-serve points and ${Math.round(a.ret * 100)}% of return points on ${surface}. ${opponent.name.split(" ").slice(-1)} is ${Math.round(b.serve * 100)}% on serve points. Old meetings do not move this. The market ask is the comparison, not the ranking.`;
  return {
    tour: tour === "atp" ? "ATP" : "WTA",
    player: player.name,
    rank: player.rank,
    opponent: opponent.name,
    opponentRank: opponent.rank,
    win,
    pick: pick === "a" ? player.name : opponent.name,
    pickModel: chosen.model,
    ask: chosen.ask,
    edge: chosen.edge,
    bet: open && blocks.length === 0 && chosen.edge != null && chosen.edge >= 0.04 && chosen.edge <= 0.15,
    state: pair.state,
    detail: pair.detail,
    settlement,
    winner: pair.winner,
    scheduled: true,
    surface: surface || "Unknown",
    bestOf,
    read,
    block: blocks[0] ?? "",
  };
}

function sideValue(model: number, ask: number | null): { model: number; ask: number | null; edge: number | null } {
  if (ask == null || ask <= 0.01 || ask >= 0.99) return { model, ask: null, edge: null };
  return { model, ask, edge: model - ask };
}

let cache: { at: number; slate: TennisSlate } | null = null;

function windowDates(): string {
  const et = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
  const stamp = (date: Date) => `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
  const end = new Date(et);
  end.setDate(end.getDate() + 3);
  return `${stamp(et)}-${stamp(end)}`;
}

function lastName(name: string): string {
  return name.split(" ").filter(Boolean).at(-1)?.toLowerCase() ?? name.toLowerCase();
}

function asList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch {
      return [];
    }
  }
  return [];
}

async function matchAsk(a: string, b: string): Promise<{ askA: number | null; askB: number | null }> {
  const empty = { askA: null, askB: null };
  try {
    const data = await getJson(`https://gamma-api.polymarket.com/public-search?q=${encodeURIComponent(`${lastName(a)} ${lastName(b)}`)}`);
    const events = Array.isArray(data.events) ? (data.events as Json[]) : [];
    for (const event of events) {
      if (event.closed === true) continue;
      const markets = Array.isArray(event.markets) ? (event.markets as Json[]) : [];
      for (const market of markets) {
        if (market.closed === true) continue;
        const type = String(market.sportsMarketType ?? "");
        if (type && type !== "moneyline") continue;
        const outcomes = asList(market.outcomes);
        const text = `${String(market.question ?? "")} ${outcomes.join(" ")}`.toLowerCase();
        if (!text.includes(lastName(a)) || !text.includes(lastName(b))) continue;
        const ask = Number(market.bestAsk);
        if (!Number.isFinite(ask)) continue;
        const first = outcomes[0]?.toLowerCase() ?? "";
        const askA = first.includes(lastName(a)) ? ask : null;
        const askB = first.includes(lastName(b)) ? ask : null;
        return { askA, askB };
      }
    }
  } catch {
    return empty;
  }
  return empty;
}

export async function buildTennis(): Promise<TennisSlate> {
  if (cache && Date.now() - cache.at < 10 * 60 * 1000) return cache.slate;
  const dates = windowDates();
  const lowerPromise = loadLower().catch(() => [] as TennisRow[]);
  const atpRanks = await getJson("https://site.api.espn.com/apis/site/v2/sports/tennis/atp/rankings");
  const wtaRanks = await getJson("https://site.api.espn.com/apis/site/v2/sports/tennis/wta/rankings");
  const atpBoard = await getJson(`https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard?dates=${dates}`).catch(() => ({ events: [] }) as Json);
  const wtaBoard = await getJson(`https://site.api.espn.com/apis/site/v2/sports/tennis/wta/scoreboard?dates=${dates}`).catch(() => ({ events: [] }) as Json);
  const atp = readEvents(atpBoard, "ATP");
  const wta = readEvents(wtaBoard, "WTA");
  const events = [...atp.events, ...wta.events];
  const seen = new Set<string>();
  const unique = events.filter((event) => {
    const key = `${event.tour}:${event.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const atpList = readRanks(atpRanks);
  const wtaList = readRanks(wtaRanks);
  await loadTennisBook().catch(() => undefined);
  const byName = (list: Ranked[], name: string) => list.find((row) => row.name.toLowerCase() === name.toLowerCase());
  const scheduled: TennisRow[] = [];
  for (const pair of [...atp.pairs, ...wta.pairs]) {
    const list = pair.tour === "atp" ? atpList : wtaList;
    const player = byName(list, pair.a);
    const opponent = byName(list, pair.b);
    if (!player || !opponent) continue;
    const quote = await matchAsk(pair.a, pair.b);
    scheduled.push(project(pair.tour, player, opponent, pair, quote.askA, quote.askB));
  }
  const lower = await lowerPromise;
  const slate: TennisSlate = {
    fetchedAt: new Date().toISOString(),
    source: "ESPN rankings and Polymarket asks",
    note: "Match winners only. A missing serve sample is not a probability. Lower-level men's ITF recent form uses the optional Cito results feed (set CITO_API_KEY); without it, those matches remain pass-only. ITF and UTR without charted serve and return points are not bets. Spreads are not on this board.",
    events: unique,
    rows: [...scheduled, ...lower],
  };
  cache = { at: Date.now(), slate };
  return slate;
}
