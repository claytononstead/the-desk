export type CollegeGame = {
  id: string;
  status: string;
  eventStart: string;
  state: "pre" | "in" | "post";
  away: string;
  home: string;
  awayRank: string;
  homeRank: string;
  awayRecord: string;
  homeRecord: string;
  awayScore: string;
  homeScore: string;
  spread: string;
  spreadAway: string;
  spreadHome: string;
  total: string;
  mlAway: string;
  mlHome: string;
  overPrice: string;
  underPrice: string;
  modelAway: number | null;
  modelHome: number | null;
  modelMargin: number | null;
  homeWin: number | null;
  lean: string;
};

export type CollegeSlate = {
  fetchedAt: string;
  source: string;
  note: string;
  games: CollegeGame[];
};

type Json = Record<string, unknown>;

async function getJson(url: string): Promise<Json> {
  const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`College feed ${res.status}`);
  return (await res.json()) as Json;
}

function phi(z: number): number {
  const a = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * a);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t *
      Math.exp(-a * a));
  return 0.5 * (1 + (z >= 0 ? y : -y));
}

function recordOf(team: Json): { text: string; pct: number | null; games: number } {
  const records = (team.records as Json[] | undefined) ?? [];
  const total = records.find((row) => row.type === "total");
  const text = String(total?.summary ?? "");
  const match = text.match(/(\d+)-(\d+)/);
  if (!match) return { text, pct: null, games: 0 };
  const wins = Number(match[1]);
  const losses = Number(match[2]);
  const games = wins + losses;
  return { text, pct: games > 0 ? wins / games : null, games };
}

function rankOf(team: Json): string {
  const rank = Number((team.curatedRank as Json | undefined)?.current);
  if (!Number.isFinite(rank) || rank <= 0 || rank > 25) return "";
  return `#${rank}`;
}

function american(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const row = node as Json;
  const close = row.close as Json | undefined;
  const odds = close?.odds ?? row.odds ?? row.moneyLine;
  return typeof odds === "string" || typeof odds === "number" ? String(odds) : "";
}

function readMarket(comp: Json): {
  spread: string;
  homeSpread: number | null;
  spreadAway: string;
  spreadHome: string;
  total: string;
  mlAway: string;
  mlHome: string;
  overPrice: string;
  underPrice: string;
} {
  const odds = ((comp.odds as Json[] | undefined) ?? [])[0];
  const empty = { spread: "", homeSpread: null, spreadAway: "", spreadHome: "", total: "", mlAway: "", mlHome: "", overPrice: "", underPrice: "" };
  if (!odds) return empty;
  const pointSpread = odds.pointSpread as Json | undefined;
  const totalNode = odds.total as Json | undefined;
  const homeLine = (pointSpread?.home as Json | undefined)?.close as Json | undefined;
  const awayLine = (pointSpread?.away as Json | undefined)?.close as Json | undefined;
  const homeSpread = Number(String(homeLine?.line ?? "").replace("+", ""));
  const totalNum = Number(odds.overUnder);
  const moneyline = odds.moneyline as Json | undefined;
  return {
    spread: String(odds.details ?? ""),
    homeSpread: Number.isFinite(homeSpread) ? homeSpread : null,
    spreadAway: american(pointSpread?.away),
    spreadHome: american(pointSpread?.home),
    total: Number.isFinite(totalNum) ? String(totalNum) : String((totalNode?.over as Json | undefined)?.close && ((totalNode?.over as Json).close as Json).line || "").replace(/^[ou]/i, ""),
    mlAway: american(moneyline?.away),
    mlHome: american(moneyline?.home),
    overPrice: american(totalNode?.over),
    underPrice: american(totalNode?.under),
  };
}

function project(
  homePct: number | null,
  awayPct: number | null,
  homeGames: number,
  awayGames: number,
  neutral: boolean,
  homeSpread: number | null,
  homeName: string,
  awayName: string,
): {
  modelMargin: number | null;
  homeWin: number | null;
  lean: string;
} {
  if (homePct == null || awayPct == null || homeGames < 5 || awayGames < 5) {
    return { modelMargin: null, homeWin: null, lean: "" };
  }
  const margin = (neutral ? 0 : 3.5) + 28 * (homePct - awayPct);
  const homeWin = 1 - phi((0.5 - margin) / 11);
  let lean = "";
  if (homeSpread != null && Math.abs(homeSpread) <= 20) {
    const gap = margin + homeSpread;
    if (Math.abs(gap) >= 4 && Math.abs(gap) <= 14) {
      const side =
        gap > 0
          ? `${homeName} ${homeSpread > 0 ? "+" : ""}${homeSpread}`
          : `${awayName} ${-homeSpread > 0 ? "+" : ""}${-homeSpread}`;
      const winner = margin >= 0 ? homeName : awayName;
      lean = `${side} is the side. The record model has ${winner} by ${Math.abs(margin).toFixed(1)}.`;
    }
  }
  return { modelMargin: margin, homeWin, lean };
}

function withScore(total: string, margin: number | null): { modelHome: number | null; modelAway: number | null } {
  const line = Number(total);
  if (!Number.isFinite(line) || margin == null) return { modelHome: null, modelAway: null };
  return {
    modelHome: (line + margin) / 2,
    modelAway: (line - margin) / 2,
  };
}

function readGame(event: Json): CollegeGame | null {
  const comp = ((event.competitions as Json[] | undefined) ?? [])[0];
  if (!comp) return null;
  const teams = (comp.competitors as Json[] | undefined) ?? [];
  const home = teams.find((team) => team.homeAway === "home");
  const away = teams.find((team) => team.homeAway === "away");
  if (!home || !away) return null;
  const homeTeam = home.team as Json;
  const awayTeam = away.team as Json;
  const status = ((event.status as Json | undefined)?.type ?? {}) as Json;
  const stateRaw = String(status.state ?? "");
  const statusName = String(status.name ?? "");
  const done = status.completed === true || statusName === "STATUS_FINAL" || statusName === "STATUS_FULL_TIME" || stateRaw === "post";
  const live = !done && (stateRaw === "in" || /IN_PROGRESS|HALFTIME|END_PERIOD/.test(statusName));
  const state: CollegeGame["state"] = done ? "post" : live ? "in" : "pre";
  const homeAbbr = String(homeTeam.abbreviation ?? "Home");
  const awayAbbr = String(awayTeam.abbreviation ?? "Away");
  const homeRec = recordOf(home);
  const awayRec = recordOf(away);
  const market = readMarket(comp);
  const neutral = comp.neutralSite === true;
  const model =
    state === "post"
      ? { modelMargin: null, homeWin: null, lean: "" }
      : project(
          homeRec.pct,
          awayRec.pct,
          homeRec.games,
          awayRec.games,
          neutral,
          market.homeSpread,
          String(homeTeam.shortDisplayName ?? homeTeam.displayName ?? homeAbbr),
          String(awayTeam.shortDisplayName ?? awayTeam.displayName ?? awayAbbr),
        );
  const scores = state === "pre" ? withScore(market.total, model.modelMargin) : { modelHome: null, modelAway: null };
  return {
    id: String(event.id ?? ""),
    status: String(status.shortDetail ?? ""),
    eventStart: String(event.date ?? ""),
    state,
    away: String(awayTeam.displayName ?? awayAbbr),
    home: String(homeTeam.displayName ?? homeAbbr),
    awayRank: rankOf(away),
    homeRank: rankOf(home),
    awayRecord: awayRec.text,
    homeRecord: homeRec.text,
    awayScore: state === "pre" ? "" : String(away.score ?? ""),
    homeScore: state === "pre" ? "" : String(home.score ?? ""),
    spread: market.spread,
    spreadAway: market.spreadAway,
    spreadHome: market.spreadHome,
    total: market.total,
    mlAway: market.mlAway,
    mlHome: market.mlHome,
    overPrice: market.overPrice,
    underPrice: market.underPrice,
    modelAway: scores.modelAway,
    modelHome: scores.modelHome,
    modelMargin: model.modelMargin,
    homeWin: model.homeWin,
    lean: market.mlHome || market.mlAway || market.spread ? model.lean : "",
  };
}

function dates(): string[] {
  const central = new Date(Date.now() - 6 * 3600 * 1000);
  const fmt = (offset: number) => {
    const day = new Date(central.getTime() + offset * 86400000);
    const y = day.getUTCFullYear();
    const m = String(day.getUTCMonth() + 1).padStart(2, "0");
    const d = String(day.getUTCDate()).padStart(2, "0");
    return `${y}${m}${d}`;
  };
  return [fmt(0), fmt(1)];
}

let cache: { at: number; slate: CollegeSlate } | null = null;

export async function buildCollege(): Promise<CollegeSlate> {
  if (cache && Date.now() - cache.at < 3 * 60 * 1000) return cache.slate;
  const boards = await Promise.all(
    dates().map((day) =>
      getJson(`https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard?dates=${day}&limit=80`),
    ),
  );
  const seen = new Set<string>();
  const games: CollegeGame[] = [];
  for (const board of boards) {
    for (const event of (board.events as Json[] | undefined) ?? []) {
      const game = readGame(event);
      if (!game || seen.has(game.id)) continue;
      seen.add(game.id);
      games.push(game);
    }
  }
  const order = { in: 0, pre: 1, post: 2 };
  games.sort((a, b) => order[a.state] - order[b.state] || a.status.localeCompare(b.status));
  const slate: CollegeSlate = {
    fetchedAt: new Date().toISOString(),
    source: "DraftKings lines on ESPN",
    note: "Spread, moneyline, and total only. The score is the record model laid on their total. No props.",
    games,
  };
  cache = { at: Date.now(), slate };
  return slate;
}
