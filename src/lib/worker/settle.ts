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
