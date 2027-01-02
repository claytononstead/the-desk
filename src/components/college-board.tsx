import { useEffect, useState } from "react";
import { devigPair, isHeavyFavorite, parseAmerican, toDecimal } from "@/lib/desk/price";
import { loadCollege } from "@/lib/slate/server";
import { recordPredictionHistory } from "@/lib/worker/server";
import { waitNote } from "@/lib/slate/stake";
import type { CollegeGame, CollegeSlate } from "@/lib/slate/ncaab";

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

function Game({ game }: { game: CollegeGame }) {
  const heavyAway = isHeavyFavorite(game.mlAway);
  const heavyHome = isHeavyFavorite(game.mlHome);
  const good = Boolean(game.lean);
  const markets = [
    game.spread ? `Spread ${game.spread} · away ${game.spreadAway || "—"} · home ${game.spreadHome || "—"}` : "",
    game.mlAway || game.mlHome ? `ML ${game.mlAway || "—"} / ${game.mlHome || "—"}` : "",
    game.total ? `Total ${game.total}${game.overPrice || game.underPrice ? ` · over ${game.overPrice || "—"} · under ${game.underPrice || "—"}` : ""}` : "",
  ].filter(Boolean);
  return (
    <li className={`rounded-lg border bg-surface p-3 font-mono ${good ? "border-enzo/50" : "border-line"}`}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm text-ink">
          {good ? "PICK  " : ""}
          {game.awayRank ? `${game.awayRank} ` : ""}
          {game.away}
          <span className="text-muted"> @ </span>
          {game.homeRank ? `${game.homeRank} ` : ""}
          {game.home}
        </p>
        <p className="text-xs text-muted">
          {game.state === "in" ? `LIVE ${game.awayScore}–${game.homeScore}` : game.state === "post" ? `FINAL ${game.awayScore}–${game.homeScore}` : game.status.replace(/\s*EST/i, "").replace(/\d+\s*[-–]\s*\d+/g, "").trim() || "Scheduled"}
        </p>
      </div>
      <p className="mt-1 text-xs text-muted">
        {game.awayRecord || "—"} / {game.homeRecord || "—"}
      </p>
      {markets.length > 0 ? (
        <p className={`mt-2 text-xs ${heavyAway || heavyHome ? "text-ada" : "text-ink"}`}>
          {markets.join(" · ")}
          {heavyAway || heavyHome ? "  HEAVY" : ""}
        </p>
      ) : null}
      {game.modelMargin != null && game.homeWin != null ? (
        <p className="mt-1 text-xs text-muted">
          {game.modelMargin >= 0 ? game.home : game.away} by {Math.abs(game.modelMargin).toFixed(1)} · home {pct(game.homeWin)}
          {game.modelAway != null && game.modelHome != null ? ` · ${game.modelAway.toFixed(0)}–${game.modelHome.toFixed(0)}` : ""}
        </p>
      ) : null}
      {game.lean ? <p className="mt-1 text-xs text-enzo">{game.lean}</p> : null}
      {waitNote(game.status, null, game.state) ? (
        <p className="mt-1 text-xs text-ada">{waitNote(game.status, null, game.state)}</p>
      ) : null}
    </li>
  );
}

export function CollegeBoard() {
  const [slate, setSlate] = useState<CollegeSlate | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stop = false;
    void loadCollege()
      .then((next) => {
        if (stop) return;
        setSlate(next);
        const rows = next.games.flatMap((game) => {
          if (game.state !== "pre" || !game.eventStart || !Number.isFinite(Date.parse(game.eventStart)) || game.homeWin == null) return [];
          const homeAmerican = parseAmerican(game.mlHome);
          const awayAmerican = parseAmerican(game.mlAway);
          if (homeAmerican == null || awayAmerican == null) return [];
          const fairHome = devigPair(homeAmerican, awayAmerican).fairA;
          const sides = [
            { side: "home" as const, model: game.homeWin, american: homeAmerican, fair: fairHome },
            { side: "away" as const, model: 1 - game.homeWin, american: awayAmerican, fair: 1 - fairHome },
          ];
          return sides.map((row) => ({
            id: "cbb:" + game.id + ":moneyline:" + row.side,
            eventId: game.id, sport: "cbb", game: game.away + " @ " + game.home,
            market: "moneyline", side: row.side, line: null,
            title: (row.side === "home" ? game.home : game.away) + " moneyline · " + game.away + " @ " + game.home,
            modelProbability: row.model, marketPrice: row.fair,
            recommended: row.model * toDecimal(row.american) - 1 >= 0.05 && row.model * toDecimal(row.american) - 1 <= 0.14 && row.model - row.fair >= 0.04,
            eventStart: game.eventStart, awayTeam: game.away, homeTeam: game.home,
          }));
        });
        if (rows.length) void recordPredictionHistory({ data: { rows } }).catch(() => undefined);
      })
      .catch((err: unknown) => {
        if (!stop) setError(err instanceof Error ? err.message : "College did not load.");
      });
    return () => {
      stop = true;
    };
  }, []);

  const open = slate?.games.filter((game) => game.state !== "post") ?? [];
  const finals = slate?.games.filter((game) => game.state === "post") ?? [];

  return (
    <div className="mt-4">
      {error ? <p className="text-sm text-rocco">{error}</p> : null}
      {!slate && !error ? <p className="mt-2 text-sm text-muted">Loading the college slate.</p> : null}
      {slate ? (
        <>
          <p className="mt-2 text-sm text-muted">{slate.note}</p>
          {open.length === 0 ? <p className="mt-3 text-sm text-ink">No games left on the board.</p> : null}
          <ul className="mt-3 flex flex-col gap-3">
            {open.map((game) => (
              <Game key={game.id} game={game} />
            ))}
          </ul>
          {finals.length > 0 ? (
            <details className="mt-4 rounded-lg border border-line bg-surface px-4 py-3">
              <summary className="cursor-pointer text-sm text-ink">Final ({finals.length})</summary>
              <ul className="mt-3 flex flex-col gap-3">
                {finals.map((game) => (
                  <Game key={game.id} game={game} />
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
