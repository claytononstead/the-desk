import { devigPair, formatAmerican, parseAmerican, toDecimal } from "@/lib/desk/price";
import { mulberry32, stableHash } from "@/lib/sim/rng";
import type { PropMarket, PropLine } from "@/lib/slate/build";

export type NflGameLog = {
  date: string;
  opponent: string;
  passYds: number | null;
  passAttempts: number | null;
  completions: number | null;
  passTds: number | null;
  interceptions: number | null;
  rushYds: number | null;
  rushAttempts: number | null;
  rushTds: number | null;
  recYds: number | null;
  receptions: number | null;
  targets: number | null;
  recTds: number | null;
};

export type NflPropPick = {
  id: string;
  player: string;
  market: string;
  side: "over" | "under";
  line: number;
  projection: number;
  probability: number;
  marketProbability: number;
  edge: number;
  price: string;
  fairPrice: string;
  evPer100: number;
  sample: number;
  recentMean: number;
  recentHitRate: number;
  note: string;
};

type StatKey = keyof Pick<NflGameLog,
  "passYds" | "passAttempts" | "completions" | "passTds" | "interceptions" |
  "rushYds" | "rushAttempts" | "rushTds" | "recYds" | "receptions" | "targets" | "recTds"
>;

const MARKET_STATS: { pattern: RegExp; key: StatKey; touchdown: boolean }[] = [
  { pattern: /passing yards|pass yards/i, key: "passYds", touchdown: false },
  { pattern: /passing attempts|pass attempts/i, key: "passAttempts", touchdown: false },
  { pattern: /completions|pass completions/i, key: "completions", touchdown: false },
  { pattern: /passing touchdowns|pass touchdowns|pass tds/i, key: "passTds", touchdown: true },
  { pattern: /interceptions thrown|passing interceptions|interceptions/i, key: "interceptions", touchdown: true },
  { pattern: /rushing yards|rush yards/i, key: "rushYds", touchdown: false },
  { pattern: /rushing attempts|rush attempts|carries/i, key: "rushAttempts", touchdown: false },
  { pattern: /rushing touchdowns|rush touchdowns|rush tds/i, key: "rushTds", touchdown: true },
  { pattern: /receiving yards|rec yards/i, key: "recYds", touchdown: false },
  { pattern: /receptions|catches/i, key: "receptions", touchdown: false },
  { pattern: /targets/i, key: "targets", touchdown: false },
  { pattern: /receiving touchdowns|rec touchdowns|rec tds/i, key: "recTds", touchdown: true },
];

function normalize(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function indexOf(labels: string[], aliases: string[]): number {
  const normalized = labels.map(normalize);
  return normalized.findIndex((label) => aliases.some((alias) => label === normalize(alias)));
}

function numberOrNull(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function statAliases(key: StatKey): string[] {
  const aliases: Record<StatKey, string[]> = {
    passYds: ["passYds", "passingYards", "passYards", "YDS"],
    passAttempts: ["passAttempts", "passingAttempts", "ATT"],
    completions: ["completions", "CMP"],
    passTds: ["passTD", "passingTD", "passingTouchdowns", "TD"],
    interceptions: ["INT", "interceptions"],
    rushYds: ["rushYds", "rushingYards", "rushYards", "YDS"],
    rushAttempts: ["rushAttempts", "rushingAttempts", "carries", "CAR"],
    rushTds: ["rushTD", "rushingTD", "rushingTouchdowns", "TD"],
    recYds: ["recYds", "receivingYards", "YDS"],
    receptions: ["REC", "receptions", "catches"],
    targets: ["TGT", "TGTS", "targets"],
    recTds: ["recTD", "receivingTD", "receivingTouchdowns", "TD"],
  };
  return aliases[key];
}

/**
 * Parse ESPN's athlete game-log response. The stat columns differ by position;
 * callers must still reject a market when its required column is absent.
 */
export function parseNflGameLog(data: Record<string, unknown>, position = ""): NflGameLog[] {
  const labels = (Array.isArray(data.labels) ? data.labels : Array.isArray(data.names) ? data.names : []) as string[];
  if (!labels.length) return [];
  const all = (alias: string) => labels.map(normalize).flatMap((label, index) => label === normalize(alias) ? [index] : []);
  const first = (aliases: string[]) => indexOf(labels, aliases);
  const yds = all("YDS");
  const td = all("TD");
  const pos = position.toUpperCase();
  const indices: Record<StatKey, number> = {
    passYds: first(["passingYards", "passYards", ...(pos === "QB" ? ["YDS"] : [])]),
    passAttempts: first(["passAttempts", "passingAttempts", ...(pos === "QB" ? ["ATT"] : [])]),
    completions: first(["completions", ...(pos === "QB" ? ["CMP"] : [])]),
    passTds: first(["passingTouchdowns", "passTD", ...(pos === "QB" ? ["TD"] : [])]),
    interceptions: first(["interceptions", ...(pos === "QB" ? ["INT"] : [])]),
    rushYds: first(["rushingYards", "rushYards"]) >= 0 ? first(["rushingYards", "rushYards"]) : (["RB", "FB", "HB"].includes(pos) ? (yds[0] ?? -1) : -1),
    rushAttempts: first(["rushingAttempts", "rushAttempts", ...(["RB", "FB", "HB"].includes(pos) ? ["CAR", "ATT"] : [])]),
    rushTds: first(["rushingTouchdowns", "rushTD"]) >= 0 ? first(["rushingTouchdowns", "rushTD"]) : (["RB", "FB", "HB"].includes(pos) ? (td[0] ?? -1) : -1),
    recYds: first(["receivingYards", "recYards"]) >= 0 ? first(["receivingYards", "recYards"]) : (["RB", "FB", "HB"].includes(pos) ? (yds[1] ?? -1) : (["WR", "TE"].includes(pos) ? (yds[0] ?? -1) : -1)),
    receptions: first(["receptions", ...(pos !== "QB" ? ["REC"] : [])]),
    targets: first(["targets", "TGT", "TGTS"]),
    recTds: first(["receivingTouchdowns", "recTD"]) >= 0 ? first(["receivingTouchdowns", "recTD"]) : (["RB", "FB", "HB"].includes(pos) ? (td[1] ?? -1) : (["WR", "TE"].includes(pos) ? (td[0] ?? -1) : -1)),
  };
  // A generic YDS/TD label is only assigned when position disambiguates it.
  if (yds.length > 1 && !["RB", "FB", "HB"].includes(pos)) indices.recYds = -1;
  if (yds.length > 1 && ["RB", "FB", "HB"].includes(pos)) indices.passYds = -1;
  if (td.length > 1) {
    if (pos === "QB") { indices.rushTds = -1; indices.recTds = -1; }
    else if (["RB", "FB", "HB"].includes(pos)) { indices.passTds = -1; indices.recTds = -1; }
    else if (["WR", "TE"].includes(pos)) { indices.passTds = -1; indices.rushTds = -1; }
  }
  const seasonTypes = Array.isArray(data.seasonTypes) ? data.seasonTypes as Record<string, unknown>[] : [];
  const regular = seasonTypes.find((row) => /regular/i.test(String(row.displayName ?? ""))) ?? seasonTypes[0];
  const categories = Array.isArray(regular?.categories) ? regular.categories as Record<string, unknown>[] : [];
  const events = (data.events && typeof data.events === "object" ? data.events : {}) as Record<string, Record<string, unknown>>;
  const rows = new Map<string, NflGameLog>();
  for (const category of categories) {
    const games = Array.isArray(category.events) ? category.events as Record<string, unknown>[] : [];
    for (const game of games) {
      const eventId = String(game.eventId ?? "");
      if (!eventId || rows.has(eventId) || !Array.isArray(game.stats)) continue;
      const stats = game.stats as unknown[];
      const event = events[eventId] ?? {};
      const opponent = event.opponent && typeof event.opponent === "object" ? event.opponent as Record<string, unknown> : {};
      const values = {} as Record<StatKey, number | null>;
      for (const row of MARKET_STATS) {
        const idx = indices[row.key];
        values[row.key] = idx >= 0 ? numberOrNull(stats[idx]) : null;
      }
      rows.set(eventId, {
        date: String(event.gameDate ?? event.date ?? ""),
        opponent: String(opponent.abbreviation ?? ""),
        ...values,
      });
    }
  }
  return [...rows.values()].filter((row) => row.date).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 15);
}

export async function recentNflLog(id: string): Promise<NflGameLog[]> {
  if (!id) return [];
  try {
    const [response, profileResponse] = await Promise.all([
      fetch(
        `https://site.api.espn.com/apis/common/v3/sports/football/nfl/athletes/${encodeURIComponent(id)}/gamelog`,
        { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) },
      ),
      fetch(
        `https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/athletes/${encodeURIComponent(id)}?lang=en`,
        { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) },
      ).catch(() => null),
    ]);
    if (!response.ok) return [];
    let position = "";
    if (profileResponse?.ok) {
      const profile = await profileResponse.json() as Record<string, unknown>;
      const pos = profile.position && typeof profile.position === "object" ? profile.position as Record<string, unknown> : {};
      position = String(pos.abbreviation ?? pos.name ?? "");
    }
    return parseNflGameLog(await response.json() as Record<string, unknown>, position);
  } catch {
    return [];
  }
}

export function nflMarketStat(name: string): { key: StatKey; touchdown: boolean } | null {
  const row = MARKET_STATS.find((item) => item.pattern.test(name));
  return row ? { key: row.key, touchdown: row.touchdown } : null;
}

function pairLine(lines: PropLine[]): { line: number; over: string; under: string } | null {
  const grouped = new Map<number, { over: string[]; under: string[] }>();
  for (const row of lines) {
    const line = Number(row.line);
    if (!Number.isFinite(line) || !row.price || !row.side || parseAmerican(row.price) == null) continue;
    const group = grouped.get(line) ?? { over: [], under: [] };
    group[row.side].push(row.price);
    grouped.set(line, group);
  }
  let best: { line: number; over: string; under: string; vig: number } | null = null;
  for (const [line, sides] of grouped) {
    if (sides.over.length !== 1 || sides.under.length !== 1) continue;
    const over = sides.over[0]!;
    const under = sides.under[0]!;
    const overOdds = parseAmerican(over);
    const underOdds = parseAmerican(under);
    if (overOdds == null || underOdds == null) continue;
    const vig = devigPair(overOdds, underOdds).vig;
    if (!Number.isFinite(vig) || vig < 0) continue;
    if (!best || vig < best.vig) best = { line, over, under, vig };
  }
  return best ? { line: best.line, over: best.over, under: best.under } : null;
}

function fairAmerican(probability: number): string {
  if (probability <= 0.01 || probability >= 0.99) return "no fair price";
  const decimal = 1 / probability;
  const odds = decimal >= 2 ? Math.round((decimal - 1) * 100) : Math.round(-100 / (decimal - 1));
  return formatAmerican(odds);
}

function empiricalDistribution(values: number[], seed: number, draws = 10_000): number[] {
  const rand = mulberry32(seed);
  const weights = values.map((_, index) => Math.pow(0.88, index));
  const totalWeight = weights.reduce((sum, value) => sum + value, 0);
  const cumulative: number[] = [];
  let running = 0;
  for (const weight of weights) {
    running += weight / totalWeight;
    cumulative.push(running);
  }
  const output = new Array<number>(draws);
  for (let i = 0; i < draws; i++) {
    const pick = rand();
    const index = cumulative.findIndex((value) => pick <= value);
    output[i] = values[Math.max(0, index < 0 ? values.length - 1 : index)] ?? 0;
  }
  return output;
}

function quantile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)))] ?? 0;
}

export function buildNflPropPicks(
  gameId: string,
  markets: PropMarket[],
  logs: Record<string, NflGameLog[]>,
): NflPropPick[] {
  const picks: NflPropPick[] = [];
  for (const market of markets) {
    const stat = nflMarketStat(market.name);
    if (!stat) continue;
    for (const player of market.players) {
      const history = (logs[player.id] ?? [])
        .map((row) => row[stat.key])
        .filter((value): value is number => value != null && Number.isFinite(value));
      const minGames = stat.touchdown ? 10 : 8;
      if (history.length < minGames) continue;
      const pair = pairLine(player.lines);
      if (!pair) continue;
      const values = history.slice(0, 12);
      const distribution = empiricalDistribution(values, stableHash(`${gameId}:${player.id}:${market.name}:${pair.line}`));
      const overCount = distribution.filter((value) => value > pair.line).length;
      const underCount = distribution.filter((value) => value < pair.line).length;
      const pushCount = distribution.length - overCount - underCount;
      const decisions = Math.max(1, distribution.length - pushCount);
      const rawOver = overCount / decisions;
      const rawUnder = underCount / decisions;
      const overOdds = parseAmerican(pair.over);
      const underOdds = parseAmerican(pair.under);
      if (overOdds == null || underOdds == null) continue;
      const fair = devigPair(overOdds, underOdds);
      // Small player samples are pulled toward the market rather than treated as certainty.
      const sampleWeight = values.length / (values.length + 8);
      const overProbability = fair.fairA + sampleWeight * (rawOver - fair.fairA);
      const fairUnder = 1 - fair.fairA;
      const underProbability = fairUnder + sampleWeight * (rawUnder - fairUnder);
      const overEdge = overProbability - fair.fairA;
      const underEdge = underProbability - fairUnder;
      const overEv = overProbability * toDecimal(overOdds) - 1;
      const underEv = underProbability * toDecimal(underOdds) - 1;
      const side = overEdge >= underEdge ? "over" : "under";
      const probability = side === "over" ? overProbability : underProbability;
      const marketProbability = side === "over" ? fair.fairA : fairUnder;
      const edge = probability - marketProbability;
      const price = side === "over" ? pair.over : pair.under;
      const ev = side === "over" ? overEv : underEv;
      // Touchdowns and interceptions need larger samples and materially stronger edges.
      if (edge < (stat.touchdown ? 0.08 : 0.05) || ev < (stat.touchdown ? 0.10 : 0.05) || ev > 0.30) continue;
      const recentMean = values.reduce((sum, value) => sum + value, 0) / values.length;
      const projection = distribution.reduce((sum, value) => sum + value, 0) / distribution.length;
      const hitRate = values.filter((value) => side === "over" ? value > pair.line : value < pair.line).length / values.length;
      picks.push({
        id: `${gameId}:${player.id}:${market.name}:${pair.line}:${side}`,
        player: player.name,
        market: market.name,
        side,
        line: pair.line,
        projection,
        probability,
        marketProbability,
        edge,
        price,
        fairPrice: fairAmerican(probability),
        evPer100: ev * 100,
        sample: values.length,
        recentMean,
        recentHitRate: hitRate,
        note: `Weighted empirical distribution from ${values.length} recent games, shrunk ${Math.round(sampleWeight * 100)}% toward the no-vig market. No invented snap, route, target-share, or injury adjustment. Screening estimate only; it is not calibrated until independently graded.`,
      });
    }
  }
  return picks.sort((a, b) => b.edge - a.edge);
}
