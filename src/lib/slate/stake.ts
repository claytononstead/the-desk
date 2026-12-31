import { impliedAmerican, toDecimal } from "@/lib/desk/price";

export type ComboLeg = {
  gameId: string;
  key: string;
  title: string;
  model: number;
  american: number;
  sport: string;
  kind: "side" | "prop";
  note: string;
};

export type ParlayTicket = {
  legs: ComboLeg[];
  joint: number;
  naive: number;
  decimal: number;
  stake: number;
  mix: boolean;
  edge: number;
  offer: boolean;
  note: string;
};

/** Quarter-Kelly as a fraction of bankroll, never above 3%. */
export function quarterKelly(model: number, american: number): number {
  const b = toDecimal(american) - 1;
  if (!(b > 0) || !(model > 0) || !(model < 1)) return 0;
  const full = (b * model - (1 - model)) / b;
  if (full <= 0) return 0;
  return Math.min(0.03, full / 4);
}

/** Cents to sell at once most of the edge is in the price, before the late-game swing. */
export function sellTarget(model: number, american: number): number | null {
  const buy = Math.round(impliedAmerican(american) * 100);
  const fair = Math.round(model * 100);
  if (fair - buy < 4) return null;
  const sell = buy + Math.round(0.6 * (fair - buy));
  if (sell <= buy || sell >= fair) return null;
  return sell;
}

export function hoursUntilTip(status: string, now = Date.now()): number | null {
  const clock = status.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!clock) return null;
  let hour = Number(clock[1]) % 12;
  if (clock[3]!.toUpperCase() === "PM") hour += 12;
  const minute = Number(clock[2]);
  const dated = status.match(/(\d{1,2})\/(\d{1,2})/);
  const et = new Date(new Date(now).toLocaleString("en-US", { timeZone: "America/New_York" }));
  const month = dated ? Number(dated[1]) : et.getMonth() + 1;
  const day = dated ? Number(dated[2]) : et.getDate();
  const year = et.getFullYear();
  let tip = Date.UTC(year, month - 1, day, hour + 5, minute);
  let hours = (tip - now) / 3_600_000;
  if (!dated && hours < -3) {
    tip = Date.UTC(year, month - 1, day + 1, hour + 5, minute);
    hours = (tip - now) / 3_600_000;
  }
  return hours;
}

export function reportOpen(injuries: { status: string }[]): boolean {
  return injuries.some((row) => /questionable|day[- ]to[- ]day|probable|game[- ]time/i.test(row.status));
}

export function waitNote(status: string, injuries: { status: string }[] | null, state: string): string | null {
  if (state !== "pre") return null;
  const hours = hoursUntilTip(status);
  if (hours == null || hours <= 3) return null;
  if (injuries && !reportOpen(injuries)) return null;
  const why = injuries ? "a key tag is still open" : "the injury report is not on this feed";
  return `WAIT · ${hours.toFixed(0)}h to tip · ${why}`;
}

function pairLink(a: ComboLeg, b: ComboLeg): number {
  if (a.gameId !== b.gameId) return 0;
  const opposite: Record<string, string> = {
    "ml-home": "ml-away",
    "ml-away": "ml-home",
    "spread-home": "spread-away",
    "spread-away": "spread-home",
    "total-over": "total-under",
    "total-under": "total-over",
  };
  if (opposite[a.key] === b.key) return -1;
  if (a.kind === "prop" && b.kind === "prop") {
    const left = a.key.split("|").slice(0, 2).join("|");
    const right = b.key.split("|").slice(0, 2).join("|");
    if (left && left === right && a.key !== b.key) return -1;
    return 0.2;
  }
  const ml = (leg: ComboLeg) => (leg.key === "ml-home" ? "home" : leg.key === "ml-away" ? "away" : "");
  const spread = (leg: ComboLeg) => (leg.key === "spread-home" ? "home" : leg.key === "spread-away" ? "away" : "");
  if (ml(a) && spread(b)) return ml(a) === spread(b) ? 0.55 : -0.25;
  if (ml(b) && spread(a)) return ml(b) === spread(a) ? 0.55 : -0.25;
  const laying = (leg: ComboLeg) => leg.key.startsWith("spread-") && /-\d/.test(leg.title);
  const dog = (leg: ComboLeg) => leg.key.startsWith("spread-") && !laying(leg);
  if ((laying(a) && b.key === "total-under") || (laying(b) && a.key === "total-under")) return -0.35;
  if ((dog(a) && b.key === "total-over") || (dog(b) && a.key === "total-over")) return -0.35;
  const over = (leg: ComboLeg) => leg.kind === "prop" && / over /i.test(leg.title);
  const under = (leg: ComboLeg) => leg.kind === "prop" && / under /i.test(leg.title);
  if ((over(a) && b.key === "total-over") || (over(b) && a.key === "total-over")) return 0.3;
  if ((over(a) && b.key === "total-under") || (over(b) && a.key === "total-under")) return -0.35;
  if ((under(a) && b.key === "total-over") || (under(b) && a.key === "total-over")) return -0.2;
  if ((a.key === "total-over" && b.key === "ml-home") || (b.key === "total-over" && a.key === "ml-home")) return 0.05;
  return 0.08;
}

function riskyProp(leg: ComboLeg): boolean {
  if (leg.kind !== "prop") return false;
  const text = `${leg.title} ${leg.note}`;
  if (/bench/i.test(text)) return true;
  if (/blowout chance (2[5-9]|[3-9]\d)%/i.test(text)) return true;
  if (/questionable|minutes restriction|day-to-day|day to day/i.test(text)) return true;
  return false;
}

export function jointProb(legs: ComboLeg[]): number {
  if (legs.length === 0) return 0;
  const ordered = [...legs].sort((a, b) => b.model - a.model);
  let joint = ordered[0]!.model;
  const used = [ordered[0]!];
  for (const leg of ordered.slice(1)) {
    const rhos = used.map((prev) => pairLink(prev, leg));
    if (rhos.some((rho) => rho <= -0.99)) return 0;
    const rho = rhos.reduce((sum, value) => sum + value, 0) / rhos.length;
    const indep = joint * leg.model;
    const cov = rho * Math.sqrt(Math.max(0, joint * (1 - joint) * leg.model * (1 - leg.model)));
    const lo = Math.max(0, joint + leg.model - 1);
    const hi = Math.min(joint, leg.model);
    joint = Math.min(hi, Math.max(lo, indep + cov));
    used.push(leg);
  }
  return joint;
}

function combinations<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  const walk = (start: number, picked: T[]) => {
    if (picked.length === size) {
      out.push([...picked]);
      return;
    }
    for (let i = start; i < items.length; i++) {
      picked.push(items[i]!);
      walk(i + 1, picked);
      picked.pop();
    }
  };
  walk(0, []);
  return out;
}

function ticketOf(group: ComboLeg[]): ParlayTicket | null {
  const joint = jointProb(group);
  if (!(joint > 0)) return null;
  const naive = group.reduce((chance, leg) => chance * leg.model, 1);
  const decimal = group.reduce((payout, leg) => payout * toDecimal(leg.american), 1);
  if (!(decimal > 1)) return null;
  const edge = joint * decimal - 1;
  const mix = group.some((leg) => leg.kind === "prop") && group.some((leg) => leg.kind === "side");
  const gap = joint - naive;
  const note =
    Math.abs(gap) < 0.015
      ? "Different games. The joint is the product."
      : gap < 0
        ? `These legs fight. Multiplying said ${(naive * 100).toFixed(0)}%. The link says ${(joint * 100).toFixed(0)}%.`
        : `These legs move together. Multiplying said ${(naive * 100).toFixed(0)}%. The link says ${(joint * 100).toFixed(0)}%.`;
  return {
    legs: [...group].sort((a, b) => b.model - a.model),
    joint,
    naive,
    decimal,
    stake: edge > 0 ? Math.min(0.03, edge / (decimal - 1) / 4) : 0,
    mix,
    edge,
    offer: false,
    note,
  };
}

function beatsPrice(leg: ComboLeg): boolean {
  return leg.model - impliedAmerican(leg.american) >= 0.02;
}

function legEdge(leg: ComboLeg): number {
  return leg.model * toDecimal(leg.american) - 1;
}

/** One ticket per length. A prop is included only when it raises the return, not the displayed hit rate. */
export function confidentParlays(legs: ComboLeg[]): ParlayTicket[] {
  const clean = legs.filter((leg) => leg.model > 0.52 && leg.model < 0.93 && !riskyProp(leg) && beatsPrice(leg) && legEdge(leg) > 0);
  const byGame = new Map<string, ComboLeg>();
  for (const leg of [...clean.filter((leg) => leg.kind === "side")].sort((a, b) => legEdge(b) - legEdge(a))) {
    if (!byGame.has(leg.gameId)) byGame.set(leg.gameId, leg);
  }
  const sides = [...byGame.values()].sort((a, b) => legEdge(b) - legEdge(a)).slice(0, 6);
  const props = clean
    .filter((leg) => leg.kind === "prop")
    .sort((a, b) => legEdge(b) - legEdge(a))
    .slice(0, 4);
  const byReturn = (a: ParlayTicket, b: ParlayTicket) => b.edge - a.edge;
  const built: ParlayTicket[] = [];
  for (const size of [2, 3, 4, 5]) {
    if (sides.length + props.length < size) continue;
    const sideTickets =
      sides.length >= size
        ? combinations(sides, size)
            .map(ticketOf)
            .filter((ticket): ticket is ParlayTicket => ticket != null)
            .sort(byReturn)
        : [];
    const mixed = combinations([...sides, ...props], size)
      .map(ticketOf)
      .filter((ticket): ticket is ParlayTicket => ticket != null && ticket.legs.some((leg) => leg.kind === "prop"))
      .sort(byReturn);
    const plain = sideTickets[0];
    const withProp = mixed[0];
    if (withProp && (!plain || withProp.edge > plain.edge)) {
      withProp.note = `Prop is in because the return is higher, ${withProp.edge >= 0 ? "+" : ""}$${Math.round(withProp.edge * 100)} per $100 against ${plain ? `${plain.edge >= 0 ? "+" : ""}$${Math.round(plain.edge * 100)}` : "no side-only ticket"}. A higher hit rate is not the reason. ${withProp.note}`;
      built.push(withProp);
    } else if (plain) {
      plain.note = `No prop raised the return. A 65% ticket beats a 90% ticket only when its price makes the expected return higher. ${plain.note}`;
      built.push(plain);
    }
  }
  for (const ticket of built) {
    if (!ticket.legs.every(beatsPrice)) ticket.note = `${ticket.note} A leg in here does not beat the price, so this is not a bet.`;
  }
  const playable = built.filter((ticket) => ticket.legs.length <= 3 && ticket.edge > 0.02 && ticket.legs.every(beatsPrice));
  playable.sort((a, b) => b.edge / Math.sqrt(b.legs.length - 1) - a.edge / Math.sqrt(a.legs.length - 1));
  if (playable[0]) playable[0].offer = true;
  return built.sort((a, b) => a.legs.length - b.legs.length);
}

export type StoredParlay = {
  id: string;
  size: number;
  joint: number;
  decimal: number;
  sport: string;
  type: "side" | "prop" | "mix";
  legs: { gameId: string; key: string; title: string; kind: "side" | "prop" }[];
};

export type GradedParlay = StoredParlay & { hit: boolean };

export function storeParlay(ticket: ParlayTicket): StoredParlay {
  const sports = [...new Set(ticket.legs.map((leg) => leg.sport))];
  const type = ticket.legs.every((leg) => leg.kind === "side") ? "side" : ticket.legs.every((leg) => leg.kind === "prop") ? "prop" : "mix";
  return {
    id: ticket.legs
      .map((leg) => `${leg.gameId}:${leg.key}`)
      .sort()
      .join("|"),
    size: ticket.legs.length,
    joint: ticket.joint,
    decimal: ticket.decimal,
    sport: sports.length === 1 ? (sports[0] ?? "mix") : "mix",
    type,
    legs: ticket.legs.map((leg) => ({ gameId: leg.gameId, key: leg.key, title: leg.title, kind: leg.kind })),
  };
}

type FinalGame = { id: string; awayScore: string; homeScore: string; spreadHome: string | null; total: string | null };
type BoxLine = { name: string; pts: number; reb: number; ast: number };

export function gradeParlay(ticket: StoredParlay, games: FinalGame[], boxes: Record<string, BoxLine[]>): boolean | null {
  const hits: boolean[] = [];
  for (const leg of ticket.legs) {
    const game = games.find((row) => row.id === leg.gameId);
    if (!game) return null;
    const hit = legHit(leg, game, boxes[leg.gameId]);
    if (hit == null) return null;
    hits.push(hit);
  }
  return hits.every(Boolean);
}

function legHit(leg: StoredParlay["legs"][number], game: FinalGame, box: BoxLine[] | undefined): boolean | null {
  const away = Number(game.awayScore);
  const home = Number(game.homeScore);
  if (!Number.isFinite(away) || !Number.isFinite(home)) return null;
  if (leg.key === "ml-home") return home === away ? null : home > away;
  if (leg.key === "ml-away") return home === away ? null : away > home;
  if (leg.key === "spread-home" || leg.key === "spread-away") {
    const line = Number(game.spreadHome);
    if (!Number.isFinite(line)) return null;
    const margin = leg.key === "spread-home" ? home - away + line : away - home - line;
    return margin === 0 ? null : margin > 0;
  }
  if (leg.key === "total-over" || leg.key === "total-under") {
    const line = Number(game.total);
    if (!Number.isFinite(line)) return null;
    const sum = home + away;
    if (sum === line) return null;
    return leg.key === "total-over" ? sum > line : sum < line;
  }
  if (leg.kind !== "prop" || !box) return null;
  const name = leg.title.split(/ over | under /i)[0]?.split(" · ")[0]?.trim().toLowerCase() ?? "";
  const player = box.find((row) => row.name.toLowerCase() === name);
  if (!player) return null;
  const line = Number(leg.title.match(/(?:over|under)\s+([\d.]+)/i)?.[1]);
  if (!Number.isFinite(line)) return null;
  const stat = /rebound/i.test(leg.title) ? player.reb : /assist/i.test(leg.title) ? player.ast : player.pts;
  if (stat === line) return null;
  return / under /i.test(leg.title) ? stat < line : stat > line;
}
