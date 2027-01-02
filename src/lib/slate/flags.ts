import { devigPair, impliedAmerican, parseAmerican, toDecimal } from "@/lib/desk/price";
import { buildPropPicks } from "@/lib/desk/prop-rank";
import type { PropPack, SlateGame } from "@/lib/slate/build";
import { reportOpen } from "@/lib/slate/stake";
import type { SimResult, StatLine } from "@/lib/sim/types";

export type SideFlag = {
  key: string;
  kind: "edge" | "hit";
  favorite: boolean;
  stale: boolean;
  model: number;
  ev: number;
  american: number | null;
  market: number;
  data: string;
  title: string;
  detail: string;
};

const EDGE = 0.04;
const PICK = 0.05;
const WIDE = 0.14;

const STATS: Record<string, string> = {
  "Total Points": "PTS",
  "Total Rebounds": "REB",
  "Total Assists": "AST",
  "Total Goals": "G",
};

function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

function phi(z: number): number {
  const a = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * a);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t *
      Math.exp(-a * a));
  const erf = z >= 0 ? y : -y;
  return 0.5 * (1 + erf);
}

function pricedSide(
  key: string,
  title: string,
  model: number,
  fairChance: number,
  price: string | null,
): SideFlag | null {
  const american = price ? parseAmerican(price) : null;
  if (american == null || !Number.isFinite(model) || !Number.isFinite(fairChance)) return null;
  const edge = model * toDecimal(american) - 1;
  const gap = model - fairChance;
  const sideBet = key.startsWith("spread-") || key.startsWith("total-") || key.startsWith("ml-");
  const stale = edge > WIDE;
  return {
    key,
    kind: "edge",
    favorite: sideBet && !stale && edge >= PICK && gap >= EDGE,
    stale,
    model,
    ev: edge,
    american,
    market: fairChance,
    data: "DraftKings, both sides of this market, vig removed. The gap is a disagreement, not a proven edge.",
    title,
    detail: `Model ${pct(model)}. DraftKings both sides, vig removed, ${pct(fairChance)}. Disagreement ${(gap * 100).toFixed(1)} points. Not a proven edge.${stale ? " A gap this wide is a pass." : ""}`,
  };
}

export function gameFlags(game: SlateGame, sim: SimResult): SideFlag[] {
  if (reportOpen(game.injuries)) return [];
  return sideQuotes(game, sim).filter((flag) => {
    const fairChance = Number(flag.detail.match(/fair ([\d.]+)%/)?.[1] ?? NaN) / 100;
    return flag.ev >= EDGE && flag.model - fairChance >= EDGE;
  });
}

export function sideQuotes(game: SlateGame, sim: SimResult): SideFlag[] {
  if (game.state !== "pre") return [];
  const injuryReportOpen = reportOpen(game.injuries);
  if (!game.mlHome && !game.mlAway && !game.spreadPriceHome && !game.overPrice) return [];
  const n = sim.n;
  const out: SideFlag[] = [];
  const add = (flag: SideFlag | null) => {
    if (flag) out.push(flag);
  };
  add(pricedSide("spread-home", `${game.homeAbbr} ${game.spreadHome ?? ""}`, sim.homeCover / n, fair(game.spreadPriceHome, game.spreadPriceAway), game.spreadPriceHome));
  add(pricedSide("spread-away", `${game.awayAbbr} ${game.spreadHome ? flip(game.spreadHome) : ""}`, sim.awayCover / n, fair(game.spreadPriceAway, game.spreadPriceHome), game.spreadPriceAway));
  add(pricedSide("total-over", `Over ${game.total ?? ""} · ${game.awayAbbr} @ ${game.homeAbbr}`, sim.over / n, fair(game.overPrice, game.underPrice), game.overPrice));
  add(pricedSide("total-under", `Under ${game.total ?? ""} · ${game.awayAbbr} @ ${game.homeAbbr}`, sim.under / n, fair(game.underPrice, game.overPrice), game.underPrice));
  add(pricedSide("ml-home", `${game.homeAbbr} moneyline`, sim.homeWins / n, fair(game.mlHome, game.mlAway), game.mlHome));
  add(pricedSide("ml-away", `${game.awayAbbr} moneyline`, sim.awayWins / n, fair(game.mlAway, game.mlHome), game.mlAway));
  if (injuryReportOpen) for (const flag of out) flag.favorite = false;
  return out;
}

function fair(price: string | null, other: string | null): number {
  const a = price ? parseAmerican(price) : null;
  const b = other ? parseAmerican(other) : null;
  if (a == null || b == null) return Number.NaN;
  return devigPair(a, b).fairA;
}

function flip(line: string): string {
  const n = Number(line);
  if (!Number.isFinite(n)) return line;
  return n > 0 ? String(-n) : n === 0 ? "0" : `+${Math.abs(n)}`;
}

function sitting(game: SlateGame, name: string): boolean {
  const hit = game.injuries.find((row) => row.name.toLowerCase() === name.toLowerCase());
  if (!hit) return false;
  return /out|doubtful|questionable|day[- ]to[- ]day/i.test(hit.status);
}

function overChance(stat: StatLine, line: number): number | null {
  const sd = (stat.p90 - stat.p10) / 2.5631;
  if (!Number.isFinite(sd) || sd < 0.4) return null;
  return 1 - phi((line - stat.mean) / sd);
}

export function propFlags(game: SlateGame, sim: SimResult, pack: PropPack): SideFlag[] {
  if (game.state !== "pre" || reportOpen(game.injuries)) return [];
  const roster = [...sim.homePlayers, ...sim.awayPlayers];
  const out: SideFlag[] = [];
  for (const market of pack.markets) {
    const statLabel = STATS[market.name];
    if (!statLabel) continue;
    for (const player of market.players) {
      if (sitting(game, player.name)) continue;
      const row = roster.find((item) => item.name.toLowerCase() === player.name.toLowerCase());
      const stat = row?.stats.find((item) => item.label === statLabel);
      const pair = mainPair(player.lines);
      if (!stat || !pair) continue;
      const over = overChance(stat, pair.line);
      if (over == null) continue;
      const { worse, other } = worsePrice(pair.a, pair.b);
      const overFlag = considerProp(
        `${market.name}|${player.name}|over`,
        `${player.name} over ${pair.line} ${statLabel.toLowerCase()} · ${game.awayAbbr} @ ${game.homeAbbr}`,
        over,
        fair(worse, other),
        worse,
      );
      const underFlag = considerProp(
        `${market.name}|${player.name}|under`,
        `${player.name} under ${pair.line} ${statLabel.toLowerCase()} · ${game.awayAbbr} @ ${game.homeAbbr}`,
        1 - over,
        fair(worse, other),
        worse,
      );
      for (const flag of [overFlag, underFlag]) {
        if (!flag) continue;
        flag.detail += ` Mean ${stat.mean.toFixed(1)}. Bet that word on the book. The feed's two prices are ${pair.a} and ${pair.b}, and this uses the shorter one.`;
        out.push(flag);
      }
    }
  }
  return out;
}

function considerProp(key: string, title: string, model: number, fairChance: number, price: string | null): SideFlag | null {
  const flag = pricedSide(key, title, model, fairChance, price);
  if (!flag) return null;
  const fairPct = Number(flag.detail.match(/fair ([\d.]+)%/)?.[1] ?? NaN) / 100;
  if (flag.ev < EDGE || flag.model - fairPct < EDGE) return null;
  return flag;
}

export function likelyProps(game: SlateGame, sim: SimResult, pack: PropPack): SideFlag[] {
  return buildPropPicks(game, sim, pack).map((pick) => ({
    key: pick.id,
    kind: "hit" as const,
    favorite: false,
    stale: false,
    model: pick.probability,
    ev: pick.profitPer100 / 100,
    american: parseAmerican(pick.price),
    market: parseAmerican(pick.price) == null ? pick.probability : impliedAmerican(parseAmerican(pick.price) as number),
    data: "Minutes and a price. Not a long settled sample.",
    title: `${pick.title} · ${pick.game} · ${pick.price}`,
    detail: `${pick.minutes} ${pick.why} Dead past ${pick.deadPrice}. ${pick.risk}`,
  }));
}

function worsePrice(a: string, b: string): { worse: string; other: string } {
  const left = parseAmerican(a);
  const right = parseAmerican(b);
  if (left == null || right == null) return { worse: a, other: b };
  return impliedAmerican(left) >= impliedAmerican(right) ? { worse: a, other: b } : { worse: b, other: a };
}

function mainPair(lines: { line: string; price: string | null }[]): { line: number; a: string; b: string } | null {
  const groups = new Map<number, string[]>();
  for (const row of lines) {
    const line = Number(row.line);
    if (!Number.isFinite(line) || !row.price || !parseAmerican(row.price)) continue;
    groups.set(line, [...(groups.get(line) ?? []), row.price]);
  }
  let best: { line: number; a: string; b: string; dist: number } | null = null;
  for (const [line, prices] of groups) {
    if (prices.length < 2) continue;
    const ranked = [...prices].sort((a, b) => Math.abs(impliedAmerican(parseAmerican(a)!) - 0.5) - Math.abs(impliedAmerican(parseAmerican(b)!) - 0.5));
    const dist = Math.abs(impliedAmerican(parseAmerican(ranked[0]!)!) - 0.5);
    if (!best || dist < best.dist) best = { line, a: ranked[0]!, b: ranked[1]!, dist };
  }
  return best ? { line: best.line, a: best.a, b: best.b } : null;
}
