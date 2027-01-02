import { addTicket, bankrollOf, markJob, readBook, rememberChecked, savePrediction, usesPostgres } from "@/lib/worker/store";
import { devigPair, toDecimal } from "@/lib/desk/price";
import { bookOpen, paperStake } from "@/lib/desk/paper";
import { NBA_BY_ID, nbaRatingsFresh, NBA_RATINGS_AS_OF } from "@/lib/sim/data";
import { simulateNba } from "@/lib/sim/nba";
import type { SideInput } from "@/lib/sim/types";

const FIX: Record<string, string> = { SA: "SAS", WSH: "WAS", NY: "NYK", GS: "GSW", NO: "NOP", UTAH: "UTA", PHO: "PHX" };

export type AutoResult = {
  at: string;
  scanned: number;
  priced: number;
  sims: number;
  skipped: number;
  recorded: number;
  names: string[];
  note: string;
};

function side(abbr: string): SideInput | null {
  const team = NBA_BY_ID.get(FIX[abbr] ?? abbr);
  if (!team) return null;
  return {
    id: team.id,
    label: team.name,
    ortg: team.ortg,
    drtg: team.drtg,
    pace: team.pace,
    offEpa: 0,
    defEpa: 0,
    players: team.players.map((player) => ({
      name: player.name,
      pos: player.pos,
      availability: "in" as const,
      ppg: player.ppg,
      rpg: player.rpg,
      apg: player.apg,
      off: player.off,
      def: player.def,
      passYds: 0,
      rushYds: 0,
      recYds: 0,
      receptions: 0,
      passTd: 0,
      rushTd: 0,
      recTd: 0,
    })),
  };
}

async function getJson(url: string): Promise<Record<string, unknown> | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function americanOf(node: unknown): number | null {
  if (!node || typeof node !== "object") return null;
  const row = node as Record<string, unknown>;
  const nested = row.american ?? (row.moneyLine as Record<string, unknown> | undefined)?.american ?? row.moneyLine;
  const current = row.current as Record<string, unknown> | undefined;
  const fromCurrent = current ? americanOf(current.moneyLine ?? current) : null;
  const value = fromCurrent ?? Number(nested);
  return Number.isFinite(value) && Math.abs(value) >= 100 ? value : fromCurrent;
}

async function injuryReportClear(eventId: string): Promise<boolean> {
  const summary = await getJson(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${eventId}`);
  const injuries = summary?.injuries;
  // An absent or incomplete report is not evidence that both teams are healthy.
  if (!Array.isArray(injuries) || injuries.length < 2) return false;
  return !/\b(out|doubtful|questionable|day[- ]to[- ]day)\b/i.test(JSON.stringify(injuries));
}
function dates(): string[] {
  const today = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
  return [0, 1, 2].map((add) => {
    const day = new Date(today);
    day.setDate(today.getDate() + add);
    const y = day.getFullYear();
    const m = String(day.getMonth() + 1).padStart(2, "0");
    const d = String(day.getDate()).padStart(2, "0");
    return `${y}${m}${d}`;
  });
}

export async function runAutoBet(): Promise<AutoResult> {
  if (!nbaRatingsFresh()) {
    const note = `No bet: NBA team ratings are stale (last updated ${NBA_RATINGS_AS_OF}). Refresh the model data before resuming.`;
    await markJob("scan", note);
    return { at: new Date().toISOString(), scanned: 0, priced: 0, sims: 0, skipped: 0, recorded: 0, names: [], note };
  }
  const book = await readBook();
  const open = book.tickets.filter((bet) => bet.result == null);
  const seen = new Set([...book.tickets.map((bet) => bet.gameId), ...book.checked]);
  let scanned = 0;
  let priced = 0;
  let sims = 0;
  let skipped = 0;
  const names: string[] = [];
  let recorded = 0;
  let note = "No priced game. Nothing was recorded.";

  for (const day of dates()) {
    const board = await getJson(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${day}`);
    const events = Array.isArray(board?.events) ? (board?.events as Record<string, unknown>[]) : [];
    for (const event of events) {
      const id = String(event.id ?? "");
      const comp = (Array.isArray(event.competitions) ? event.competitions[0] : null) as Record<string, unknown> | null;
      const status = ((event.status as Record<string, unknown> | undefined)?.type ?? {}) as Record<string, unknown>;
      if (!id || !comp || status.state !== "pre" || seen.has(id)) continue;
      scanned += 1;
      const teams = Array.isArray(comp.competitors) ? (comp.competitors as Record<string, unknown>[]) : [];
      const home = teams.find((team) => team.homeAway === "home");
      const away = teams.find((team) => team.homeAway === "away");
      const homeAbbr = String((home?.team as Record<string, unknown> | undefined)?.abbreviation ?? "");
      const awayAbbr = String((away?.team as Record<string, unknown> | undefined)?.abbreviation ?? "");
      const label = `${awayAbbr} @ ${homeAbbr}`;
      names.push(label);
      const index = await getJson(
        `https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/${id}/competitions/${id}/odds?limit=5`,
      );
      const item = Array.isArray(index?.items) ? (index?.items as Record<string, unknown>[])[0] : null;
      const ref = String(item?.$ref ?? "");
      if (!ref) {
        skipped += 1;
        continue;
      }
      const odds = await getJson(ref);
      const homeAmerican = americanOf((odds?.homeTeamOdds as Record<string, unknown> | undefined) ?? null);
      const awayAmerican = americanOf((odds?.awayTeamOdds as Record<string, unknown> | undefined) ?? null);
      if (homeAmerican == null || awayAmerican == null) {
        skipped += 1;
        continue;
      }
      priced += 1;
      const homeSide = side(homeAbbr);
      const awaySide = side(awayAbbr);
      if (!homeSide || !awaySide) {
        skipped += 1;
        note = `${label} has a price, but the team is not on the card. No bet.`;
        continue;
      }
      const injuriesClear = await injuryReportClear(id);
      const sim = simulateNba({ home: homeSide, away: awaySide, n: 400, seed: Number(id.slice(-6)) || 1, homeField: true, spread: null, totalLine: null });
      sims += 1;
      const homeFair = devigPair(homeAmerican, awayAmerican).fairA;
      const awayFair = 1 - homeFair;
      const choices = [
        { key: "ml-home", title: `${homeAbbr} moneyline`, model: sim.homeWins / sim.n, american: homeAmerican, fair: homeFair, side: "home" as const },
        { key: "ml-away", title: `${awayAbbr} moneyline`, model: sim.awayWins / sim.n, american: awayAmerican, fair: awayFair, side: "away" as const },
      ];
      const eventStart = String(comp.date ?? event.date ?? "");
      const awayName = String((away?.team as Record<string, unknown> | undefined)?.displayName ?? awayAbbr);
      const homeName = String((home?.team as Record<string, unknown> | undefined)?.displayName ?? homeAbbr);
      if (usesPostgres() && Number.isFinite(Date.parse(eventStart))) {
        for (const choice of choices) {
          const ev = choice.model * toDecimal(choice.american) - 1;
          const gap = choice.model - choice.fair;
          await savePrediction({
            id: `nba:${id}:moneyline:${choice.side}`,
            eventId: id,
            sport: "nba",
            game: label,
            market: "moneyline",
            side: choice.side,
            line: null,
            title: choice.title + ` · ${label}`,
            modelProbability: choice.model,
            marketPrice: choice.fair,
            recommended: injuriesClear && ev >= 0.05 && ev <= 0.14 && gap >= 0.04,
            eventStart,
            awayTeam: awayName,
            homeTeam: homeName,
          });
        }
      }
      // Mark the event checked only after immutable history writes succeed.
      // A database failure must leave the event eligible for the next scan.
      if (usesPostgres() && !Number.isFinite(Date.parse(eventStart))) {
        skipped += 1;
        note = `${label} has no valid event start time. No prediction or bet was recorded.`;
        continue;
      }
      await rememberChecked(id);
      const play = choices
        .map((choice) => ({ ...choice, ev: choice.model * toDecimal(choice.american) - 1, gap: choice.model - choice.fair }))
        .filter((choice) => injuriesClear && choice.ev >= 0.05 && choice.ev <= 0.14 && choice.gap >= 0.04)
        .sort((a, b) => b.ev - a.ev)[0];
      seen.add(id);
      if (!play) {
        skipped += 1;
        note = injuriesClear
          ? `${label} was priced and simulated. The return was not high enough. No bet.`
          : `${label} was priced and simulated, but a complete clear injury report was not available. No bet.`;
        continue;
      }
      const stake = paperStake(bankrollOf(book.tickets), bookOpen(book.tickets, "best-value"), play.model, play.american);
      if (stake < 1) {
        note = `${label} cleared the price, but the book is at its 10% cap. No bet.`;
        continue;
      }
      if (open.length > 0) {
        note = `${label} was evaluated. Not recorded. ${open.length} ticket${open.length === 1 ? "" : "s"} still open.`;
        continue;
      }
      const added = await addTicket({
        id: `best-value:${id}:${play.key}`,
        strategy: "best-value",
        gameId: id,
        key: play.key,
        title: `${play.title} · ${label}`,
        sport: "nba",
        model: play.model,
        american: play.american,
        stake,
        market: "moneyline",
        line: null,
        side: play.side,
        result: null,
        profit: null,
      });
      if (added === "duplicate") {
        note = `${label} is already on the book.`;
        continue;
      }
      recorded += 1;
      note = `Recorded ${play.title} at ${play.american > 0 ? "+" : ""}${play.american} for $${stake}.`;
      break;
    }
    if (recorded) break;
  }

  if (!recorded && priced === 0) note = `${scanned} scheduled games. No two-sided price yet. No new bet.`;
  const result: AutoResult = {
    at: new Date().toISOString(),
    scanned,
    priced,
    sims,
    skipped,
    recorded,
    names: names.slice(0, 6),
    note,
  };
  await markJob("scan", note);
  return result;
}
