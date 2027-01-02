import { useEffect, useState } from "react";
import { nextAlerts, type PriceAlert } from "@/lib/desk/alerts";
import { topForSport, topOverall, type RankInput, type RankedBet } from "@/lib/desk/best";
import { loadEdgeBoard } from "@/lib/poly/server";
import { loadNhlEdges, loadTennis } from "@/lib/slate/server";
import type { TennisRow } from "@/lib/slate/tennis";
import type { DeskSport } from "@/components/sport-desk";

const ALERTS = "desk-price-watch-v1";

function readAlerts(): PriceAlert[] {
  try {
    const raw = localStorage.getItem(ALERTS);
    return raw ? (JSON.parse(raw) as PriceAlert[]) : [];
  } catch {
    return [];
  }
}

function tennisLines(rows: TennisRow[]): string {
  if (!rows.length) return "No posted tennis ask today.";
  return rows
    .slice(0, 4)
    .map((row) => {
      const names = `${row.player.split(" ").slice(-1)} vs ${row.opponent.split(" ").slice(-1)}`;
      const why = row.bet ? "This is a bet." : row.block || "Not a bet.";
      const record = row.read.length > 160 ? `${row.read.slice(0, 157)}...` : row.read;
      return `${names}. ${record} ${why}`;
    })
    .join(" ");
}

function tennisInputs(rows: TennisRow[]): RankInput[] {
  return rows
    .filter((row) => row.ask != null)
    .map((row) => ({
      id: `tennis:${row.tour}:${row.player}:${row.opponent}`,
      sport: "tennis",
      title: `${row.pick} to win · ${row.tour} ${row.player} vs ${row.opponent}`,
      ev: row.bet ? (row.edge ?? 0) : 0,
      confidence: row.pickModel,
quality: row.tour === "ATP" || row.tour === "WTA" ? 0.8 : 0.64,
reliability: row.tour === "ATP" || row.tour === "WTA" ? 0.75 : 0.5,
      note: row.read,
      price: `${Math.round((row.ask ?? 0) * 100)}¢`,
      profitPer100: row.bet && row.ask ? (row.pickModel / row.ask - 1) * 100 : 0,
      support: row.read,
      risk: row.bet
        ? "A retirement after a point goes to the player who advances. A walkover before a point is not graded."
        : row.block || "Not a bet.",
      win: row.bet ? row.pickModel : null,
      cover: null,
      raw: row.win,
      sims: row.tour === "ATP" || row.tour === "WTA" ? 50000 : 20000,
      method: `${row.surface}, best of ${row.bestOf}. Match winner only.`,
      take: row.bet,
    }));
}

const LABELS: Record<DeskSport, string> = {
  nba: "NBA",
  nfl: "NFL",
  nhl: "NHL",
  cbb: "College basketball",
  tennis: "Tennis",
};

export function DeskReview({ sport }: { sport: DeskSport }) {
  const [rows, setRows] = useState<RankInput[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [note, setNote] = useState("");
  const [boardNote, setBoardNote] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stop = false;
    void (async () => {
      const [boardResult, nhlResult, tennisResult] = await Promise.all([
        loadEdgeBoard({ data: { fresh: false } })
          .then((board) => ({ board, error: "" }))
          .catch((err) => ({ board: null, error: err instanceof Error ? err.message : "NBA/NFL board did not load." })),
        loadNhlEdges()
          .then((pack) => ({ pack, error: "" }))
          .catch((err) => ({ pack: { rows: [] as RankInput[], note: "" }, error: err instanceof Error ? err.message : "NHL did not load." })),
        loadTennis()
          .then((slate) => ({ slate, error: "" }))
          .catch((err) => ({ slate: null, error: err instanceof Error ? err.message : "Tennis did not load." })),
      ]);
      if (stop) return;

      const board = boardResult.board;
      const nhlPack = nhlResult.pack;
      const tennisRows = tennisResult.slate?.rows ?? [];
      const tennis = tennisInputs(tennisRows);
      const fromBook: RankInput[] = (board?.plays ?? []).map((play) => {
        const logged = /Season \d/.test(play.edge);
        const verified = play.verified && !/did not|failed|not verified/i.test(play.verified);
        return {
          id: play.id,
          sport: play.sport,
          title: play.title,
          ev: (play.fairCents - play.askCents) / 100,
          confidence: play.fairCents / 100,
          quality: Math.min(0.95, 0.62 + (logged ? 0.23 : 0) + (verified ? 0.1 : 0) - (play.sport === "cbb" ? 0.08 : 0)),
          reliability: logged && verified ? 0.85 : logged || verified ? 0.65 : 0.4,
          note: play.edge,
          price: `${play.askCents}¢`,
          profitPer100: play.askCents > 0 ? (play.fairCents / play.askCents - 1) * 100 : 0,
          support: play.support,
          risk: play.kill,
          win: play.winCents == null ? null : play.winCents / 100,
          cover: play.coverCents == null ? null : play.coverCents / 100,
          raw: play.rawCents / 100,
          sims: play.sims,
          method: play.method,
          take: true,
        };
      });
      const ledger = (board?.plays ?? []).map((play) => ({
        id: play.id,
        game: play.game,
        kind: play.market,
        line: play.line,
        side: play.side,
        contract: play.fairCents / 100,
        title: play.title,
      }));
      if (ledger.length) {
        const prior = JSON.parse(localStorage.getItem("desk-ledger-v1") || "[]") as typeof ledger;
        const byId = new Map(prior.map((row) => [row.id, row]));
        for (const row of ledger) if (row.game) byId.set(row.id, row);
        localStorage.setItem("desk-ledger-v1", JSON.stringify([...byId.values()].slice(-200)));
      }

      const ranked = [
        ...fromBook,
        ...nhlPack.rows.map((row) => ({ ...row, take: row.take !== false })),
        ...tennis,
      ];
      const why: Record<string, string> = {
        nba: boardResult.error ? `NBA prices unavailable: ${boardResult.error}` : "No NBA price cleared the checks.",
        nfl: boardResult.error ? `NFL prices unavailable: ${boardResult.error}` : "No NFL price cleared the checks.",
        nhl: nhlResult.error || nhlPack.note || "No NHL price cleared the checks. Both goalies and the injury list have to be posted.",
        cbb: boardResult.error ? `College prices unavailable: ${boardResult.error}` : "No college price cleared the checks.",
        tennis: tennisResult.error || (tennisRows.length ? tennisLines(tennisRows) : "No posted tennis ask today."),
      };
      setRows(ranked);
      setReasons(why);
      setBoardNote(board?.note || boardResult.error || "NBA/NFL price board loaded.");
      const sourceErrors = [boardResult.error, nhlResult.error, tennisResult.error].filter(Boolean);
      setNote(sourceErrors.length ? `Some sports could not load: ${sourceErrors.join(" · ")}` : "");
      setReady(true);
      const next = nextAlerts(readAlerts(), board?.watched ?? []);
      localStorage.setItem(ALERTS, JSON.stringify(next));
      setAlerts(next.filter((row) => row.state !== "live"));
    })().catch((err) => {
      if (!stop) setNote(err instanceof Error ? err.message : "The rank did not load.");
    });
    return () => {
      stop = true;
    };
  }, []);

  const day = topOverall(rows);
  const sportTop = topForSport(rows, sport);
  const flags = alerts.filter((row) => row.state === "pulled" || row.state === "back");

  return (
    <section className="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-2">
      <div className="rounded-lg border border-line bg-surface p-4">
        <h2 className="font-mono text-xs uppercase tracking-widest text-ink">Best of the day</h2>
        <p className="mt-1 text-sm text-muted">The three best bets across every sport. This list does not change when you switch sports.</p>
        {note ? <p className="mt-2 text-sm text-rocco">{note}</p> : null}
        {boardNote ? <p className="mt-2 text-xs text-muted">{boardNote}</p> : null}
        {!ready ? (
          <p className="mt-3 text-sm text-ink">Checking every sport.</p>
        ) : day.length === 0 ? (
          <p className="mt-3 text-sm text-ink">No bet cleared the checks.</p>
        ) : (
          <ol className="mt-3 flex flex-col gap-3">
            {day.map((bet, index) => (
              <Card key={bet.id} bet={bet} rank={index + 1} />
            ))}
          </ol>
        )}
      </div>
      <div className="rounded-lg border border-line bg-surface p-4">
        <h2 className="font-mono text-xs uppercase tracking-widest text-ink">{LABELS[sport]} · top 3</h2>
        <p className="mt-1 text-sm text-muted">
          {sportTop.length > 0 && sportTop.every((bet) => bet.take === false)
            ? "Passes only. No edge is calculated."
            : `The three most favorable options in ${LABELS[sport]} only. A pass is marked. It is not a bet.`}
        </p>
        {!ready ? null : sportTop.length === 0 ? (
          <p className="mt-3 text-sm text-ada">{reasons[sport] ?? "Nothing posted for this sport."}</p>
        ) : (
          <ol className="mt-3 flex flex-col gap-3">
            {sportTop.map((bet, index) => (
              <Card key={bet.id} bet={bet} rank={index + 1} />
            ))}
          </ol>
        )}
      </div>
      <div className="rounded-lg border border-line bg-surface p-4">
        <h2 className="font-mono text-xs uppercase tracking-widest text-ada">Price watch</h2>
        <p className="mt-1 text-sm text-muted">Flagged when a good ask jumps 8¢. Brought back when that ask returns.</p>
        {flags.length === 0 ? (
          <p className="mt-2 text-sm text-ink">No price has left and come back.</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {flags.map((row) => (
              <li key={row.id} className="text-sm text-ink">
                <span className={row.state === "pulled" ? "text-rocco" : "text-enzo"}>{row.state === "pulled" ? "Left the number." : "Back."}</span> {row.title}
                <span className="mt-0.5 block text-xs text-muted">
                  Qualified {Math.round(row.qualifiedAsk * 100)}¢ · now {Math.round(row.lastAsk * 100)}¢ · ran to {Math.round(row.peakAsk * 100)}¢
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function Card({ bet, rank }: { bet: RankedBet; rank: number }) {
  return (
    <li className="rounded-xl border border-line bg-bg/80 p-4 shadow-sm">
      <p className="font-mono text-xs uppercase tracking-widest text-muted">
        {bet.take === false ? "Pass" : `${rank}. Bet`} · {bet.sport}
      </p>
      <p className="mt-1 text-lg font-medium text-ink">{bet.title}</p>
      {bet.take === false ? null : (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Stat label="Price" value={bet.price} />
          <Stat label="This ticket" value={`${Math.round(bet.confidence * 100)}%`} />
          <Stat label="Edge" value={`${bet.ev >= 0 ? "+" : ""}${Math.round(bet.ev * 100)}¢`} tone="good" />
          <Stat label="Per $100" value={`${bet.profitPer100 >= 0 ? "+" : ""}$${Math.round(bet.profitPer100)}`} tone={bet.profitPer100 >= 0 ? "good" : "bad"} />
          <Stat label="Ranking weight" value={`${Math.round(bet.reliability * 100)}%`} />
        </div>
      )}
      {bet.take === false ? null : <p className="mt-2 text-xs text-muted">Ranking weight is a heuristic used to order candidates, not a win probability or proven reliability score.</p>}
      <p className="mt-3 text-sm text-ink">{bet.support}</p>
      <p className="mt-1 text-sm text-ada">{bet.risk}</p>
    </li>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  const color = tone === "good" ? "text-enzo" : tone === "bad" ? "text-rocco" : "text-ink";
  return (
    <div className="rounded-md border border-line px-3 py-2">
      <p className="font-mono text-[10px] uppercase tracking-widest text-muted">{label}</p>
      <p className={`mt-1 text-lg tabular-nums ${color}`}>{value}</p>
    </div>
  );
}
