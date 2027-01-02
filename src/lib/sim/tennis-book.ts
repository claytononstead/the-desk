import type { TennisTour } from "./tennis.ts";

export type Surface = "Hard" | "Clay" | "Grass";

export type PlayerRate = {
  serve: number;
  ret: number;
  first: number | null;
  second: number | null;
  servePts: number;
  matches: number;
  usable: boolean;
  form: number;
  restDays: number | null;
  matches7: number;
  fatigue: boolean;
};

type Line = {
  tour: TennisTour;
  player: string;
  opp: string;
  surface: Surface;
  date: number;
  serveWon: number;
  servePts: number;
  firstIn: number;
  firstWon: number;
  secondWon: number;
  retWon: number;
  retPts: number;
};

type Agg = {
  serveWon: number;
  servePts: number;
  firstIn: number;
  firstWon: number;
  secondWon: number;
  retWon: number;
  retPts: number;
  matches: number;
  residual: number;
  residualN: number;
  recent: number[];
  dates: number[];
};

const BASE: Record<TennisTour, number> = { atp: 0.645, wta: 0.575 };

let loading: Promise<void> | null = null;
const lines: Line[] = [];
const aggs = new Map<string, Agg>();
const names = new Map<string, string>();
const playedOn = new Map<string, number[]>();

function norm(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function num(value: string | undefined): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function surfaceOf(value: string): Surface | null {
  const text = value.toLowerCase();
  if (text.startsWith("clay")) return "Clay";
  if (text.startsWith("grass")) return "Grass";
  if (text.startsWith("hard")) return "Hard";
  return null;
}

async function text(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Charting feed ${res.status}`);
  return res.text();
}

function index(header: string[]): Record<string, number> {
  return Object.fromEntries(header.map((name, i) => [name.trim().toLowerCase(), i]));
}

export function loadTennisBook(): Promise<void> {
  if (!loading) loading = build().catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

async function build(): Promise<void> {
  if (lines.length) return;
  const [menMatches, womenMatches, menStats, womenStats] = await Promise.all([
    text("https://raw.githubusercontent.com/JeffSackmann/tennis_MatchChartingProject/master/charting-m-matches.csv"),
    text("https://raw.githubusercontent.com/JeffSackmann/tennis_MatchChartingProject/master/charting-w-matches.csv"),
    text("https://raw.githubusercontent.com/JeffSackmann/tennis_MatchChartingProject/master/charting-m-stats-Overview.csv"),
    text("https://raw.githubusercontent.com/JeffSackmann/tennis_MatchChartingProject/master/charting-w-stats-Overview.csv"),
  ]);
  const meta = new Map<string, { surface: Surface; p1: string; p2: string; date: number }>();
  readMatches(menMatches, meta);
  readMatches(womenMatches, meta);
  readStats(menStats, "atp", meta);
  readStats(womenStats, "wta", meta);
  lines.sort((a, b) => a.date - b.date);
  for (const line of lines) {
    const own = touch(line.tour, line.player, line.surface);
    const opp = touch(line.tour, line.opp, line.surface);
    own.serveWon += line.serveWon;
    own.servePts += line.servePts;
    own.firstIn += line.firstIn;
    own.firstWon += line.firstWon;
    own.secondWon += line.secondWon;
    own.retWon += line.retWon;
    own.retPts += line.retPts;
    own.matches += 1;
    own.dates.push(line.date);
    const played = playedOn.get(`${line.tour}|${norm(line.player)}`) ?? [];
    played.push(line.date);
    playedOn.set(`${line.tour}|${norm(line.player)}`, played);
    const oppReturn = opp.retPts >= 80 ? opp.retWon / opp.retPts : 1 - BASE[line.tour];
    const expected = BASE[line.tour] + (1 - BASE[line.tour] - oppReturn);
    const actual = line.servePts > 0 ? line.serveWon / line.servePts : expected;
    own.residual += actual - expected;
    own.residualN += 1;
    own.recent.push(actual - expected);
    if (own.recent.length > 8) own.recent.shift();
  }
}

function readMatches(csv: string, meta: Map<string, { surface: Surface; p1: string; p2: string; date: number }>): void {
  const rows = csv.split("\n");
  const col = index(rows[0]?.split(",") ?? []);
  for (const row of rows.slice(1)) {
    if (!row) continue;
    const cell = row.split(",");
    const surface = surfaceOf(cell[col.surface] ?? "");
    const id = cell[col.match_id] ?? "";
    const p1 = cell[col["player 1"]] ?? "";
    const p2 = cell[col["player 2"]] ?? "";
    const date = Number(cell[col.date] ?? "");
    if (!surface || !id || !p1 || !p2 || !Number.isFinite(date)) continue;
    meta.set(id, { surface, p1, p2, date });
    names.set(norm(p1), p1);
    names.set(norm(p2), p2);
  }
}

function readStats(csv: string, tour: TennisTour, meta: Map<string, { surface: Surface; p1: string; p2: string; date: number }>): void {
  const rows = csv.split("\n");
  const col = index(rows[0]?.split(",") ?? []);
  for (const row of rows.slice(1)) {
    if (!row || !row.includes(",Total,")) continue;
    const cell = row.split(",");
    if (cell[col.set] !== "Total") continue;
    const info = meta.get(cell[col.match_id] ?? "");
    const player = cell[col.player] ?? "";
    if (!info || !player) continue;
    const opp = norm(player) === norm(info.p1) ? info.p2 : norm(player) === norm(info.p2) ? info.p1 : "";
    if (!opp) continue;
    const servePts = num(cell[col.serve_pts]);
    const firstIn = num(cell[col.first_in]);
    const firstWon = num(cell[col.first_won]);
    const secondWon = num(cell[col.second_won]);
    if (servePts < 8) continue;
    lines.push({
      tour,
      player,
      opp,
      surface: info.surface,
      date: info.date,
      serveWon: firstWon + secondWon,
      servePts,
      firstIn,
      firstWon,
      secondWon,
      retWon: num(cell[col.return_pts_won]),
      retPts: num(cell[col.return_pts]),
    });
    names.set(norm(player), player);
  }
}

function touch(tour: TennisTour, player: string, surface: Surface): Agg {
  const key = `${tour}|${norm(player)}|${surface}`;
  const found = aggs.get(key);
  if (found) return found;
  const created: Agg = { serveWon: 0, servePts: 0, firstIn: 0, firstWon: 0, secondWon: 0, retWon: 0, retPts: 0, matches: 0, residual: 0, residualN: 0, recent: [], dates: [] };
  aggs.set(key, created);
  return created;
}

function resolvePlayerName(name: string): string | undefined {
  const exact = names.get(norm(name));
  if (exact) return exact;
  const wanted = norm(name).split(" ").filter(Boolean);
  if (wanted.length < 2) return undefined;
  const surname = wanted[wanted.length - 1];
  const initial = wanted[0]?.[0];
  const candidates = [...names.entries()].filter(([key]) => {
    const parts = key.split(" ").filter(Boolean);
    return parts.length >= 2 && parts[parts.length - 1] === surname && parts[0]?.[0] === initial;
  });
  return candidates.length === 1 ? candidates[0]?.[1] : undefined;
}

export function playerRate(name: string, surface: Surface, tour: TennisTour, now = Date.now()): PlayerRate | null {
  const canonical = resolvePlayerName(name);
  if (!canonical) return null;
  const agg = aggs.get(`${tour}|${norm(canonical)}|${surface}`);
  if (!agg || agg.servePts < 40 || agg.retPts < 40) return null;
  const base = BASE[tour];
  const weight = Math.min(1, agg.servePts / 300);
  const adjusted = agg.residualN ? base + agg.residual / agg.residualN : agg.serveWon / agg.servePts;
  const form = agg.recent.length >= 5 ? agg.recent.reduce((sum, n) => sum + n, 0) / agg.recent.length : 0;
  const serve = Math.min(0.8, Math.max(0.5, weight * adjusted + (1 - weight) * base + Math.max(-0.01, Math.min(0.01, form)) * 0.5));
  const retWeight = Math.min(1, agg.retPts / 300);
  const ret = Math.min(0.55, Math.max(0.2, retWeight * (agg.retWon / agg.retPts) + (1 - retWeight) * (1 - base)));
  const secondFaced = agg.servePts - agg.firstIn;
  const dates = [...(playedOn.get(`${tour}|${norm(canonical)}`) ?? [])].sort((a, b) => a - b);
  const last = dates[dates.length - 1];
  const restDays = last ? (now - Date.UTC(Math.floor(last / 10000), Math.floor(last / 100) % 100 - 1, last % 100)) / 86_400_000 : null;
  const matches7 = dates.filter((date) => {
    const time = Date.UTC(Math.floor(date / 10000), Math.floor(date / 100) % 100 - 1, date % 100);
    return now - time >= 0 && now - time <= 7 * 86_400_000;
  }).length;
  return {
    serve,
    ret,
    first: agg.firstIn >= 30 ? agg.firstWon / agg.firstIn : null,
    second: secondFaced >= 20 ? agg.secondWon / secondFaced : null,
    servePts: agg.servePts,
    matches: agg.matches,
    usable: agg.servePts >= 180 && agg.matches >= 6 && weight >= 0.6,
    form,
    restDays,
    matches7,
    fatigue: (restDays != null && restDays < 1.2) || matches7 >= 3,
  };
}

export function servePoint(server: PlayerRate, receiver: PlayerRate, tour: TennisTour): number {
  const averageReturn = 1 - BASE[tour];
  const raw = server.serve - (receiver.ret - averageReturn);
  return Math.min(0.8, Math.max(0.48, raw));
}
