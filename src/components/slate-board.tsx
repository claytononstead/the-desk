import { useEffect, useMemo, useState } from "react";
import { gradeNfl, nflReport, probabilityRange, rangeSettled, type NflMarket, type NflTrack } from "@/lib/desk/nfl-track";
import { calibrate, type SettledCall } from "@/lib/desk/calibrate";
import { bookBankroll, bookOpen, paperStake, settlePaper, PAPER_COMBINED_MAX_OPEN, type PaperBet, type PaperStrategy } from "@/lib/desk/paper";
import { calibration, type GradedBet } from "@/lib/desk/grade";
import { explainMiss, type LockedCall } from "@/lib/desk/miss";
import { loadCard, loadSlate, loadNbaPlayerStats } from "@/lib/slate/server";
import type { PropMarket, PropPack, Slate, SlateGame } from "@/lib/slate/build";
import { scoreShift, tipDay } from "@/lib/slate/model-adjustments";
import { gameFlags, likelyProps, sideQuotes, type SideFlag } from "@/lib/slate/flags";
import { confidentParlays, quarterKelly, sellTarget, storeParlay, waitNote, type ComboLeg } from "@/lib/slate/stake";
import { NBA_TEAMS, NFL_TEAMS, nbaRatingsFresh, nflRatingsFresh, NBA_RATINGS_AS_OF, NFL_RATINGS_AS_OF } from "@/lib/sim/data";
import type { PlayerInput, SideInput, SimResult } from "@/lib/sim/types";
import { devigPair, formatAmerican, impliedAmerican, isHeavyFavorite, parseAmerican, toDecimal } from "@/lib/desk/price";
import { simulateNba } from "@/lib/sim/nba";
import { simulateNfl } from "@/lib/sim/nfl";
import { simulateNhl } from "@/lib/sim/nhl";
import { recordPredictionHistory } from "@/lib/worker/server";

function priced(game: SlateGame): boolean {
  return Boolean(game.mlHome || game.mlAway || game.spreadHome || game.total);
}

function clockLabel(game: SlateGame): string {
  if (game.state === "post") return `FINAL ${game.awayScore}–${game.homeScore}`;
  if (game.state === "in") return `LIVE ${game.awayScore}–${game.homeScore}`;
  const when = game.status.replace(/\s*EST/i, "").replace(/\d+\s*[-–]\s*\d+/g, "").trim();
  return when || "Scheduled";
}

export function SlateBoard({ sport, mode = "analytics" }: { sport: "nba" | "nfl" | "nhl"; mode?: "analytics" | "parlays" }) {
  const [slate, setSlate] = useState<Slate | null>(null);
  const [nbaStats, setNbaStats] = useState<
  Awaited<ReturnType<typeof loadNbaPlayerStats>> | null
>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [packs, setPacks] = useState<Record<string, PropPack>>({});
  const [calls, setCalls] = useState<Record<string, LockedCall>>({});
  const [nflBook, setNflBook] = useState<NflTrack[]>([]);
  const [callLog, setCallLog] = useState<LoggedCall[]>([]);
  const [board, setBoard] = useState<"best" | "all" | "picks" | "props" | "parlays">("best");
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  async function refresh() {
    setLoading(true);
    setError("");
    try {
      setSlate(await loadSlate({ data: { sport } }));
    } catch (err) {
      setError(err instanceof Error ? cleanError(err.message) : "The board did not load.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [sport]);
useEffect(() => {
  if (sport !== "nba") {
    setNbaStats(null);
    return;
  }

  let stop = false;

  void loadNbaPlayerStats()
    .then((snapshot) => {
      if (!stop) setNbaStats(snapshot);
    })
    .catch(() => {
      if (!stop) setNbaStats(null);
    });

  return () => {
    stop = true;
  };
}, [sport]);
  useEffect(() => {
    if (!slate) return;
    let stop = false;
    const pending = slate.games.filter((game) => game.sport === sport && game.state === "pre");
    void (async () => {
      for (const game of pending) {
        if (stop) return;
        await new Promise((resolve) => setTimeout(resolve, 2500));
        if (stop) return;
        try {
          const card = await loadCard({
            data: {
              sport: game.sport,
              eventId: game.id,
              homeId: game.homeId,
              awayId: game.awayId,
              homeAbbr: game.homeAbbr,
              awayAbbr: game.awayAbbr,
            },
          });
          if (stop) return;
          const form = card.form;
          setSlate((prev) =>
            prev
              ? {
                  ...prev,
                  games: prev.games.map((row) =>
                    row.id === game.id
                      ? {
                          ...row,
                          injuries: form.injuries.length ? form.injuries : row.injuries,
                          series: form.series || row.series,
                          meetings: form.meetings.length ? form.meetings : row.meetings,
                          awayForm: {
                            ...row.awayForm,
                            last10: form.awayForm.last10 || row.awayForm.last10,
                            recent: form.awayForm.recent.length ? form.awayForm.recent : row.awayForm.recent,
                          },
                          homeForm: {
                            ...row.homeForm,
                            last10: form.homeForm.last10 || row.homeForm.last10,
                            recent: form.homeForm.recent.length ? form.homeForm.recent : row.homeForm.recent,
                          },
                          skaters: form.skaters.length ? form.skaters : row.skaters,
                          rates: form.rates ?? row.rates,
                        }
                      : row,
                  ),
                }
              : prev,
          );
          setPacks((prev) => ({ ...prev, [game.id]: card.pack }));
        } catch (err) {
          const message = err instanceof Error ? err.message : "The feed did not answer.";
          if (/session terminated|cf-ray/i.test(message)) {
            if (!stop) setError(cleanError(message));
            return;
          }
          if (!stop) {
            setPacks((prev) => ({
              ...prev,
              [game.id]: {
                markets: [],
                propNote: cleanError(message),
              },
            }));
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    })();
    return () => {
      stop = true;
    };
  }, [slate?.fetchedAt, sport]);

  const games = (slate?.games ?? []).filter((game) => game.sport === sport);
  const open = games.filter((game) => game.state !== "post");
  const finals = games.filter((game) => game.state === "post");
  const sims = useMemo(() => {
    const out: Record<string, ReturnType<typeof simulateGame>> = {};
    for (const game of slate?.games ?? []) out[game.id] = simulateGame(game, nbaStats);
    return out;
  }, [slate, nbaStats]);
  const picks = useMemo(() => {
    if (!slate || now - Date.parse(slate.fetchedAt) > 5 * 60_000) {
      return { edges: [], hits: [], favorites: [], quotes: [] };
    }
    const edges: { game: SlateGame; flag: SideFlag }[] = [];
    const hits: { game: SlateGame; flag: SideFlag }[] = [];
    const favorites: { game: SlateGame; flag: SideFlag }[] = [];
    const quotes: { game: SlateGame; flag: SideFlag }[] = [];
    for (const game of slate?.games ?? []) {
      const sim = sims[game.id];
      if (!sim) continue;
      for (const flag of gameFlags(game, sim)) {
        edges.push({ game, flag });
        if (flag.favorite) favorites.push({ game, flag });
      }
      for (const flag of sideQuotes(game, sim)) quotes.push({ game, flag });
      const pack = packs[game.id];
      if (!pack) continue;
      for (const flag of likelyProps(game, sim, pack)) hits.push({ game, flag });
    }
    return { edges, hits, favorites, quotes };
  }, [slate, sims, packs, now]);

  useEffect(() => {
    if (!slate || picks.quotes.length === 0) return;
    const rows = picks.quotes.flatMap(({ game, flag }) => {
      const key = flag.key;
      const market = key.startsWith("ml-") ? "moneyline" : key.startsWith("spread-") ? "spread" : key.startsWith("total-") ? "total" : null;
      const side = key.endsWith("home") ? "home" : key.endsWith("away") ? "away" : key.endsWith("over") ? "over" : key.endsWith("under") ? "under" : null;
      const rawLine = market === "spread" ? Number(game.spreadHome) * (side === "away" ? -1 : 1) : market === "total" ? Number(game.total) : null;
      if (!market || !side || !game.eventStart || !Number.isFinite(Date.parse(game.eventStart))) return [];
      if (market !== "moneyline" && !Number.isFinite(rawLine)) return [];
      return [{
        id: game.sport + ":" + game.id + ":" + market + ":" + side,
        eventId: game.id,
        sport: game.sport,
        game: game.awayAbbr + " @ " + game.homeAbbr,
        market, side, line: rawLine, title: flag.title,
        modelProbability: flag.model, marketPrice: flag.market,
        recommended: flag.favorite && !flag.stale,
        eventStart: game.eventStart, awayTeam: game.away, homeTeam: game.home,
      }];
    });
    if (rows.length) void recordPredictionHistory({ data: { rows } }).catch(() => undefined);
  }, [slate?.fetchedAt, picks]);

  useEffect(() => {
    if (!slate) return;
    let locked: Record<string, LockedCall> = {};
    try {
      locked = JSON.parse(localStorage.getItem("desk-calls-v1") || "{}") as Record<string, LockedCall>;
    } catch {
      locked = {};
    }
    let changed = false;
    for (const game of slate.games) {
      if (game.state === "post") continue;
      const sim = sims[game.id];
      if (!sim) continue;
      locked[game.id] = {
        id: game.id,
        sport: game.sport,
        away: game.awayAbbr,
        home: game.homeAbbr,
        meanAway: sim.meanAway,
        meanHome: sim.meanHome,
        marginSd: sim.marginSd,
        homeWin: sim.homeWins / Math.max(sim.n, 1),
        outs: game.injuries.filter((row) => /out|doubtful/i.test(row.status)).map((row) => row.name),
        at: new Date().toISOString(),
        american: picks.favorites.find((row) => row.game.id === game.id && !row.flag.stale)?.flag.american ?? null,
        bet: picks.favorites.find((row) => row.game.id === game.id && !row.flag.stale)?.flag.title ?? "",
      };
      changed = true;
    }
    if (changed) localStorage.setItem("desk-calls-v1", JSON.stringify(locked));
    setCalls(locked);
    const notes: { id: string; game: string; note: ReturnType<typeof explainMiss> }[] = [];
    try {
      const prior = JSON.parse(localStorage.getItem("desk-misses-v1") || "[]") as { id: string; game: string; note: ReturnType<typeof explainMiss> }[];
      notes.push(...prior);
    } catch {
      /* keep the fresh list */
    }
    let missChanged = false;
    for (const game of slate.games) {
      if (game.state !== "post") continue;
      const call = locked[game.id];
      if (!call) continue;
      const away = Number(game.awayScore);
      const home = Number(game.homeScore);
      if (!Number.isFinite(away) || !Number.isFinite(home)) continue;
      const note = explainMiss(
        call,
        away,
        home,
        game.injuries.filter((row) => /out|doubtful/i.test(row.status)).map((row) => row.name),
      );
      const row = { id: game.id, game: `${game.awayAbbr} @ ${game.homeAbbr}`, note, american: call.american, model: call.homeWin };
      const prev = notes.find((item) => item.id === game.id);
      if (!prev || prev.note.text !== note.text) {
        notes.unshift(row);
        missChanged = true;
      }
    }
    if (missChanged) {
      const trimmed = notes.filter((row, index) => notes.findIndex((item) => item.id === row.id) === index).slice(0, 12);
      localStorage.setItem("desk-misses-v1", JSON.stringify(trimmed));
      window.dispatchEvent(new Event("desk-misses"));
    }
    const priorTracks = readNfl();
    const byTrack = new Map(priorTracks.map((row) => [row.id, row]));
    const priorCalls = readCalls();
    const byCall = new Map(priorCalls.map((row) => [row.id, row]));
    for (const row of picks.quotes) {
      if (row.game.state === "post") continue;
      const next = toNflTrack(row.game, row.flag);
      if (!next) continue;
      if (row.game.sport === "nfl" && !byTrack.has(next.id)) byTrack.set(next.id, next);
      if (!byCall.has(next.id)) byCall.set(next.id, { ...next, sport: row.game.sport });
    }
    for (const game of slate.games) {
      if (game.state !== "post") continue;
      const away = Number(game.awayScore);
      const home = Number(game.homeScore);
      for (const row of byTrack.values()) {
        if (row.result || !row.id.startsWith(`${game.id}:`)) continue;
        row.result = gradeNfl(row, away, home);
      }
      for (const row of byCall.values()) {
        if (row.result || !row.id.startsWith(`${game.id}:`)) continue;
        row.result = gradeNfl(row, away, home);
      }
    }
    const book = [...byTrack.values()].slice(-400);
    localStorage.setItem(NFL_TRACK, JSON.stringify(book));
    setNflBook(book);
    const calls = [...byCall.values()].slice(-800);
    localStorage.setItem(CALL_LOG, JSON.stringify(calls));
    setCallLog(calls);
  }, [slate, sims, picks]);

  return (
    <div className="mt-4">
      <button
        type="button"
        className="h-11 rounded-lg bg-ink px-4 text-sm text-bg disabled:opacity-50"
        onClick={refresh}
        disabled={loading}
      >
        {loading ? "Loading…" : slate ? "Reload" : "Load the slate"}
      </button>
      {error ? <p className="mt-3 text-sm text-rocco">{error}</p> : null}
      {sport === "nba" && !nbaRatingsFresh() ? (
        <p className="mt-3 rounded-lg border border-ada/30 px-3 py-2 text-xs text-ada">
          NBA predictions are paused: team ratings are stale (as of {NBA_RATINGS_AS_OF}). No game recommendations will be generated until verified current ratings are available.
        </p>
      ) : null}
      {sport === "nfl" && !nflRatingsFresh() ? (
        <p className="mt-3 rounded-lg border border-ada/30 px-3 py-2 text-xs text-ada">
          NFL predictions are paused: team ratings are stale (as of {NFL_RATINGS_AS_OF}). No game recommendations will be generated until verified current ratings are available.
        </p>
      ) : null}
      {slate ? (
        <>
          <p className="mt-3 text-xs text-muted">
            {slate.source} Checked {slate.fetchedAt.replace("T", " ").slice(0, 16)} UTC.
          </p>
          {now - Date.parse(slate.fetchedAt) > 5 * 60_000 ? <p className="mt-1 text-xs text-ada">Prices are older than five minutes. Picks are paused until you reload the slate.</p> : null}
          {slate.warnings.length > 0 ? (
            <p className="mt-1 text-xs text-ada">{slate.warnings.slice(0, 3).join(" · ")}</p>
          ) : null}
          {mode === "analytics" ? (
            <>
          <label htmlFor="board" className="mt-4 block font-mono text-xs uppercase tracking-widest text-muted">
            Board
          </label>
          <select
            id="board"
            value={board}
            onChange={(event) => setBoard(event.target.value as "best" | "all" | "picks" | "props" | "parlays")}
            className="mt-2 h-12 w-full rounded-lg border border-line bg-surface px-3 font-mono text-base text-ink"
          >
            <option value="best">Three lists</option>
            <option value="all">All three</option>
            <option value="picks">Picks</option>
            <option value="props">Props</option>
            <option value="parlays">Parlays</option>
          </select>
            </>
          ) : null}
          <FlagList
            mode={mode}
            board={mode === "parlays" ? "parlays" : board}
            favorites={picks.favorites.filter((row) => row.game.sport === sport)}
            edges={picks.edges.filter((row) => row.game.sport === sport)}
            hits={picks.hits.filter((row) => row.game.sport === sport)}
            quotes={picks.quotes.filter((row) => row.game.sport === sport)}
            games={games}
            nflBook={nflBook}
            callLog={callLog}
            waiting={open.some((game) => game.state === "pre" && !packs[game.id])}
          />
          <ul className={`mt-4 flex flex-col gap-3 ${mode === "parlays" ? "hidden" : ""}`}>
            {open.length === 0 ? <li className="text-sm text-muted">No game coming up.</li> : null}
            {open.map((game) => (
              <GameCard
                key={game.id}
                game={game}
                pack={packs[game.id] ?? null}
                sim={sims[game.id] ?? null}
                flags={picks.edges.filter((row) => row.game.id === game.id).map((row) => row.flag)}
                hits={picks.hits.filter((row) => row.game.id === game.id).map((row) => row.flag)}
              />
            ))}
          </ul>
          {finals.length > 0 ? (
            <details className="mt-4 rounded-lg border border-line bg-surface px-4 py-3">
              <summary className="cursor-pointer text-sm text-ink">Final ({finals.length})</summary>
              <ul className="mt-3 flex flex-col gap-3">
                {finals.map((game) => {
                  const call = calls[game.id];
                  const away = Number(game.awayScore);
                  const home = Number(game.homeScore);
                  const miss =
                    call && Number.isFinite(away) && Number.isFinite(home)
                      ? explainMiss(
                          call,
                          away,
                          home,
                          game.injuries.filter((row) => /out|doubtful/i.test(row.status)).map((row) => row.name),
                        ).text
                      : "No locked call. Open this sport before tip and the miss check is saved.";
                  return (
                  <GameCard
                    key={game.id}
                    game={game}
                    pack={packs[game.id] ?? null}
                    sim={sims[game.id] ?? null}
                    flags={[]}
                    hits={[]}
                    miss={miss}
                  />
                  );
                })}
              </ul>
            </details>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function FlagList({
  mode,
  board,
  favorites,
  edges,
  hits,
  quotes,
  games,
  nflBook,
  callLog,
  waiting,
}: {
  mode: "analytics" | "parlays";
  board: "best" | "all" | "picks" | "props" | "parlays";
  favorites: { game: SlateGame; flag: SideFlag }[];
  edges: { game: SlateGame; flag: SideFlag }[];
  hits: { game: SlateGame; flag: SideFlag }[];
  quotes: { game: SlateGame; flag: SideFlag }[];
  games: SlateGame[];
  nflBook: NflTrack[];
  callLog: LoggedCall[];
  waiting: boolean;
}) {
  const show = (name: "picks" | "props" | "parlays") =>
    mode === "parlays" ? name === "parlays" : (board === "all" || board === name) && !(mode === "analytics" && name === "parlays" && board !== "parlays");
  const tickets = confidentParlays([...comboLegs(quotes), ...comboLegs(hits)]);
  const [settled, setSettled] = useState<GradedBet[]>([]);
  useEffect(() => {
    try {
      setSettled(JSON.parse(localStorage.getItem("desk-graded-v1") || "[]") as GradedBet[]);
    } catch {
      setSettled([]);
    }
  }, []);
  const history: SettledCall[] = callLog
    .filter((row) => row.result === "hit" || row.result === "miss")
    .map((row) => ({ sport: row.sport, market: row.market, model: row.model, hit: row.result === "hit" }));
  const learned = quotes.map((row) => {
    const market = marketOf(row.flag.key);
    if (!market || row.flag.american == null) return row;
    const fit = calibrate(row.flag.model, row.game.sport, market, history);
    return {
      ...row,
      flag: { ...row.flag, model: fit.probability, ev: fit.probability * toDecimal(row.flag.american) - 1, data: fit.note },
    };
  });
  const pool = learned.filter((row) => !row.flag.stale && !waitNote(row.game.status, row.game.injuries, row.game.state));
  const likely = rankBoard(pool, (a, b) => b.flag.model - a.flag.model);
  const priced = rankBoard(pool.filter((row) => row.flag.ev > 0), (a, b) => b.flag.ev - a.flag.ev);
  const overall = rankBoard(
    pool.filter((row) => row.flag.ev >= 0.04 && row.flag.model >= 0.55),
    (a, b) => overallScore(b.flag) - overallScore(a.flag),
  );
  const hot = rankBoard(
    pool.filter((row) => row.flag.model >= 0.85 && row.flag.model < 0.91),
    (a, b) => b.flag.ev - a.flag.ev,
  );
  const seen = new Map<string, string>();
  const stamp = (title: string, rows: { game: SlateGame; flag: SideFlag }[]) =>
    rows.map((row) => {
      const id = `${row.game.id}:${row.flag.key}`;
      const prior = seen.get(id) ?? "";
      if (!prior) seen.set(id, title);
      return { row, same: prior };
    });
  const [paper, setPaper] = useState<PaperBet[]>([]);
  const paperKey = `${likely.map((row) => row.game.id + row.flag.key).join(",")}|${priced.map((row) => row.game.id + row.flag.key).join(",")}|${overall.map((row) => row.game.id + row.flag.key).join(",")}|${games.map((game) => game.id + game.state + game.awayScore + game.homeScore).join(",")}`;
  useEffect(() => {
    const next = placePaper(
      [
        ["most-likely", likely],
        ["best-value", priced],
        ["best-overall", overall],
      ],
      games,
      nflBook,
    );
    setPaper(next);
  }, [paperKey]);
  const report = nflReport(nflBook);
  return (
    <div className="mt-4 flex flex-col gap-4 font-mono">
      {mode !== "parlays" && (board === "best" || board === "all") ? (
        <>
          {quotes.some((row) => row.game.sport === "nfl") ? (
            <p className="text-[11px] text-muted">
              NFL log: {report.logged} tracked, {report.settled} settled. A market and range needs 100 settled results before it is a bet.
              {report.settled === 0 ? " None are settled, so a 95% sim is not a 95% win rate." : ` ${report.lines.join(" ")}`}
            </p>
          ) : null}
          <BoardList strategy="most-likely" title="Most likely" hint="Highest model percent. A 65% ticket is taken over a 90% ticket only when its price makes the expected return higher." rows={stamp("Most likely", likely)} settled={settled} nflBook={nflBook} paper={paper} empty={waiting ? "checking" : "NO PLAYS TODAY."} />
          <BoardList strategy="best-value" title="Best Value" hint="Highest return against the vig-free price. Shares the portfolio-wide exposure cap with the other lists." rows={stamp("Best Value", priced)} settled={settled} nflBook={nflBook} paper={paper} empty={waiting ? "checking" : "NO PLAYS TODAY."} />
          <BoardList strategy="best-overall" title="Best overall" hint="Strong chance and a positive disagreement. Shares the portfolio-wide exposure cap." rows={stamp("Best overall", overall)} settled={settled} nflBook={nflBook} paper={paper} empty={waiting ? "checking" : "NO PLAYS TODAY."} />
          <section className="rounded-lg border border-ink bg-surface p-3">
            <p className="text-[11px] uppercase tracking-widest text-ink">85–90%</p>
            <p className="text-[11px] text-muted">Different bets. Shown because the model is in this band. Staked only when this price makes the expected return higher.</p>
            {hot.length === 0 ? (
              <p className="mt-1 text-sm text-muted">{waiting ? "checking" : "None in the 85–90% range."}</p>
            ) : (
              hot.map((row) => (
                <BotRow
                  key={`hot-${row.game.id}-${row.flag.key}`}
                  tag={row.flag.ev >= 0.04 ? "Bet" : "See"}
                  tone={row.flag.ev >= 0.04 ? "pick" : "stale"}
                  game={`${row.game.awayAbbr}@${row.game.homeAbbr}`}
                  title={row.flag.title}
                  note={`${Math.round(row.flag.model * 100)}% model · ${Math.round(row.flag.market * 100)}% market · ${row.flag.ev >= 0 ? "+" : ""}${Math.round(row.flag.ev * 100)}% return · ${row.flag.data}`}
                />
              ))
            )}
          </section>
        </>
      ) : null}
      {show("picks") ? (
        <section className="rounded-lg border border-ink/30 bg-surface p-3">
          <p className="text-[11px] uppercase tracking-widest text-ink">Picks</p>
          <p className="text-[11px] text-muted">Sides only. Quarter-Kelly, 3% cap.</p>
          {favorites.length === 0 ? (
            <p className="mt-1 text-sm text-muted">{waiting ? "checking" : "NO PLAYS TODAY."}</p>
          ) : (
            favorites
              .slice()
              .sort((a, b) => b.flag.ev - a.flag.ev)
              .filter((row, index, rows) => rows.findIndex((item) => item.game.id === row.game.id) === index)
              .slice(0, 3)
              .map((row) => (
              <BotRow
                key={`${row.game.id}-${row.flag.key}`}
                tag={row.game.sport === "nfl" ? "Track" : waitNote(row.game.status, row.game.injuries, row.game.state) ? "Wait" : "Pick"}
                tone="pick"
                game={`${row.game.awayAbbr}@${row.game.homeAbbr}`}
                title={row.flag.title}
                note={pickNote(row.game, row.flag)}
              />
            ))
          )}
        </section>
      ) : null}
      {show("props") ? (
        <section className="rounded-lg border border-gino/40 bg-surface p-3">
          <p className="text-[11px] uppercase tracking-widest text-gino">Props</p>
          <p className="text-[11px] text-muted">Minutes, matchup, and price. A hit rate alone stays off.</p>
          {hits.length === 0 ? (
            <p className="mt-1 text-sm text-muted">{waiting ? "checking" : "none with minutes and a price"}</p>
          ) : (
            hits
              .slice()
              .sort((a, b) => b.flag.ev - a.flag.ev)
              .map((row) => (
              <BotRow
                key={`${row.game.id}-${row.flag.key}`}
                tag="Prop"
                tone="hit"
                game={`${row.game.awayAbbr}@${row.game.homeAbbr}`}
                title={row.flag.title}
                note={row.flag.american != null ? `stake ${(quarterKelly(row.flag.model, row.flag.american) * 100).toFixed(1)}%` : ""}
              />
            ))
          )}
        </section>
      ) : null}
      {show("parlays") ? <ParlayBook tickets={tickets} waiting={waiting} /> : null}
      {show("picks") ? (
        <section>
          <p className="text-[11px] uppercase tracking-widest text-enzo">Edges</p>
          <p className="text-[11px] text-muted">A wide gap is stale. It is not a bet.</p>
          {edges.filter((row) => !row.flag.favorite).length === 0 ? (
            <p className="mt-1 text-sm text-muted">{waiting ? "checking" : "none"}</p>
          ) : (
            edges
              .filter((row) => !row.flag.favorite)
              .map((row) => (
                <BotRow
                  key={`${row.game.id}-${row.flag.key}`}
                  tag={row.flag.stale ? "Stale" : "Edge"}
                  tone={row.flag.stale ? "stale" : "edge"}
                  game={`${row.game.awayAbbr}@${row.game.homeAbbr}`}
                  title={row.flag.title}
                />
              ))
          )}
        </section>
      ) : null}
    </div>
  );
}

function rankBoard(
  rows: { game: SlateGame; flag: SideFlag }[],
  sort: (a: { game: SlateGame; flag: SideFlag }, b: { game: SlateGame; flag: SideFlag }) => number,
) {
  return rows
    .slice()
    .sort(sort)
    .filter((row, index, list) => list.findIndex((item) => item.game.id === row.game.id) === index)
    .slice(0, 3);
}

function overallScore(flag: SideFlag): number {
  const data = flag.data.startsWith("Both sides") ? 0.08 : 0;
  return flag.model * 0.6 + Math.min(flag.ev, 0.12) * 1.5 + data;
}

function rangeLine(model: number, rows: GradedBet[]): string {
  const band = calibration(rows).find((row) => {
    if (row.label === "50–59%") return model >= 0.5 && model < 0.6;
    if (row.label === "60–69%") return model >= 0.6 && model < 0.7;
    if (row.label === "70–79%") return model >= 0.7 && model < 0.8;
    return model >= 0.8;
  });
  if (!band || band.n < 20 || band.actual == null) return `${band?.label ?? "This range"} has ${band?.n ?? 0} settled. Too few to call a hit rate.`;
  return `${band.label} has hit ${Math.round(band.actual * 100)}% on ${band.n} settled bets.`;
}

function BoardList({
  strategy,
  title,
  hint,
  rows,
  settled,
  nflBook,
  paper,
  empty,
}: {
  strategy: PaperStrategy;
  title: string;
  hint: string;
  rows: { row: { game: SlateGame; flag: SideFlag }; same: string }[];
  settled: GradedBet[];
  nflBook: NflTrack[];
  paper: PaperBet[];
  empty: string;
}) {
  const bank = bookBankroll(paper, strategy);
  const open = bookOpen(paper, strategy);
  const portfolioOpen = paper.filter((ticket) => ticket.result == null).reduce((sum, ticket) => sum + ticket.stake, 0);
  return (
    <section className="rounded-lg border border-ink bg-surface p-3">
      <p className="text-[11px] uppercase tracking-widest text-ink">{title}</p>
      <p className="text-[11px] text-muted">{hint}</p>
      <p className="text-[11px] text-muted">
        Paper ${Math.round(bank)} · open ${Math.round(open)} of ${Math.round(bank * 0.1)} · portfolio open ${Math.round(portfolioOpen)} / ${Math.round(PAPER_COMBINED_MAX_OPEN)} across all three books
      </p>
      {rows.length === 0 ? (
        <p className="mt-1 text-sm text-muted">{empty}</p>
      ) : (
        rows.map(({ row, same }) => {
          const market = marketOf(row.flag.key);
          const settledN = row.game.sport === "nfl" && market ? rangeSettled(nflBook, market, row.flag.model) : 0;
          const ready = row.game.sport !== "nfl" || settledN >= 100;
          const ticket = paper.find((bet) => bet.id === `${strategy}:${row.game.id}:${row.flag.key}`);
          return (
            <BotRow
              key={`${title}-${row.game.id}-${row.flag.key}`}
              tag={same ? "Same" : ready && row.flag.ev >= 0.04 ? "Bet" : row.game.sport === "nfl" && row.flag.model < 0.9 && row.flag.ev >= 0.04 ? "Track" : "Pass"}
              tone={same || !ready ? "stale" : "pick"}
              game={`${row.game.awayAbbr}@${row.game.homeAbbr}`}
              title={row.flag.title}
              note={[
                same ? `Same selection as ${same}. The portfolio will not duplicate the same game and market.` : "",
                ticket ? `Paper $${ticket.stake % 1 === 0 ? ticket.stake.toFixed(0) : ticket.stake.toFixed(2)} on this book.` : "",
                `Model ${Math.round(row.flag.model * 100)}%`,
                `Market ${Math.round(row.flag.market * 100)}% is DraftKings, both sides, vig removed`,
                `Disagreement ${Math.round((row.flag.model - row.flag.market) * 100)} points. Not a proven edge.`,
                row.game.sport === "nfl" && market
                  ? `${market} ${probabilityRange(row.flag.model)}: ${settledN} settled. Need 100 before this is a bet.`
                  : rangeLine(row.flag.model, settled),
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          );
        })
      )}
    </section>
  );
}

function marketOf(key: string): NflMarket | null {
  if (key.startsWith("ml-")) return "moneyline";
  if (key.startsWith("spread-")) return "spread";
  if (key.startsWith("total-")) return "total";
  return null;
}

const CALL_LOG = "desk-call-log-v1";

type LoggedCall = NflTrack & { sport: string };

function readCalls(): LoggedCall[] {
  try {
    return JSON.parse(localStorage.getItem(CALL_LOG) || "[]") as LoggedCall[];
  } catch {
    return [];
  }
}

const PAPER_KEY = "desk-paper-v1";

function readPaper(): PaperBet[] {
  try {
    return JSON.parse(localStorage.getItem(PAPER_KEY) || "[]") as PaperBet[];
  } catch {
    return [];
  }
}

function placePaper(
  lists: [PaperStrategy, { game: SlateGame; flag: SideFlag }[]][],
  games: SlateGame[],
  nflBook: NflTrack[],
): PaperBet[] {
  const byId = new Map(readPaper().map((row) => [row.id, row]));
  for (const row of byId.values()) {
    const game = games.find((item) => item.id === row.gameId);
    if (!game || game.state !== "post") continue;
    const settled = settlePaper(row, Number(game.awayScore), Number(game.homeScore));
    byId.set(row.id, settled);
  }
  for (const [strategy, rows] of lists) {
    for (const row of rows) {
      const id = `${strategy}:${row.game.id}:${row.flag.key}`;
      if (byId.has(id) || row.flag.american == null || row.flag.ev < 0.04) continue;
      if ([...byId.values()].some((ticket) => ticket.gameId === row.game.id && ticket.key === row.flag.key)) continue;
      const market = marketOf(row.flag.key);
      if (!market) continue;
      const settledN = row.game.sport === "nfl" ? rangeSettled(nflBook, market, row.flag.model) : 100;
      if (settledN < 100) continue;
      const book = [...byId.values()];
      const combinedOpen = book.filter((ticket) => ticket.result == null).reduce((sum, ticket) => sum + ticket.stake, 0);
      const stake = paperStake(bookBankroll(book, strategy), bookOpen(book, strategy), row.flag.model, row.flag.american, combinedOpen);
      if (stake < 1) continue;
      const side = row.flag.key.endsWith("home") ? "home" : row.flag.key.endsWith("away") ? "away" : row.flag.key.endsWith("over") ? "over" : "under";
      const spread = Number(row.game.spreadHome);
      const total = Number(row.game.total);
      const line = market === "spread" ? (side === "home" ? spread : -spread) : market === "total" ? total : null;
      if (line != null && !Number.isFinite(line)) continue;
      byId.set(id, {
        id,
        strategy,
        gameId: row.game.id,
        key: row.flag.key,
        title: row.flag.title,
        sport: row.game.sport,
        model: row.flag.model,
        american: row.flag.american,
        stake,
        market,
        line,
        side,
        result: null,
        profit: null,
      });
    }
  }
  const book = [...byId.values()].slice(-300);
  localStorage.setItem(PAPER_KEY, JSON.stringify(book));
  return book;
}

const NFL_TRACK = "desk-nfl-track-v1";

function readNfl(): NflTrack[] {
  try {
    return JSON.parse(localStorage.getItem(NFL_TRACK) || "[]") as NflTrack[];
  } catch {
    return [];
  }
}

function toNflTrack(game: SlateGame, flag: SideFlag): NflTrack | null {
  const market = marketOf(flag.key);
  if (!market || !Number.isFinite(flag.model) || !Number.isFinite(flag.market)) return null;
  const spread = Number(game.spreadHome);
  const total = Number(game.total);
  const side = flag.key.endsWith("home") ? "home" : flag.key.endsWith("away") ? "away" : flag.key.endsWith("over") ? "over" : flag.key.endsWith("under") ? "under" : null;
  if (!side) return null;
  const line = market === "spread" ? (side === "home" ? spread : -spread) : market === "total" ? total : null;
  if (line != null && !Number.isFinite(line)) return null;
  return {
    id: `${game.id}:${flag.key}`,
    market,
    range: probabilityRange(flag.model),
    model: flag.model,
    marketProb: flag.market,
    title: flag.title,
    game: `${game.awayAbbr} @ ${game.homeAbbr}`,
    key: flag.key,
    line,
    side,
    result: null,
  };
}

function comboLegs(rows: { game: SlateGame; flag: SideFlag }[]): ComboLeg[] {
  return rows.flatMap((row) => {
    if (row.flag.american == null) return [];
    const side = row.flag.key.startsWith("ml-") || row.flag.key.startsWith("spread-") || row.flag.key.startsWith("total-");
    return [
      {
        gameId: row.game.id,
        key: row.flag.key,
        title: row.flag.title,
        model: row.flag.model,
        american: row.flag.american,
        sport: row.game.sport,
        kind: side ? "side" : "prop",
        note: row.flag.detail,
      },
    ];
  });
}

function ParlayBook({ tickets, waiting }: { tickets: ReturnType<typeof confidentParlays>; waiting: boolean }) {
  const signature = tickets.map((ticket) => ticket.legs.map((leg) => `${leg.gameId}:${leg.key}`).join("|")).join("~");
  useEffect(() => {
    if (!tickets.length) return;
    const prior = readParlays();
    const byId = new Map(prior.map((row) => [row.id, row]));
    for (const ticket of tickets) {
      const row = storeParlay(ticket);
      if (!byId.has(row.id)) byId.set(row.id, row);
    }
    localStorage.setItem("desk-parlay-v1", JSON.stringify([...byId.values()].slice(-80)));
  }, [signature]);
  return (
    <section className="rounded-lg border border-rita/40 bg-surface p-3">
      <p className="text-[11px] uppercase tracking-widest text-rita">Parlays</p>
      <p className="text-[11px] text-muted">The ticket is the one with the better return, not the higher displayed percent. A prop is added only when that return goes up.</p>
      {tickets.length === 0 ? (
        <p className="mt-1 text-sm text-muted">{waiting ? "checking" : "No priced games to build from."}</p>
      ) : (
        <>
          {tickets.length < 4 ? (
            <p className="mt-1 text-sm text-ada">Only {tickets.length} ticket{tickets.length === 1 ? "" : "s"}. A longer one needs another game.</p>
          ) : null}
          {tickets.map((ticket) => (
          <div key={ticket.legs.map((leg) => `${leg.gameId}:${leg.key}`).join("|")} className="mt-3 border-t border-line pt-2">
            <p className="text-sm text-ink">
              {ticket.legs.length} legs · {(ticket.joint * 100).toFixed(0)}% · {ticket.decimal.toFixed(2)}x · {ticket.edge >= 0 ? "+" : ""}${Math.round(ticket.edge * 100)} per $100
            </p>
            <p className={`text-[11px] ${ticket.legs.every((leg) => leg.sport === "nfl") ? "text-ada" : ticket.offer ? "text-enzo" : "text-ada"}`}>
              {ticket.legs.every((leg) => leg.sport === "nfl")
                ? "Logged. Not a bet until that NFL range has 100 settled results."
                : ticket.offer
                  ? `The bet. Stake ${(ticket.stake * 100).toFixed(1)}%.`
                  : ticket.edge > 0
                    ? "Logged. Not the bet. Another leg is another way to lose."
                    : "No edge after the link. Logged so the hit rate can be checked. Not a bet."}
            </p>
            <p className="text-[11px] text-muted">{ticket.note}</p>
            {ticket.legs.map((leg) => (
              <p key={`${leg.gameId}-${leg.key}`} className="text-xs text-muted">
                {(leg.model * 100).toFixed(0)}% model · {(impliedAmerican(leg.american) * 100).toFixed(0)}% price · {leg.title}
              </p>
            ))}
          </div>
          ))}
        </>
      )}
    </section>
  );
}

function readParlays(): ReturnType<typeof storeParlay>[] {
  try {
    return JSON.parse(localStorage.getItem("desk-parlay-v1") || "[]") as ReturnType<typeof storeParlay>[];
  } catch {
    return [];
  }
}

function pickNote(game: SlateGame, flag: SideFlag): string {
  const wait = waitNote(game.status, game.injuries, game.state);
  if (flag.american == null) return wait || "No price. Not a bet.";
  const profit = flag.ev * 100;
  const price = `${formatAmerican(flag.american)} · ${profit >= 0 ? "+" : ""}$${Math.round(profit)} per $100`;
  const risk = modelRisk(flag);
  return [wait, price, risk].filter(Boolean).join(" · ");
}

function modelRisk(flag: SideFlag): string {
  const number = Number(flag.title.match(/[+-][\d.]+/)?.[0] ?? NaN);
  if (flag.key.startsWith("spread") && Number.isFinite(number) && number <= -7.5) {
    return `Can win and still miss ${number}. A better team is not a cover.`;
  }
  if (flag.key.startsWith("spread")) return "The margin can miss even if the right team wins.";
  if (flag.key.startsWith("total-over")) return "A slow game misses the over.";
  if (flag.key.startsWith("total-under")) return "A late run of fouls misses the under.";
  if (flag.key.includes("|")) return flag.detail;
  return "The other side wins the game and this loses.";
}

function BotRow({
  tag,
  tone,
  game,
  title,
  note,
}: {
  tag: string;
  tone: "pick" | "edge" | "hit" | "stale";
  game: string;
  title: string;
  note?: string;
}) {
  const mark = tone === "pick" ? "bg-ink text-bg" : tone === "edge" ? "text-enzo" : tone === "stale" ? "text-ada" : "text-gino";
  return (
    <div className="flex items-baseline gap-2 border-b border-line py-2 text-sm">
      <span className={`w-14 shrink-0 text-[10px] uppercase tracking-widest ${mark}`}>{tag}</span>
      <span className="min-w-0 text-ink">
        {title}
        {note ? <span className="mt-0.5 block text-[11px] text-muted">{note}</span> : null}
      </span>
      <span className="ml-auto shrink-0 text-xs text-muted">{game}</span>
    </div>
  );
}

function seedForGame(id: string): number {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) {
    hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}
function simulateGame(
  game: SlateGame,
  nbaStats: Awaited<ReturnType<typeof loadNbaPlayerStats>> | null,
): SimResult | null {
  if (game.state !== "pre") return null;
  if (game.sport === "nba" && !nbaRatingsFresh()) return null;
  if (game.sport === "nfl" && !nflRatingsFresh()) return null;

  const home = tune(toSide(game, "home", nbaStats), game, "home");
  const away = tune(toSide(game, "away", nbaStats), game, "away");

  if (!home || !away) return null;

  const spread = game.spreadHome == null ? null : Number(game.spreadHome);
  const total = game.total == null ? null : Number(game.total);

  const opts = {
    home,
    away,
    n: game.sport === "nhl" ? 800 : 1500,
    seed: seedForGame(game.id),
    homeField: true,
    spread: Number.isFinite(spread) ? spread : null,
    totalLine: Number.isFinite(total) ? total : null,
  };

  if (game.sport === "nba") return simulateNba(opts);
  if (game.sport === "nhl") return simulateNhl(opts);
  return simulateNfl(opts);
}
function GameCard({
  game,
  pack,
  sim,
  flags,
  hits,
  miss,
}: {
  game: SlateGame;
  pack: PropPack | null;
  sim: SimResult | null;
  flags: SideFlag[];
  hits: SideFlag[];
  miss?: string;
}) {
  const live = flags.filter((flag) => !flag.stale);
  const edge = live.some((flag) => flag.kind === "edge");
  const favorite = flags.some((flag) => flag.favorite);
  const underPick = flags.find((flag) => flag.key === "total-under" && flag.favorite);
  const spreadPick = flags.find((flag) => (flag.key === "spread-home" || flag.key === "spread-away") && flag.favorite);
  const markets = [...(pack?.markets ?? [])].sort(
    (a, b) => Number(hasFlag(b, flags, hits)) - Number(hasFlag(a, flags, hits)),
  );
  const outs = game.injuries.filter((row) => /out|doubtful/i.test(row.status));

  return (
    <li className={`rounded-lg border bg-surface p-3 font-mono ${favorite ? "border-ink" : edge ? "border-enzo/40" : "border-line"}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-base text-ink">
          {game.awayAbbr} @ {game.homeAbbr}
        </h3>
        <p className="text-xs text-muted">{clockLabel(game)}</p>
      </div>
      <p className="mt-1 text-[11px] uppercase tracking-widest text-muted">
        {favorite ? "pick" : edge ? "edge" : game.state}
        {priced(game) && sim ? ` · ${sim.meanAway.toFixed(0)}–${sim.meanHome.toFixed(0)} · ${sim.homeLabel.split(" ").slice(-1)} ${pct(sim.homeWins / sim.n)}` : ""}
      </p>
      {!priced(game) && game.state !== "post" ? (
        <p className="mt-1 text-xs text-ada">No book price. Not a bet.</p>
      ) : null}
      {waitNote(game.status, game.injuries, game.state) ? (
        <p className="mt-1 text-xs text-ada">{waitNote(game.status, game.injuries, game.state)}</p>
      ) : null}

      <div className="mt-3 divide-y divide-line">
        <Line
          k={spreadPick ? spreadPick.title : `${game.homeAbbr} ${game.spreadHome ?? "spread"}`}
          v={priceBit(game.spreadPriceHome, game.spreadPriceAway)}
          hot={live.some((flag) => flag.key === "spread-home" || flag.key === "spread-away")}
          pick={Boolean(spreadPick)}
        />
        <Line
          k={underPick && game.total ? `Under ${game.total}` : game.total ? `Over ${game.total}` : "Total"}
          v={priceBit(underPick ? game.underPrice : game.overPrice, underPick ? game.overPrice : game.underPrice)}
          hot={live.some((flag) => flag.key === "total-over" || flag.key === "total-under")}
          pick={flags.some((flag) => (flag.key === "total-over" || flag.key === "total-under") && flag.favorite)}
        />
        <Line
          k={`${game.homeAbbr} ML ${game.mlHome ?? ""}`}
          v={game.mlAway ? `${game.awayAbbr} ${game.mlAway}` : "check"}
          hot={live.some((flag) => flag.key === "ml-home" || flag.key === "ml-away")}
          heavy={isHeavyFavorite(game.mlHome) || isHeavyFavorite(game.mlAway)}
        />
      </div>

      {flags.length > 0 || hits.length > 0 ? (
        <ul className="mt-2">
          {flags.map((flag) => (
            <li key={flag.key} className={`text-xs ${flag.favorite ? "text-ink" : flag.stale ? "text-ada" : "text-enzo"}`}>
              {flag.favorite ? "PICK  " : flag.stale ? "STALE " : "EDGE  "}
              {flag.title}
            </li>
          ))}
          {hits.map((flag) => (
            <li key={flag.key} className="text-xs text-gino">
              PROP  {flag.title}
            </li>
          ))}
        </ul>
      ) : null}

      <details className="mt-3 border-t border-line pt-2">
        <summary className="cursor-pointer text-xs uppercase tracking-widest text-muted">More</summary>
        <div className="mt-2">
          <p className="text-[11px] uppercase tracking-widest text-muted">Last 10</p>
          <FormLine abbr={game.awayAbbr} form={game.awayForm} />
          <FormLine abbr={game.homeAbbr} form={game.homeForm} />
        </div>
        <div className="mt-3">
          <p className="text-[11px] uppercase tracking-widest text-muted">Head to head</p>
          <p className="text-xs text-ink">{game.series || "none"}</p>
          {game.meetings.map((meet) => (
            <p key={`${meet.date}-${meet.away}`} className="text-xs text-muted">
              {meet.date.slice(5)} {meet.away} {meet.awayScore} {meet.home} {meet.homeScore}
            </p>
          ))}
        </div>
        {outs.length > 0 ? <p className="mt-2 text-xs text-ink">Out: {outs.slice(0, 4).map((row) => row.name).join(", ")}</p> : null}
        {miss ? <p className="mt-2 text-xs text-muted">{miss}</p> : null}
        {markets.length > 0 ? (
          <div className="mt-2">
            {markets.map((market) => (
              <Market key={market.name} market={market} flags={flags} hits={hits} />
            ))}
          </div>
        ) : (
          <p className="mt-2 text-xs text-muted">{pack?.propNote ?? game.propNote}</p>
        )}
      </details>
    </li>
  );
}

function hasFlag(market: PropMarket, flags: SideFlag[], hits: SideFlag[]): boolean {
  return market.players.some((player) =>
    [...flags, ...hits].some((flag) => flag.key.startsWith(`${market.name}|${player.name}|`)),
  );
}

function FormLine({ abbr, form }: { abbr: string; form: SlateGame["awayForm"] }) {
  return (
    <div className="mt-2">
      <p className="text-sm text-ink">
        {abbr} · Last 10 {form.last10 || "—"}
      </p>
      <p className="text-xs text-muted">
        Season {form.record || "—"}
        {form.homeRecord ? ` · Home ${form.homeRecord}` : ""}
        {form.roadRecord ? ` · Road ${form.roadRecord}` : ""}
      </p>
      {form.recent.length > 0 ? (
        <div className="mt-1 flex flex-wrap gap-1">
          {form.recent.map((game, index) => (
            <div key={`${game.opponent}-${game.score}-${index}`} className="w-8 text-center">
              <div
                className={`grid h-7 place-items-center rounded text-xs ${game.result === "W" ? "bg-enzo text-bg" : game.result === "L" ? "bg-rocco text-bg" : "bg-line text-ink"}`}
              >
                {game.result || "?"}
              </div>
              <p className="mt-1 text-[10px] leading-3 text-muted">
                {game.place}
                {game.opponent}
              </p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Line({ k, v, hot, heavy, pick }: { k: string; v: string; hot?: boolean; heavy?: boolean; pick?: boolean }) {
  const tone = pick ? "font-medium text-ink" : hot ? "font-medium text-enzo" : heavy ? "font-medium text-ada" : "text-ink";
  return (
    <div className={`flex items-baseline justify-between gap-3 py-2 ${pick ? "-mx-2 rounded-md bg-ink px-2 text-bg" : heavy && !hot ? "-mx-2 rounded-md bg-[#f8f1e4] px-2" : ""}`}>
      <span className={`text-sm ${pick ? "text-bg" : tone}`}>
        {k}
        {pick ? <span className="ml-2 text-[10px] uppercase tracking-widest">Favorite</span> : null}
        {heavy && !pick ? <span className="ml-2 text-[10px] uppercase tracking-widest text-ada">Heavy</span> : null}
      </span>
      <span className={`text-sm tabular-nums ${pick ? "text-bg" : hot ? "text-enzo" : heavy ? "text-ada" : "text-muted"}`}>{v}</span>
    </div>
  );
}

function priceBit(price: string | null, other: string | null): string {
  const fair = sideText(null, price, other);
  return fair === "check" ? "price: check" : fair;
}

function Market({ market, flags, hits }: { market: PropMarket; flags: SideFlag[]; hits: SideFlag[] }) {
  const [open, setOpen] = useState(false);
  const tone = (name: string) => {
    if (flags.some((flag) => !flag.stale && flag.key.startsWith(`${market.name}|${name}|`))) return "edge";
    if (hits.some((flag) => flag.key.startsWith(`${market.name}|${name}|`))) return "hit";
    return "";
  };
  return (
    <div className="mt-2 border-t border-line pt-2">
      <button type="button" className="flex min-h-11 w-full items-center justify-between text-left" onClick={() => setOpen((v) => !v)}>
        <span className="text-sm text-ink">
          {market.name} · {market.players.length}
        </span>
        <span className="text-xs text-muted">{open ? "Hide" : "Show"}</span>
      </button>
      {open
        ? market.players.map((player) => {
            const on = tone(player.name);
            return (
              <div
                key={player.name}
                className={`mb-2 ${on === "edge" ? "rounded-md px-2 py-1 text-enzo" : on === "hit" ? "rounded-md px-2 py-1 text-gino" : ""}`}
              >
                <p className={`text-sm ${on === "edge" ? "text-enzo" : on === "hit" ? "text-gino" : "text-ink"}`}>{player.name}</p>
                <ul>
                  {player.lines.map((line) => (
                    <li key={`${line.line}-${line.price}`} className="text-sm text-muted">
                      {line.line} · {line.price ? `${line.price} · ${needs(line.price)}` : "price: check"}
                      {line.posted && player.lines.length > 1 ? " · closest to even" : ""}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })
        : null}
    </div>
  );
}

function cleanError(message: string): string {
  if (/content-type header/i.test(message)) return "The board request came back empty. Reload.";
  if (/session terminated|cf-ray|feed blocked|timed out|timeout/i.test(message)) {
    return "The feed cut the connection. Reload prices.";
  }
  return message.slice(0, 160);
}

function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

function needs(price: string | null): string {
  const n = price ? parseAmerican(price) : null;
  if (n == null) return "price: check";
  return `needs ${pct(impliedAmerican(n))}`;
}

function sideText(line: string | null, price: string | null, other: string | null): string {
  const a = price ? parseAmerican(price) : null;
  const b = other ? parseAmerican(other) : null;
  const number = line ? `${line} (${price ?? "check"})` : price ?? "check";
  if (a == null) return line ?? "check";
  if (b == null) return `${number} · ${needs(price)}`;
  return `${number} · fair ${pct(devigPair(a, b).fairA)}`;
}

function tune(side: SideInput | null, game: SlateGame, which: "home" | "away"): SideInput | null {
  if (!side) return null;
  const form = which === "home" ? game.homeForm : game.awayForm;
  const sport = game.sport;
  const record = formShift(form.last10);
  const scored = scoreShift(sport, form.recent);
  const tired = fatigue(game.status, form.recent);
  const off = record * 0.4 + scored.off + tired.off;
  const def = scored.def + tired.def;
  return {
    ...side,
    ortg: sport === "nba" ? side.ortg + off : sport === "nhl" ? side.ortg + off * 0.04 : side.ortg,
    drtg: sport === "nba" ? side.drtg + def : side.drtg,
    pace: sport === "nba" ? Math.max(90, side.pace + tired.pace) : side.pace,
    offEpa: sport === "nfl" ? side.offEpa + off * 0.01 : side.offEpa,
    defEpa: sport === "nfl" ? side.defEpa + def * 0.01 : side.defEpa,
    players: side.players.map((player) => ({ ...player, availability: availability(player.name, game.injuries) })),
  };
}

function formShift(last10: string): number {
  const match = last10.match(/(\d+)\s*-\s*(\d+)/);
  if (!match) return 0;
  const wins = Number(match[1]);
  const losses = Number(match[2]);
  const played = wins + losses;
  if (played < 5) return 0;
  return Math.max(-3, Math.min(3, (wins / played - 0.5) * 8));
}

function fatigue(status: string, recent: SlateGame["homeForm"]["recent"]): { off: number; def: number; pace: number } {
  const tip = tipDay(status);
  const dates = recent.map((game) => game.date).filter((day): day is string => Boolean(day));
  let off = 0;
  let def = 0;
  let pace = 0;
  if (tip && dates.some((day) => dayGap(day, tip) === 1)) {
    off -= 1.6;
    def += 1.2;
    pace -= 1.5;
  }
  if (tip && dates.filter((day) => {
    const gap = dayGap(day, tip);
    return gap >= 0 && gap <= 3;
  }).length >= 3) {
    off -= 1;
    def += 0.8;
  }
  if (recent.slice(0, 3).length === 3 && recent.slice(0, 3).every((game) => /@|at/i.test(game.place))) off -= 0.8;
  return { off, def, pace };
}

function dayGap(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 99;
  return Math.round((end - start) / 86_400_000);
}

function availability(name: string, injuries: SlateGame["injuries"]): PlayerInput["availability"] {
  const hit = injuries.find((row) => row.name.toLowerCase() === name.toLowerCase());
  if (!hit) return "in";
  if (/out|doubtful/i.test(hit.status)) return "out";
  if (/questionable|day[- ]to[- ]day/i.test(hit.status)) return "q";
  return "in";
}

function blankPlayer(partial: Partial<PlayerInput> & { name: string; pos: string }): PlayerInput {
  return {
    name: partial.name,
    pos: partial.pos,
    availability: "in",
    ppg: partial.ppg ?? 0,
    rpg: partial.rpg ?? 0,
    apg: partial.apg ?? 0,
    off: partial.off ?? 0,
    def: partial.def ?? 0,
    passYds: partial.passYds ?? 0,
    rushYds: partial.rushYds ?? 0,
    recYds: partial.recYds ?? 0,
    receptions: partial.receptions ?? 0,
    passTd: partial.passTd ?? 0,
    rushTd: partial.rushTd ?? 0,
    recTd: partial.recTd ?? 0,
  };
}


function toSide(
  game: SlateGame,
  which: "home" | "away",
  nbaStats: Awaited<ReturnType<typeof loadNbaPlayerStats>> | null,
): SideInput | null {
  if (game.sport === "nhl") {
    if (!game.rates) return null;

    const id = which === "home" ? game.homeId : game.awayId;
    const label = which === "home" ? game.home : game.away;

    return {
      id,
      label,
      ortg: which === "home" ? game.rates.homeGf : game.rates.awayGf,
      drtg: which === "home" ? game.rates.homeGa : game.rates.awayGa,
      pace: 60,
      offEpa: 0,
      defEpa: 0,
      players: game.skaters
        .filter((row) => row.teamId === id)
        .map((row) =>
          blankPlayer({
            name: row.name,
            pos: row.pos,
            ppg: row.ppg,
            apg: row.apg,
            rpg: row.gpg,
          }),
        ),
    };
  }

  const abbr = which === "home" ? game.homeAbbr : game.awayAbbr;
  const label = which === "home" ? game.home : game.away;

  if (game.sport === "nba") {
    const team = NBA_TEAMS.find((row) => row.id === abbr);
    if (!team) return null;

    const freshPlayers =
      nbaStats?.players.filter(
        (player) =>
          player.team.toUpperCase() === abbr.toUpperCase() &&
          player.games > 0,
      ) ?? [];

    const players = freshPlayers.length
      ? freshPlayers.map((player) => {
          const prior = team.players.find(
            (row) =>
              row.name.trim().toLowerCase() ===
              player.name.trim().toLowerCase(),
          );

          return blankPlayer({
            name: player.name,
            pos: player.position,
            ppg: player.ppg,
            rpg: player.rpg,
            apg: player.apg,
            off: prior?.off ?? 0,
            def: prior?.def ?? 0,
          });
        })
      : team.players.map((player) =>
          blankPlayer({
            name: player.name,
            pos: player.pos,
            ppg: player.ppg,
            rpg: player.rpg,
            apg: player.apg,
            off: player.off,
            def: player.def,
          }),
        );

    return {
      id: team.id,
      label: `${team.city} ${team.name}`,
      ortg: team.ortg,
      drtg: team.drtg,
      pace: team.pace,
      offEpa: 0,
      defEpa: 0,
      players,
    };
  }

  const team = NFL_TEAMS.find((row) => row.id === abbr);
  if (!team) return null;

  return {
    id: team.id,
    label: label || `${team.city} ${team.name}`,
    ortg: 100,
    drtg: 100,
    pace: 62,
    offEpa: team.offEpa,
    defEpa: team.defEpa,
    players: team.players.map((player) =>     
      blankPlayer({ ...player }),
    ),
  };
}
