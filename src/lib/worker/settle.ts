import { settlePaper } from "@/lib/desk/paper";
import {
  bankrollOf,
  markJob,
  readBook,
  settleTicket,
  readOpenPredictions,
  settlePrediction,
} from "@/lib/worker/store";

async function finalScore(gameId: string): Promise<{ away: number; home: number } | null> {
  try {
    const response = await fetch(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${gameId}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { header?: { competitions?: Record<string, unknown>[] } };
    const comp = data.header?.competitions?.[0];
    if (!comp) return null;
    const status = ((comp.status as { type?: { completed?: boolean; state?: string } } | undefined)?.type ?? {}) as {
      completed?: boolean;
      state?: string;
    };
    if (status.completed !== true && status.state !== "post") return null;
    const teams = Array.isArray(comp.competitors) ? (comp.competitors as { homeAway?: string; score?: string }[]) : [];
    const away = Number(teams.find((team) => team.homeAway === "away")?.score);
    const home = Number(teams.find((team) => team.homeAway === "home")?.score);
    if (!Number.isFinite(away) || !Number.isFinite(home)) return null;
    return { away, home };
  } catch {
    return null;
  }
}
async function predictionFinalScore(
  sport: string,
  eventStart: string,
  awayTeam: string,
  homeTeam: string,
): Promise<{ away: number; home: number } | null> {
  const league =
    sport === "nfl"
      ? "football/nfl"
      : sport === "college"
        ? "basketball/mens-college-basketball"
        : "basketball/nba";

  const date = new Date(eventStart)
    .toISOString()
    .slice(0, 10)
    .replaceAll("-", "");

  try {
    const response = await fetch(
      `https://site.api.espn.com/apis/site/v2/sports/${league}/scoreboard?dates=${date}`,
      { signal: AbortSignal.timeout(8000) },
    );

    if (!response.ok) return null;

    const data = (await response.json()) as {
      events?: {
        competitions?: {
          status?: {
            type?: { completed?: boolean; state?: string };
          };
          competitors?: {
            homeAway?: string;
            score?: string;
            team?: {
              abbreviation?: string;
              displayName?: string;
              shortDisplayName?: string;
              name?: string;
            };
          }[];
        }[];
      }[];
    };

    const normalize = (value: string) =>
      value.toLowerCase().replace(/[^a-z0-9]/g, "");

    const matches = (team: NonNullable<NonNullable<NonNullable<typeof data.events>[number]["competitions"]>[number]["competitors"]>[number]["team"], name: string) => {
      const target = normalize(name);
      return [
        team?.abbreviation,
        team?.displayName,
        team?.shortDisplayName,
        team?.name,
      ].some((value) => value && normalize(value) === target);
    };

    for (const event of data.events ?? []) {
      const competition = event.competitions?.[0];
      if (!competition) continue;

      const status = competition.status?.type;
      if (status?.completed !== true && status?.state !== "post") continue;

      const teams = competition.competitors ?? [];
      const away = teams.find((team) =>
        team.homeAway === "away" && matches(team.team, awayTeam),
      );
      const home = teams.find((team) =>
        team.homeAway === "home" && matches(team.team, homeTeam),
      );

      if (!away || !home) continue;

      const awayScore = Number(away.score);
      const homeScore = Number(home.score);

      if (!Number.isFinite(awayScore) || !Number.isFinite(homeScore)) {
        continue;
      }

      return { away: awayScore, home: homeScore };
    }
  } catch {
    return null;
  }

  return null;
}
export async function runSettlement(): Promise<string> {
  const book = await readBook();
  const open = book.tickets.filter((ticket) => ticket.result == null);
  let settled = 0;
  let waiting = 0;
  for (const ticket of open) {
    const score = await finalScore(ticket.gameId);
    if (!score) {
      waiting += 1;
      continue;
    }
    const graded = settlePaper(ticket, score.away, score.home);
    if (!graded.result || graded.profit == null) continue;
    const once = await settleTicket(ticket.id, graded.result, graded.profit);
    if (once === "settled") settled += 1;
  }
  const after = await readBook();
  const note =
    open.length === 0
      ? `No open tickets. Bankroll $${bankrollOf(after.tickets)}.`
      : `Settled ${settled}. ${waiting} still waiting on a final score. Bankroll $${bankrollOf(after.tickets)}.`;
  await markJob("settle", note);
  return note;
}
