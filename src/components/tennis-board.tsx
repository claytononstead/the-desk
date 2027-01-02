import { useEffect, useState } from "react";
import { gradeTennis, loadTennis } from "@/lib/slate/server";
import type { TennisRow, TennisSlate } from "@/lib/slate/tennis";
import { recordPredictionHistory } from "@/lib/worker/server";

const KEY = "desk-tennis-v1";

type Call = {
  id: string;
  pick: string;
  opponent: string;
  model: number;
  ask: number | null;
  grade?: "hit" | "miss" | "void";
};

function cents(n: number): string {
  return `${Math.round(n * 100)}¢`;
}

function rule(row: TennisRow): string {
  if (row.settlement === "walkover") return "Walkover before a point. Not graded. Some books settle this 50/50. This one stays out of the hit rate.";
  if (row.settlement === "retirement") return "Retired after play began. The player who advances wins the match.";
  if (row.settlement === "final") return "Completed match. The winner is the result.";
  return "If a player retires after a point, the other player wins. If the match is a walkover before a point, it is not graded.";
}

function verdict(row: TennisRow): string {
  if (!row.bet) return row.block || "Not a bet.";
  if (row.ask == null || row.edge == null) return "Not a bet. There is no executable ask.";
  return `Buy ${row.pick}. Model ${Math.round(row.pickModel * 100)}%. Ask ${cents(row.ask)}. Edge ${Math.round(row.edge * 100)}¢.`;
}

function Row({ row }: { row: TennisRow }) {
  return (
    <li className="rounded-lg border border-line bg-surface p-3">
      <p className="text-lg text-ink">
        {row.bet ? "Bet · " : ""}
        {row.pick}
      </p>
      <p className="mt-1 text-xs text-muted">
        {row.tour} · {row.player}
        {row.rank > 0 ? ` #${row.rank}` : ""} vs {row.opponent}
        {row.opponentRank > 0 ? ` #${row.opponentRank}` : ""}
        {row.detail ? ` · ${row.detail}` : ""}
      </p>
      <p className="mt-2 text-sm text-ink">{verdict(row)}</p>
      <p className="mt-1 text-sm text-ink">{row.read}</p>
      {row.block ? <p className="mt-1 text-sm text-ada">{row.block}</p> : null}
      <p className="mt-1 text-sm text-ada">{rule(row)}</p>
      <p className="mt-1 text-xs text-muted">Match winner only. Set winner, total sets, and total games are not bets.</p>
    </li>
  );
}

export function TennisBoard() {
  const [slate, setSlate] = useState<TennisSlate | null>(null);
  const [error, setError] = useState("");
  const [logged, setLogged] = useState(0);
  const [settled, setSettled] = useState(0);
  const [record, setRecord] = useState("None of the logged matches have a final result yet.");

  useEffect(() => {
    let stop = false;
    void loadTennis()
      .then(async (next) => {
        if (stop) return;
        setSlate(next);
        const historyRows = next.rows.filter((row) => row.state === "pre" && row.ask != null && row.eventStart && Number.isFinite(Date.parse(row.eventStart))).map((row) => ({
          id: "tennis:" + row.eventStart + ":" + row.player + "|" + row.opponent,
          eventId: row.player + "|" + row.opponent,
          sport: "tennis",
          game: row.player + " vs " + row.opponent,
          market: "moneyline",
          side: row.pick === row.player ? "away" : "home",
          line: null,
          title: row.pick + " match winner vs " + (row.pick === row.player ? row.opponent : row.player),
          modelProbability: row.pickModel,
          marketPrice: row.ask as number,
          recommended: row.bet,
          eventStart: row.eventStart,
          awayTeam: row.player,
          homeTeam: row.opponent,
        }));
        if (historyRows.length) void recordPredictionHistory({ data: { rows: historyRows } }).catch(() => undefined);
        const book = read();
        for (const row of next.rows) {
          const id = `${row.player}|${row.opponent}`;
          if (row.state === "pre" && row.settlement === "pending" && !book[id]) {
            book[id] = { id, pick: row.pick, opponent: row.pick === row.player ? row.opponent : row.player, model: row.pickModel, ask: row.ask };
          }
          const call = book[id];
          if (!call || call.grade || row.state !== "post") continue;
          if (row.settlement === "walkover") call.grade = "void";
          else if (row.winner && row.winner === call.pick) call.grade = "hit";
          else if (row.winner) call.grade = "miss";
        }
        localStorage.setItem(KEY, JSON.stringify(book));
        const pending = Object.values(book).filter((row) => !row.grade).slice(0, 12);
        if (pending.length) {
          try {
            const grades = await gradeTennis({ data: { calls: pending.map((row) => ({ id: row.id, pick: row.pick })) } });
            for (const grade of grades) {
              const call = book[grade.id];
              if (call && !call.grade) call.grade = grade.grade;
            }
            localStorage.setItem(KEY, JSON.stringify(book));
          } catch {
            // The log is saved. Grading can wait for the next load.
          }
        }
        if (stop) return;
        const rows = Object.values(book);
        const graded = rows.filter((row) => row.grade === "hit" || row.grade === "miss");
        const hits = graded.filter((row) => row.grade === "hit").length;
        const average = graded.length ? graded.reduce((sum, row) => sum + row.model, 0) / graded.length : 0;
        setLogged(rows.length);
        setSettled(graded.length);
        setRecord(graded.length ? `${hits} of ${graded.length} hit. The average logged chance was ${Math.round(average * 100)}%.` : "None of the logged matches have a final result yet.");
      })
      .catch((err: unknown) => {
        if (!stop) setError(err instanceof Error ? err.message : "Tennis did not load.");
      });
    return () => {
      stop = true;
    };
  }, []);

  const bets = slate?.rows.filter((row) => row.bet) ?? [];
  const rest = slate?.rows.filter((row) => !row.bet) ?? [];

  return (
    <div className="mt-4">
      <p className="text-sm text-muted">Women's ITF and WTA use finished matches since November 15: record, opponent results, rest, and match length. That is not a win probability without serve and return points. Unfinished matches stay ungraded.</p>
      {error ? <p className="mt-2 text-sm text-rocco">{error}</p> : null}
      {!slate && !error ? <p className="mt-2 text-sm text-muted">Loading matches.</p> : null}
      {slate ? (
        <>
          <p className="mt-2 text-sm text-muted">{slate.note}</p>
          <p className="mt-1 text-xs text-muted">
            {logged} predictions logged. {settled} graded. {record} Walkovers stay out of the hit rate.
          </p>
          {slate.rows.length === 0 ? <p className="mt-3 text-sm text-ink">No matches on the board. A ranking gap is not a match, so it is not shown.</p> : null}
          {bets.length > 0 ? (
            <ul className="mt-3 flex flex-col gap-2">
              {bets.map((row) => (
                <Row key={`${row.player}-${row.opponent}`} row={row} />
              ))}
            </ul>
          ) : slate.rows.length > 0 ? (
            <p className="mt-3 text-sm text-ink">No match winner beats the ask.</p>
          ) : null}
          {rest.length > 0 ? (
            <ul className="mt-3 flex flex-col gap-2">
              {rest.map((row) => (
                <Row key={`${row.player}-${row.opponent}-rest`} row={row} />
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function read(): Record<string, Call> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}") as Record<string, Call>;
  } catch {
    return {};
  }
}
