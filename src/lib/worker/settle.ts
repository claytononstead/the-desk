import { settlePaper } from "@/lib/desk/paper";
import { gradeTennisCalls } from "@/lib/slate/tennis-grade";
import {
  bankrollOf,
  markJob,
  readBook,
  settleTicket,
  readOpenPredictions,
  settlePrediction,
} from "@/lib/worker/store";


async function finalScore(gameId: string, sport: string): Promise<{ away: number; home: number } | null> {
  const leagues: Record<string, string> = {
    nba: "basketball/nba",
    nfl: "football/nfl",
    cbb: "basketball/mens-college-basketball",
    nhl: "hockey/nhl",
  };
  const league = leagues[sport];
  if (!league || !gameId) return null;
  try {
    const response = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${league}/summary?event=${encodeURIComponent(gameId)}`, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    const data = (await response.json()) as { header?: { competitions?: Record<string, unknown>[] } };
    const comp = data.header?.competitions?.[0];
    if (!comp) return null;
    const status = ((comp.status as { type?: { completed?: boolean; state?: string } } | undefined)?.type ?? {});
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
function gradePrediction(
  prediction: Awaited<ReturnType<typeof readOpenPredictions>>[number],
  score: { away: number; home: number },
): "hit" | "miss" | "push" {
  const { market, side, line } = prediction;
  const { away, home } = score;

  if (market === "moneyline") {
    const won =
      side === "home" ? home > away :
      side === "away" ? away > home :
      false;

    return home === away ? "push" : won ? "hit" : "miss";
  }

  if (market === "spread" && line != null) {
    const selectedScore = side === "home" ? home : away;
    const otherScore = side === "home" ? away : home;
    const margin = selectedScore + line - otherScore;

    return margin === 0 ? "push" : margin > 0 ? "hit" : "miss";
  }

  if (market === "total" && line != null) {
    const total = away + home;
    if (total === line) return "push";

    const won =
      side === "over" ? total > line :
      side === "under" ? total < line :
      false;

    return won ? "hit" : "miss";
  }

  throw new Error(`Cannot grade prediction ${prediction.id}: invalid market or line.`);
}
export async function runSettlement(): Promise<string> {
  const book = await readBook();
  const open = book.tickets.filter((ticket) => ticket.result == null);
  let settled = 0;
  let waiting = 0;
  for (const ticket of open) {
    const score = await finalScore(ticket.gameId, ticket.sport);
    if (!score) {
      waiting += 1;
      continue;
    }
    const graded = settlePaper(ticket, score.away, score.home);
    if (!graded.result || graded.profit == null) continue;
    const once = await settleTicket(ticket.id, graded.result, graded.profit);
    if (once === "settled") settled += 1;
  }
    const predictions = await readOpenPredictions();
  let predictionsSettled = 0;
  let predictionsWaiting = 0;
  let predictionsUnsupported = 0;

  const tennisPending = predictions.filter((prediction) => prediction.sport === "tennis");
  if (tennisPending.length) {
    const grades = await gradeTennisCalls(tennisPending.slice(0, 12).map((prediction) => ({
      id: prediction.eventId,
      pick: prediction.side === "away" ? prediction.awayTeam : prediction.homeTeam,
    })));
    const byEvent = new Map(grades.map((grade) => [grade.id, grade.grade]));
    for (const prediction of tennisPending) {
      const grade = byEvent.get(prediction.eventId);
      if (!grade) { predictionsWaiting += 1; continue; }
      const result = grade === "void" ? "push" : grade;
      const once = await settlePrediction(prediction.id, result);
      if (once === "settled") predictionsSettled += 1;
    }
  }
  for (const prediction of predictions) {
    if (prediction.sport === "tennis") continue;
    if (!["nba", "nfl", "cbb", "nhl"].includes(prediction.sport)) {
      predictionsUnsupported += 1;
      continue;
    }
    const score = await finalScore(prediction.eventId, prediction.sport);

    if (!score) {
      predictionsWaiting += 1;
      continue;
    }

    const result = gradePrediction(prediction, score);
    const once = await settlePrediction(prediction.id, result);

    if (once === "settled") predictionsSettled += 1;
  }
  const after = await readBook();
  const note =
    `Tickets: ${settled} settled, ${waiting} waiting. Predictions: ${predictionsSettled} settled, ${predictionsWaiting} waiting, ${predictionsUnsupported} unsupported sport(s). ` +
    `Open tickets: ${after.tickets.filter((ticket) => ticket.result == null).length}. Bankroll ${bankrollOf(after.tickets)}.`;
  await markJob("settle", note);
  return note;
}
