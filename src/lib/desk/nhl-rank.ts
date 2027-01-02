import { formatAmerican } from "@/lib/desk/price";
import { simulateNhl } from "@/lib/sim/nhl";
import type { SideInput } from "@/lib/sim/types";
import { gameFlags } from "@/lib/slate/flags";
import { loadClub } from "@/lib/slate/nhl";
import { buildSlate, type SlateGame } from "@/lib/slate/build";
import type { RankInput } from "./best";

function seedOf(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}
function side(abbr: string, gf: number, ga: number): SideInput {
  return { id: abbr, label: abbr, ortg: gf, drtg: ga, pace: 0, offEpa: 0, defEpa: 0, players: [] };
}

function spreadRisk(title: string, key: string): string {
  const number = Number(title.match(/[+-][\d.]+/)?.[0] ?? NaN);
  if (key.startsWith("spread") && Number.isFinite(number) && number <= -1.5) {
    return `${title.split("·")[0]?.trim()} can win the game and still miss ${number}. A better team is not a cover.`;
  }
  if (key.startsWith("spread")) return "The ticket loses if the margin misses, even when the right team wins.";
  if (key.startsWith("total")) return "The total loses if the game's pace does not match the goals-for rates.";
  return "The moneyline loses if the other side wins, even by one.";
}

function rankGame(game: SlateGame, homeGf: number, homeGa: number, awayGf: number, awayGa: number): RankInput[] {
  const sim = simulateNhl({
    home: side(game.homeAbbr, homeGf, homeGa),
    away: side(game.awayAbbr, awayGf, awayGa),
    n: 600,
    seed: seedOf(game.id),
    homeField: true,
    spread: game.spreadHome == null ? null : Number(game.spreadHome),
    totalLine: game.total == null ? null : Number(game.total),
  });
  const homeWin = sim.homeWins / sim.n;
  const awayWin = sim.awayWins / sim.n;
  return gameFlags(game, sim)
    .filter((flag) => flag.favorite && !flag.stale)
    .map((flag) => {
      const home = flag.key.endsWith("home");
      const away = flag.key.endsWith("away");
      const win = home ? homeWin : away ? awayWin : null;
      const cover = flag.key.startsWith("spread") ? flag.model : home ? sim.homeCover / sim.n : away ? sim.awayCover / sim.n : null;
      return {
        id: `nhl:${game.id}:${flag.key}`,
        sport: "nhl",
        title: flag.title,
        ev: flag.ev,
        confidence: flag.model,
        quality: 0.52,
        reliability: 0.4,
        note: "Unvalidated 600-simulation estimate; reliability is deliberately weighted conservatively.",
        price: flag.american == null ? "no price" : formatAmerican(flag.american),
        profitPer100: flag.ev * 100,
        support: `Goals for and against. Projected ${sim.meanAway.toFixed(1)}–${sim.meanHome.toFixed(1)}.`,
        risk: spreadRisk(flag.title, flag.key),
        win,
        cover,
        raw: flag.model,
        sims: 600,
        method: "600 sims from goals for and against, after both starting goalies and the injury list were posted. This number is not yet a record of past bets.",
      };
    });
}

async function ready(eventId: string): Promise<string> {
  try {
    const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/summary?event=${eventId}`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return "The injury list did not load.";
    const data = (await res.json()) as { injuries?: unknown; boxscore?: { players?: { statistics?: { name?: string; athletes?: { starter?: boolean; athlete?: { displayName?: string } }[] }[] }[] } };
    const injuries = Array.isArray(data.injuries) ? data.injuries : [];
    if (injuries.length < 2) return "The injury list is not posted for both teams.";
    const teams = data.boxscore?.players ?? [];
    const starters = teams.map((team) => {
      const goalies = (team.statistics ?? []).find((row) => row.name === "goalies");
      const named = (goalies?.athletes ?? []).filter((row) => row.athlete?.displayName);
      const starter = named.find((row) => row.starter === true) ?? (named.length === 1 ? named[0] : undefined);
      return starter?.athlete?.displayName ?? "";
    });
    if (starters.filter(Boolean).length < 2) return "Starting goalies are not posted.";
    return "";
  } catch {
    return "The injury list did not load.";
  }
}

export async function nhlEdges(): Promise<{ rows: RankInput[]; note: string }> {
  const slate = await buildSlate("nhl");
  const pregame = slate.games.filter((game) => game.state === "pre");
  const open = pregame.slice(0, 6);
  if (open.length === 0) {
    return {
      rows: [],
      note: slate.games.length === 0
        ? "NHL: no games were returned by the current schedule feed."
        : "NHL: no pregame games are available on the current slate.",
    };
  }

  const rows: RankInput[] = [];
  const blocks: string[] = [];
  let missingRatings = 0;
  let checked = 0;
  for (const game of open) {
    const block = await ready(game.id);
    if (block) {
      blocks.push(block);
      continue;
    }
    const [home, away] = await Promise.all([loadClub(game.homeId), loadClub(game.awayId)]);
    if (!home || !away) {
      missingRatings += 1;
      continue;
    }
    checked += 1;
    rows.push(...rankGame(game, home.gf, home.ga, away.gf, away.ga));
  }

  if (rows.length) return { rows, note: "" };
  if (blocks.length) {
    const unique = [...new Set(blocks)];
    return { rows, note: `NHL: checked ${open.length} pregame game(s); ${unique.join(" ")}` };
  }
  if (missingRatings) {
    return { rows, note: `NHL: ${checked} game(s) had verified goalies/injuries; team scoring rates were missing for ${missingRatings} game(s), so no pick was produced.` };
  }
  return {
    rows,
    note: `NHL: checked ${checked} pregame game(s); no market candidate cleared the price, edge, and risk filters.`,
  };
}
