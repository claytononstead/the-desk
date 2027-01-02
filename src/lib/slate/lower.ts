import { simulateTennis, type TennisTour } from "@/lib/sim/tennis";
import { playerRate, servePoint as pointOnServe, type Surface } from "@/lib/sim/tennis-book";
import type { TennisRow } from "@/lib/slate/tennis";
import { loadWtaHistory, womanForm } from "@/lib/slate/wta-history";
import { loadMenItfHistory, menItfForm } from "@/lib/slate/itf-history";

type Json = Record<string, unknown>;

const HARD = new Set(["monastir", "pune", "waco", "sharm", "heraklion", "antalya", "tampa", "orlando", "melbourne"]);
const CLAY = new Set(["tucuman", "buenos", "antwerp", "prague"]);

type Listed = {
  level: string;
  place: string;
  a: string;
  b: string;
  askA: number | null;
  askB: number | null;
  liquidity: number;
  spread: number;
  updated: number | null;
};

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

function lastName(name: string): string {
  return name.split(" ").filter(Boolean).at(-1)?.toLowerCase() ?? name.toLowerCase();
}

function norm(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function search(query: string): Promise<Listed[]> {
  try {
    const res = await fetch(`https://gamma-api.polymarket.com/public-search?q=${encodeURIComponent(query)}&limit_per_type=20`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { events?: Json[] };
    const out: Listed[] = [];
    for (const event of data.events ?? []) {
      if (event.closed === true) continue;
      const title = String(event.title ?? "");
      const matched = title.match(/^(UTR|[MW]\d+)\s*([^:]*):\s*(.+?)\s+vs\.?\s+(.+)$/i);
      if (!matched) continue;
      const markets = Array.isArray(event.markets) ? (event.markets as Json[]) : [];
      const market = markets.find((row) => !row.sportsMarketType || row.sportsMarketType === "moneyline") ?? markets[0];
      if (!market || market.closed === true) continue;
      const outcomes = asList(market.outcomes);
      const ask = Number(market.bestAsk);
      const bid = Number(market.bestBid);
      const liquidity = Number(market.liquidityNum ?? market.liquidity ?? 0);
      const updated = Date.parse(String(market.updatedAt ?? ""));
      if (!Number.isFinite(ask) || ask <= 0.02 || ask >= 0.98) continue;
      const first = outcomes[0]?.toLowerCase() ?? "";
      const a = matched[3]?.trim() ?? "";
      const b = matched[4]?.trim() ?? "";
      const names = outcomes.join(" ").toLowerCase();
      if (!names.includes(lastName(a)) || !names.includes(lastName(b))) continue;
      out.push({
        level: (matched[1] ?? "").toUpperCase(),
        place: (matched[2] ?? "").trim().toLowerCase(),
        a,
        b,
        askA: first.includes(lastName(a)) && !first.includes(lastName(b)) ? ask : null,
        askB: first.includes(lastName(b)) && !first.includes(lastName(a)) ? ask : null,
        liquidity: Number.isFinite(liquidity) ? liquidity : 0,
        spread: Number.isFinite(ask) && Number.isFinite(bid) ? ask - bid : 1,
        updated: Number.isFinite(updated) ? updated : null,
      });
    }
    return out;
  } catch {
    return [];
  }
}

type Rated = { utr: number; decimals: boolean; gender: "Male" | "Female" };

async function lookup(name: string): Promise<Rated | null> {
  try {
    const res = await fetch(`https://api.utrsports.net/v2/search/players?query=${encodeURIComponent(name)}&top=5`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { hits?: { source?: Json }[] };
    const want = norm(name);
    for (const hit of data.hits ?? []) {
      const source = hit.source;
      if (!source || norm(String(source.displayName ?? "")) !== want) continue;
      const utr = Number(source.singlesUtr);
      if (source.ratingStatusSingles !== "Rated" || !Number.isFinite(utr) || utr < 4 || utr > 17) return null;
      const gender = source.gender === "Female" ? "Female" : source.gender === "Male" ? "Male" : null;
      if (!gender) return null;
      return { utr, decimals: source.showDecimals === true, gender };
    }
  } catch {
    return null;
  }
  return null;
}

function surfaceOf(place: string): Surface | "" {
  const city = place.split(/\s+/)[0] ?? "";
  if (HARD.has(city)) return "Hard";
  if (CLAY.has(city)) return "Clay";
  return "";
}

function rowOf(match: Listed, left: Rated | null, right: Rated | null): TennisRow | null {
  const women = match.level.startsWith("W") || (left?.gender === "Female" && right?.gender === "Female");
  const men = match.level.startsWith("M") || (left?.gender === "Male" && right?.gender === "Male");
  if (women === men) return null;
  const tourName = match.level === "UTR" ? (women ? "UTR women" : "UTR men") : women ? "ITF women" : "ITF men";
  const tour: TennisTour = women ? "wta" : "atp";
  const surface = surfaceOf(match.place);
  const chartA = surface ? playerRate(match.a, surface, tour) : null;
  const chartB = surface ? playerRate(match.b, surface, tour) : null;
  const charted = Boolean(chartA?.usable && chartB?.usable);
  const blocks: string[] = [];
  const formA = women && surface ? womanForm(match.a, surface) : !women && surface ? menItfForm(match.a, surface) : null;
  const formB = women && surface ? womanForm(match.b, surface) : !women && surface ? menItfForm(match.b, surface) : null;
  const blocks: string[] = [];
  if (!charted) {
    const tourLabel = women ? "women ITF" : "men ITF";
    const thin = !formA || !formB
      ? `No usable ${tourLabel} result history for both players since November 15. UTR is not used as a match history.`
      : Math.min(formA.played, formB.played) < 4
        ? `Only ${Math.min(formA.played, formB.played)} finished ${surface?.toLowerCase() ?? "surface"} matches for the less-active player since November 15.`
        : "Recent results provide context only; they are not serve and return points or a win probability.";
    blocks.unshift(thin);
  }
  if (!surface) blocks.push("Surface is not known.");
  if (charted && (!left || !right || !left.decimals || !right.decimals)) blocks.push("The public UTR is incomplete, so it cannot check the point rates.");
  if (left && right && left.gender !== right.gender) blocks.push("The two ratings are not the same draw.");
  if (match.liquidity < 250) blocks.push("The book is too thin to call the ask executable.");
  if (match.spread > 0.06) blocks.push("The bid-ask gap is too wide.");
  if (match.updated == null || Date.now() - match.updated > 6 * 60 * 60 * 1000) blocks.push("The ask looks stale.");
  const base = women ? 0.56 : 0.62;
  const serveA = charted && chartA && chartB ? pointOnServe(chartA, chartB, tour) : base;
  const serveB = charted && chartA && chartB ? pointOnServe(chartB, chartA, tour) : base;
  const sim = charted ? simulateTennis({ tour, n: 20000, seed: norm(match.a).length * 100 + norm(match.b).length, bestOf: 3, serveA, serveB }) : null;
  let win = sim ? sim.win : 0.5;
  if (!charted) win = 0.5;
  const side = (model: number, ask: number | null) => {
    if (ask == null || ask < 0.08 || ask > 0.92) return { model, ask: null as number | null, edge: null as number | null };
    return { model, ask, edge: model - ask };
  };
  const a = side(win, match.askA);
  const b = side(1 - win, match.askB);
  const pickB = b.edge != null && (a.edge == null || b.edge > a.edge);
  const chosen = pickB ? b : a;
  if (chosen.edge != null && chosen.edge > 0.15) blocks.push("That gap against the ask is too large to trust without a second price.");
  const read = formA && formB
    ? `${formA.line} Opponent: ${formB.line} Results are context only; the model still requires charted serve and return points.`
    : `No usable ${women ? "women ITF" : "men ITF"} result history for both players since November 15. UTR is not used as a win probability.`;
  return {
    tour: tourName,
    player: match.a,
    rank: 0,
    opponent: match.b,
    opponentRank: 0,
    win,
    pick: pickB ? match.b : match.a,
    pickModel: chosen.model,
    ask: chosen.ask,
    edge: chosen.edge,
    bet: charted && blocks.length === 0 && chosen.edge != null && chosen.edge >= 0.05 && chosen.edge <= 0.15,
    state: "pre",
    detail: "",
    settlement: "pending",
    winner: "",
    scheduled: true,
    surface: surface || "Unknown",
    bestOf: 3,
    read,
    block: blocks[0] ?? "",
  };
}

export async function loadLower(): Promise<TennisRow[]> {
  await Promise.all([loadWtaHistory().catch(() => undefined), loadMenItfHistory().catch(() => undefined)]);
  const found = (await Promise.all(["M15", "W15", "M25", "W25", "W35", "W50", "W75", "UTR"].map(search))).flat();
  const seen = new Set<string>();
  const matches = found.filter((match) => {
    const key = [norm(match.a), norm(match.b)].sort().join("|");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const names = [...new Set(matches.flatMap((match) => [match.a, match.b]))];
  const ratings = new Map<string, Rated | null>();
  for (let i = 0; i < names.length; i += 6) {
    const chunk = names.slice(i, i + 6);
    const got = await Promise.all(chunk.map(async (name) => [name, await lookup(name)] as const));
    for (const [name, rating] of got) ratings.set(norm(name), rating);
  }
  return matches
    .map((match) => rowOf(match, ratings.get(norm(match.a)) ?? null, ratings.get(norm(match.b)) ?? null))
    .filter((row): row is TennisRow => row != null)
    .slice(0, 24);
}
