import { useEffect, useState } from "react";
import { loadEdgeBoard } from "@/lib/poly/server";
import type { EdgeBoard } from "@/lib/poly/scan";
import type { Play } from "@/lib/poly/filter";
import type { DeskSport } from "@/components/sport-desk";

function Card({ play }: { play: Play }) {
  const edge = play.fairCents - play.askCents;
  const per100 = play.askCents > 0 ? 100 * (play.fairCents / play.askCents - 1) : 0;
  return (
    <article className="rounded-lg border border-line bg-surface p-4">
      <p className="text-lg font-medium leading-snug text-ink">{play.title}</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Stat label="Price" value={`${play.askCents}¢`} />
        <Stat label="This ticket" value={`${play.fairCents}%`} />
        <Stat label="Edge" value={`${edge > 0 ? "+" : ""}${edge}¢`} tone={edge >= 5 ? "good" : "bad"} />
        <Stat label="Per $100" value={`${per100 > 0 ? "+" : ""}$${Math.round(per100)}`} tone={per100 > 0 ? "good" : "bad"} />
      </div>
      <p className="mt-3 text-sm text-ink">
        Win {play.winCents == null ? "—" : `${play.winCents}%`} · Cover {play.coverCents == null ? "—" : `${play.coverCents}%`} · Ticket {play.fairCents}%
      </p>
      <p className="mt-1 text-sm text-ink">{play.support}</p>
      <p className="mt-1 text-sm text-ada">{play.kill}</p>
      <p className="mt-1 text-xs text-muted">{play.method}</p>
    </article>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  const color = tone === "good" ? "text-enzo" : tone === "bad" ? "text-rocco" : "text-ink";
  return (
    <div className="rounded-md border border-line bg-bg px-3 py-2">
      <p className="font-mono text-[10px] uppercase tracking-widest text-muted">{label}</p>
      <p className={`mt-1 text-lg tabular-nums ${color}`}>{value}</p>
    </div>
  );
}

export function PolyDesk({ sport, bankroll }: { sport: DeskSport; bankroll: number }) {
  const [board, setBoard] = useState<EdgeBoard | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function refresh(fresh: boolean, attempt = 0) {
    setLoading(true);
    setError("");
    try {
      setBoard(await loadEdgeBoard({ data: { fresh } }));
    } catch (err) {
      const message = err instanceof Error ? err.message : "The prices did not load.";
      if (attempt < 1 && /abort|terminated|network|timed out|failed to fetch/i.test(message)) {
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        await refresh(fresh, attempt + 1);
        return;
      }
      setError(/abort|terminated|cf-ray/i.test(message) ? "The price pull was cut off. Hit refresh once more." : message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (sport === "nhl") return;
    const timer = window.setTimeout(() => {
      void refresh(true);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [sport]);

  const isProp = (play: Play) => / over | under /.test(play.title);
  const plays = (board?.plays ?? [])
    .filter((play) => play.sport === sport && !isProp(play))
    .sort((a, b) => b.fairCents - b.askCents - (a.fairCents - a.askCents))
    .filter((play, index, rows) => {
      const game = play.title.split(" · ").pop() ?? play.title;
      return rows.findIndex((row) => (row.title.split(" · ").pop() ?? row.title) === game) === index;
    })
    .slice(0, 3);
  const props = (board?.plays ?? [])
    .filter((play) => play.sport === sport && isProp(play))
    .sort((a, b) => b.fairCents - b.askCents - (a.fairCents - a.askCents))
    .filter((play, index, rows) => {
      const player = play.title.split(" over ")[0] ?? play.title;
      return rows.findIndex((row) => (row.title.split(" over ")[0] ?? row.title) === player) === index;
    })
    .slice(0, 3);

  return (
    <section className="mt-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-mono text-xs uppercase tracking-widest text-enzo">Buy</h2>
        <button
          type="button"
          onClick={() => void refresh(true)}
          disabled={loading || sport === "nhl"}
          className="h-10 rounded-lg border border-line px-3 text-sm text-ink disabled:opacity-50"
        >
          {loading ? "Loading…" : "Refresh prices"}
        </button>
      </div>
      <p className="mt-1 text-sm text-muted">Expected value first. Model minus the ask, at least 5¢. A high hit rate with no edge stays off.</p>
      {sport === "nhl" ? (
        <p className="mt-3 text-sm text-muted">NHL stays on the model: moneyline, spread, total, and goals, assists, and points.</p>
      ) : null}
      {error ? <p className="mt-3 text-sm text-rocco">{error}</p> : null}
      {sport !== "nhl" && board ? (
        <p className="mt-2 text-xs text-muted">
          Checked {board.checked}
          {board.waiting ? ` · ${board.waiting} waiting on injury tags` : ""}
        </p>
      ) : null}
      {sport !== "nhl" && !board && !loading ? (
        <p className="mt-3 text-sm text-ink">Prices are not checked yet. Refresh when you want the buy call.</p>
      ) : null}
      {sport !== "nhl" && board && plays.length === 0 ? (
        <p className="mt-3 text-sm text-ink">NO PLAYS TODAY.</p>
      ) : null}
      {plays.length > 0 ? (
        <div className="mt-3 flex flex-col gap-3">
          {plays.map((play) => (
            <Card key={play.id} play={play} />
          ))}
        </div>
      ) : null}
      {sport !== "nhl" && board ? (
        <div className="mt-6">
          <h2 className="font-mono text-xs uppercase tracking-widest text-enzo">Props</h2>
          <p className="mt-1 text-sm text-muted">
            Season log, last 15, and a floor above the number. The price still has to be +EV.
          </p>
          {props.length === 0 ? (
            <p className="mt-3 text-sm text-ink">NO PROPS TODAY.</p>
          ) : (
            <div className="mt-3 flex flex-col gap-3">
              {props.map((play) => (
                <Card key={play.id} play={play} />
              ))}
            </div>
          )}
        </div>
      ) : null}
      {sport !== "nhl" && board?.movements.some((row) => row.sport === sport) ? (
        <div className="mt-6">
          <h2 className="font-mono text-xs uppercase tracking-widest text-muted">Market movement · 2¢ or more</h2>
          <p className="mt-1 text-xs text-muted">Observed pregame price changes. The original model is held fixed; alerts flag when the remaining edge falls below 5¢.</p>
          <div className="mt-3 flex flex-col gap-2">
            {board.movements.filter((row) => row.sport === sport).slice(0, 5).map((row) => (
              <div key={row.id} className="rounded-lg border border-line bg-surface px-3 py-3">
                <p className="text-sm font-medium text-ink">{row.title}</p>
                <p className="mt-1 text-xs text-muted">
                  Ask moved {row.moveCents > 0 ? "up" : "down"} {Math.abs(row.moveCents)}¢ · {Math.round(row.previousAsk * 100)}¢ → {Math.round(row.currentAsk * 100)}¢ · remaining edge {row.edgeNowCents > 0 ? "+" : ""}{row.edgeNowCents}¢
                </p>
                {row.edgeGone ? <p className="mt-1 text-xs text-rocco">Edge alert: below the 5¢ minimum. Recheck price; this is no longer an eligible entry.</p> : <p className="mt-1 text-xs text-muted">Edge remains above the 5¢ minimum at the last saved model probability.</p>}
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {sport !== "nhl" && board?.watched.some((row) => row.sport === sport) ? (
        <div className="mt-6">
          <h2 className="font-mono text-xs uppercase tracking-widest text-muted">Research only · not bets</h2>
          <p className="mt-1 text-xs text-muted">These markets were checked but did not pass all recommendation safeguards.</p>
          <div className="mt-3 flex flex-col gap-2">
            {board.watched.filter((row) => row.sport === sport).slice(0, 6).map((row) => (
              <div key={row.id} className="rounded-lg border border-line bg-surface px-3 py-3">
                <p className="text-sm font-medium text-ink">{row.title}</p>
                <p className="mt-1 text-xs text-muted">Market ask {Math.round(row.ask * 100)}¢ · model {Math.round(row.model * 100)}%</p>
                <p className="mt-1 text-xs text-ada">{row.reason}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
