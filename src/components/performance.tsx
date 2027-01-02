import { useEffect, useState } from "react";
import { calibration, gradeContract, type GradedBet, type OpenBet } from "@/lib/desk/grade";
import type { MissNote } from "@/lib/desk/miss";
import { FOOTBALL_MARKETS, splitScore, summarizeSplits, type SplitScore } from "@/lib/desk/split";
import { gradeParlay, type GradedParlay, type StoredParlay } from "@/lib/slate/stake";
import { loadBoxes, loadSlate } from "@/lib/slate/server";
import { loadPredictionBacktest, loadPredictionPerformance } from "@/lib/worker/server";

type Row = {
  id: string;
  game: string;
  note: MissNote;
  american?: number | null;
  model?: number;
};

function readRows(): Row[] {
  try {
    const raw = localStorage.getItem("desk-misses-v1");
    return raw ? (JSON.parse(raw) as Row[]) : [];
  } catch {
    return [];
  }
}

function unitProfit(american: number, hit: boolean): number {
  const decimal = american > 0 ? 1 + american / 100 : 1 + 100 / Math.abs(american);
  return hit ? decimal - 1 : -1;
}

type WalkForwardPerformance = { sport: string; market: string; samples: number; rawBrier: number | null; calibratedBrier: number | null; marketBrier: number | null; recommendedRoi: number | null; averageClvCents: number | null; calibrationSamples: number; };
type HistoricalPerformance = { sport: string; market: string; recommended: boolean; settled: number; hits: number; misses: number; pushes: number; hitRate: number | null; averageModelProbability: number | null; brierScore: number | null; averageClvCents: number | null; clvSamples: number; averagePolyReturn: number | null; polyReturnSamples: number; };

export function Performance() {
  const [rows, setRows] = useState<Row[]>([]);
  const [graded, setGraded] = useState<GradedBet[]>([]);
  const [propGraded, setPropGraded] = useState<GradedBet[]>([]);
  const [logged, setLogged] = useState(0);
  const [propSettled, setPropSettled] = useState(0);
  const [splits, setSplits] = useState<SplitScore[]>([]);
  const [parlayRows, setParlayRows] = useState<GradedParlay[]>([]);
  const [parlayOpen, setParlayOpen] = useState(0);
  const [checking, setChecking] = useState(false);
  const [historical, setHistorical] = useState<HistoricalPerformance[]>([]);
  const [backtest, setBacktest] = useState<WalkForwardPerformance[]>([]);

  useEffect(() => {
    let stop = false;
    void loadPredictionPerformance()
      .then((data) => { if (!stop) setHistorical(data as HistoricalPerformance[]); })
      .catch(() => { if (!stop) setHistorical([]); });
    return () => { stop = true; };
  }, []);
  useEffect(() => {
    const load = () => setRows(readRows());
    load();
    window.addEventListener("desk-misses", load);
    return () => window.removeEventListener("desk-misses", load);
  }, []);

  useEffect(() => {
    let stop = false;
    void (async () => {
      setChecking(true);
      try {
        const ledger = JSON.parse(localStorage.getItem("desk-ledger-v1") || "[]") as OpenBet[];
        const done = JSON.parse(localStorage.getItem("desk-graded-v1") || "[]") as GradedBet[];
        const seen = new Set(done.map((row) => row.id));
        const finals = (
          await Promise.all(
            (["nba", "nfl", "nhl"] as const).map(async (sport) => {
              try {
                return (await loadSlate({ data: { sport } })).games.filter((game) => game.state === "post");
              } catch {
                return [];
              }
            }),
          )
        ).flat();
        for (const bet of ledger) {
          if (seen.has(bet.id)) continue;
          const game = finals.find((row) => `${row.awayAbbr} @ ${row.homeAbbr}` === bet.game);
          if (!game) continue;
          const result = gradeContract(bet, Number(game.awayScore), Number(game.homeScore));
          if (result == null) continue;
          done.push({
            id: bet.id,
            game: bet.game,
            title: bet.title,
            contract: bet.contract,
            hit: result === true,
            ...(result === "push" ? { result } : {}),
          });
          seen.add(bet.id);
        }
        localStorage.setItem("desk-graded-v1", JSON.stringify(done.slice(-200)));
        if (!stop) setGraded(done);
      } catch {
        if (!stop) setGraded([]);
      } finally {
        if (!stop) setChecking(false);
      }
      try {
        const calls = JSON.parse(localStorage.getItem("desk-prop-calls-v1") || "[]") as {
          id: string;
          eventId: string;
          title: string;
          contract: number;
          player: string;
          stat: string;
          side: "over" | "under";
          line: number;
          projection?: number;
          odds?: number | null;
          recommended?: boolean;
        }[];
        if (!stop) setLogged(calls.length);
        const already = JSON.parse(localStorage.getItem("desk-prop-graded-v1") || "[]") as GradedBet[];
        if (!stop) setPropGraded(already);
        const seen = new Set(already.map((row) => row.id));
        const slate = await loadSlate({ data: { sport: "nba" } }).catch(() => null);
        const finals = new Set((slate?.games ?? []).filter((game) => game.state === "post").map((game) => game.id));
       const pending = [...new Set(calls.map((row) => row.eventId))];
        console.log("Prop grading check:", {
  calls: calls.length,
  finals: finals.size,
  pending,
});
        const scored: SplitScore[] = [];
        if (pending.length) {
          const boxes = await loadBoxes({ data: { ids: pending } });
          for (const call of calls) {
            
const box = boxes[call.eventId];
if (!box) {
  console.warn("Missing box score:", call.eventId, call.player);
  continue;
}
            const player = box.find((row) => row.name.toLowerCase() === call.player.toLowerCase());
            if (!player) {
  console.warn("Player not found in box score:", call.player, box.map((row) => row.name));
  continue;
}
            const got = call.stat === "rebounds" ? player.reb : call.stat === "assists" ? player.ast : call.stat === "points" ? player.pts : null;
            if (got == null) continue;
            const split = splitScore(call, got);
            if (split) scored.push(split);
            if (seen.has(call.id) || got === call.line) continue;
            const hit = call.side === "under" ? got < call.line : got > call.line;
            already.push({
  id: call.id,
  game: call.eventId,
  title: call.title,
  contract: call.contract,
  hit,
  recommended: call.recommended ?? false,
});
            seen.add(call.id);
          }
          localStorage.setItem("desk-prop-graded-v1", JSON.stringify(already.slice(-200)));
        }
        if (!stop) setSplits(scored);
        if (!stop) setPropSettled(already.length);
        if (!stop) setGraded((rows) => [...rows, ...already.filter((row) => !rows.some((item) => item.id === row.id))]);
      } catch {
        /* a missing box score does not wipe the other results */
      }
      try {
        const stored = JSON.parse(localStorage.getItem("desk-parlay-v1") || "[]") as StoredParlay[];
        const graded = JSON.parse(localStorage.getItem("desk-parlay-graded-v1") || "[]") as GradedParlay[];
        const seen = new Set(graded.map((row) => row.id));
        if (!stop) setParlayOpen(stored.length);
        const pending = stored.filter((row) => !seen.has(row.id));
        if (pending.length) {
          const slates = await Promise.all(
            (["nba", "nfl", "nhl"] as const).map(async (sport) => (await loadSlate({ data: { sport } }).catch(() => null))?.games ?? []),
          );
          const finals = slates.flat().filter((game) => game.state === "post");
          const need = [...new Set(pending.flatMap((row) => row.legs.filter((leg) => leg.kind === "prop").map((leg) => leg.gameId)))].slice(0, 6);
          const boxes = need.length ? await loadBoxes({ data: { ids: need } }).catch(() => ({})) : {};
          for (const ticket of pending) {
            const hit = gradeParlay(ticket, finals, boxes);
            if (hit == null) continue;
            graded.push({ ...ticket, hit });
            seen.add(ticket.id);
          }
          localStorage.setItem("desk-parlay-graded-v1", JSON.stringify(graded.slice(-80)));
        }
        if (!stop) setParlayRows(graded);
      } catch {
        /* an open parlay stays open */
      }
    })();
    return () => {
      stop = true;
    };
  }, []);

  const settled = rows.filter((row) => row.note?.cause);
  const wins = settled.filter((row) => row.note.cause === "hit");
  const priced = settled.filter((row) => typeof row.american === "number");
  const profit = priced.reduce((sum, row) => sum + unitProfit(row.american as number, row.note.cause === "hit"), 0);
  const points = settled.map((row) => row.note.points).filter((n) => typeof n === "number");
  const avg = points.length ? points.reduce((sum, n) => sum + n, 0) / points.length : null;
  const rate = settled.length ? wins.length / settled.length : null;

  const bands = calibration(propGraded);
  const split = summarizeSplits(splits);

  return (
    <section className="mt-4">
      <h2 className="font-mono text-xs uppercase tracking-widest text-ink">Permanent prediction history</h2>
      <p className="mt-1 text-sm text-muted">
        Database-logged predictions across supported sports and markets, including passes. Results are grouped by sport, market, and recommendation status. Pushes are excluded from hit rate and Brier score. CLV compares the entry midpoint with the last captured pregame midpoint, not a guaranteed official closing line; it appears only when both snapshots exist. Paper return is calculated only for settled recommended Polymarket picks, before fees or slippage.
      </p>
      {historical.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No settled database predictions yet. New eligible NBA games are recorded as the paper worker scans them when PostgreSQL is connected.</p>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          {historical.map((row) => (
            <div key={`${row.sport}:${row.market}:${row.recommended}`} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink">
              <div className="flex items-center justify-between gap-2">
                <span>{row.sport.toUpperCase()} · {row.market} · {row.recommended ? "Recommended" : "Pass"}</span>
                <span className="font-mono tabular-nums">{row.settled} settled</span>
              </div>
              <p className="mt-1 text-xs text-muted">
                {row.hits} hits · {row.misses} misses · {row.pushes} pushes · hit rate {row.hitRate == null ? "—" : `${(row.hitRate * 100).toFixed(1)}%`} · model avg {row.averageModelProbability == null ? "—" : `${(row.averageModelProbability * 100).toFixed(1)}%`} · Brier {row.brierScore == null ? "—" : row.brierScore.toFixed(3)} · CLV {row.averageClvCents == null ? "—" : `${row.averageClvCents >= 0 ? "+" : ""}${row.averageClvCents.toFixed(1)}¢`} ({row.clvSamples} quotes) · Avg paper return {row.averagePolyReturn == null ? "—" : `${row.averagePolyReturn >= 0 ? "+" : ""}${(row.averagePolyReturn * 100).toFixed(1)}%`} ({row.polyReturnSamples} recommended Polymarket results)
              </p>
              {row.settled < 30 ? <p className="mt-1 text-xs text-muted">Small sample: do not treat this as proof of an edge.</p> : null}
            </div>
          ))}
        </div>
      )}
      <h2 className="mt-6 font-mono text-xs uppercase tracking-widest text-ink">Walk-forward backtest</h2>
      <p className="mt-1 text-sm text-muted">
        Each prediction is scored using only results that had already settled when that prediction was first recorded. The calibrated score is learned chronologically; market Brier uses the entry midpoint when captured, otherwise the entry ask. CLV uses entry and last pregame midpoints. This replay cannot recreate prices that were never saved.
      </p>
      {backtest.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No raw-probability history is ready yet. New scans will build this dataset; older records without a stored raw forecast are excluded from the replay.</p>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          {backtest.map((row) => (
            <div key={`${row.sport}:${row.market}`} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink">
              <div className="flex items-center justify-between gap-2">
                <span>{row.sport.toUpperCase()} · {row.market} · walk-forward</span>
                <span className="font-mono tabular-nums">{row.samples} scored</span>
              </div>
              <p className="mt-1 text-xs text-muted">
                Brier raw {row.rawBrier == null ? "—" : row.rawBrier.toFixed(3)} · calibrated {row.calibratedBrier == null ? "—" : row.calibratedBrier.toFixed(3)} · market {row.marketBrier == null ? "—" : row.marketBrier.toFixed(3)} · recommended ROI {row.recommendedRoi == null ? "—" : `${row.recommendedRoi >= 0 ? "+" : ""}${(row.recommendedRoi * 100).toFixed(1)}%`} · CLV {row.averageClvCents == null ? "—" : `${row.averageClvCents >= 0 ? "+" : ""}${row.averageClvCents.toFixed(1)}¢`}
              </p>
              {row.samples < 100 ? <p className="mt-1 text-xs text-muted">Early sample: not enough evidence to claim a predictive edge.</p> : null}
            </div>
          ))}
        </div>
      )}
      <h2 className="mt-6 font-mono text-xs uppercase tracking-widest text-ink">Two scores</h2>
      <p className="mt-1 text-sm text-muted">
        A projection can be right and still be a bad bet. {split.statN} settled props have a stored projection. {split.betN} were recommended at a price. Football markets that can be posted, and are skipped when they are not: {FOOTBALL_MARKETS.join(", ")}.
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Tile label="Stat error" value={split.meanAbs == null ? "—" : split.meanAbs.toFixed(1)} />
        <Tile
          label="Bet profit / $100"
          value={split.profit == null ? "—" : `${split.profit >= 0 ? "+" : ""}$${Math.round(split.profit)}`}
          tone={split.profit == null ? undefined : split.profit >= 0 ? "good" : "bad"}
        />
      </div>
      <p className="mt-2 text-xs text-muted">Stat error is the average miss against the actual number, not against the line. Profit counts only a recommendation. A pass is not a loss.</p>
      <h2 className="mt-6 font-mono text-xs uppercase tracking-widest text-ink">Calibration</h2>
      <p className="mt-1 text-sm text-muted">
        There is no large backtest in this app. A 67% ticket is not assumed to hit 67%. This table counts logged projections, including ones you never bet. {logged} prop projections are stored. {propSettled} have a box score.
      </p>
      {checking ? <p className="mt-2 text-sm text-muted">Checking finals.</p> : null}
      <div className="mt-3 flex flex-col gap-2">
        {bands.map((band) => (
          <div key={band.label} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink">
            {band.label}
            <span className="mt-0.5 block text-xs text-muted">
              {band.n === 0
                ? "No settled bets."
                : band.n < 20
                  ? `${band.n} bets. Model ${Math.round(band.predicted * 100)}%, hit ${Math.round((band.actual ?? 0) * 100)}%. Too few to trust.`
                  : `${band.n} bets. Model ${Math.round(band.predicted * 100)}%, hit ${Math.round((band.actual ?? 0) * 100)}%.`}
            </span>
          </div>
        ))}
      </div>
      <h2 className="mt-6 font-mono text-xs uppercase tracking-widest text-ink">Parlay check</h2>
      <p className="mt-1 text-sm text-muted">
        {parlayOpen} parlays logged, including ones you do not bet. {parlayRows.length} are settled. A 4-leg or 5-leg ticket should be dropped if it hits less often than it claimed.
      </p>
      <div className="mt-3 flex flex-col gap-2">
        {[2, 3, 4, 5].map((size) => (
          <p key={size} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink">
            {parlayLine(`${size} legs`, parlayRows.filter((row) => row.size === size))}
          </p>
        ))}
        {parlayRows.length > 0 ? (
          <>
            <p className="text-xs text-muted">{parlayLine("Sides", parlayRows.filter((row) => row.type === "side"))}</p>
            <p className="text-xs text-muted">{parlayLine("Props", parlayRows.filter((row) => row.type === "prop"))}</p>
            <p className="text-xs text-muted">{parlayLine("Mix", parlayRows.filter((row) => row.type === "mix"))}</p>
            {[...new Set(parlayRows.map((row) => row.sport))].map((sport) => (
              <p key={sport} className="text-xs text-muted">
                {parlayLine(sport.toUpperCase(), parlayRows.filter((row) => row.sport === sport))}
              </p>
            ))}
          </>
        ) : null}
      </div>
      <h2 className="mt-6 font-mono text-xs uppercase tracking-widest text-ink">Score misses</h2>
      <p className="mt-1 text-sm text-muted">Paper results from calls locked before tip. A game you never opened is not in here.</p>
      {settled.length === 0 ? (
        <p className="mt-3 text-sm text-ink">No settled calls yet.</p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Tile label="Win rate" value={rate == null ? "—" : `${Math.round(rate * 100)}%`} tone={rate != null && rate >= 0.5 ? "good" : "bad"} />
            <Tile label="Settled" value={String(settled.length)} />
            <Tile
              label="ROI"
              value={priced.length ? `${profit >= 0 ? "+" : ""}${profit.toFixed(2)}u` : "—"}
              tone={priced.length ? (profit >= 0 ? "good" : "bad") : undefined}
            />
            <Tile label="Avg miss" value={avg == null ? "—" : `${avg.toFixed(1)} pts`} />
          </div>
          <p className="mt-2 text-xs text-muted">
            {priced.length} of {settled.length} had a price, so ROI ignores the rest. One unit per locked call.
          </p>
          <div className="mt-3 flex flex-wrap gap-1">
            {settled.slice(0, 12).map((row) => (
              <div
                key={row.id}
                className={`h-8 w-8 rounded ${row.note.cause === "hit" ? "bg-enzo" : "bg-rocco"}`}
                title={`${row.game} ${row.note.cause}`}
              />
            ))}
          </div>
          <ul className="mt-3 flex flex-col gap-2">
            {settled.slice(0, 8).map((row) => (
              <li key={row.id} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink">
                {row.game}
                <span className={`mt-0.5 block text-xs ${row.note.cause === "hit" ? "text-enzo" : "text-rocco"}`}>
                  {row.note.cause === "hit" ? "Hit" : row.note.cause === "estimate" ? "Bad probability" : row.note.cause === "matchup" ? "Matchup" : row.note.cause}
                  {typeof row.note.points === "number" ? ` · ${row.note.points} pts off` : ""}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function parlayLine(label: string, rows: GradedParlay[]): string {
  if (!rows.length) return `${label}: none settled.`;
  const hit = rows.filter((row) => row.hit).length / rows.length;
  const predicted = rows.reduce((sum, row) => sum + row.joint, 0) / rows.length;
  const payout = rows.reduce((sum, row) => sum + row.decimal, 0) / rows.length;
  const roi = rows.reduce((sum, row) => sum + (row.hit ? row.decimal - 1 : -1), 0) / rows.length;
  const trust = rows.length < 20 ? " Too few to trust." : hit + 0.08 < predicted ? " It is missing its number." : " It is close to its number.";
  return `${label}: model ${Math.round(predicted * 100)}%, hit ${Math.round(hit * 100)}%, payout ${payout.toFixed(2)}x, ${roi >= 0 ? "+" : ""}${Math.round(roi * 100)} per $100.${trust}`;
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  const color = tone === "good" ? "text-enzo" : tone === "bad" ? "text-rocco" : "text-ink";
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-3">
      <p className="font-mono text-[10px] uppercase tracking-widest text-muted">{label}</p>
      <p className={`mt-1 text-2xl tabular-nums ${color}`}>{value}</p>
    </div>
  );
}
