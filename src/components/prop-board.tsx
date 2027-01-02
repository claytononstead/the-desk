import { useEffect, useState } from "react";
import { PROP_SIMULATIONS, scanProps, type PropCall, type PropPick } from "@/lib/desk/prop-rank";
import { buildNflPropPicks, type NflGameLog, type NflPropPick } from "@/lib/desk/nfl-prop-rank";
import { NBA_TEAMS } from "@/lib/sim/data";
import { simulateNba } from "@/lib/sim/nba";
import type { PlayerInput, SideInput } from "@/lib/sim/types";
import type { SlateGame } from "@/lib/slate/build";
import { loadCard, loadLogs, loadNflLogs, loadSlate } from "@/lib/slate/server";

const WATCH = "desk-prop-watch-v1";
function seedForGame(id: string): number {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) {
    hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}
const CALLS = "desk-prop-calls-v1";

type Watch = { id: string; price: string; title: string; dead: boolean };
type LogRow = {
  pts: number;
  reb: number;
  ast: number;
  minutes: number;
  opp: string;
};

function side(abbr: string, injuries: { name: string; status: string }[]): SideInput | null {
  const nba = NBA_TEAMS.find((row) => row.id === abbr);
  if (!nba) return null;
  return {
    id: nba.id,
    label: nba.id,
    ortg: nba.ortg,
    drtg: nba.drtg,
    pace: nba.pace,
    offEpa: 0,
    defEpa: 0,
    players: nba.players.map((player) => playerInput(player, injuries)),
  };
}

function playerInput(player: { name: string; pos: string; ppg: number; rpg: number; apg: number; off: number; def: number }, injuries: { name: string; status: string }[]): PlayerInput {
  const hit = injuries.find((row) => row.name.toLowerCase() === player.name.toLowerCase());
  const availability = !hit ? "in" : /out|doubtful/i.test(hit.status) ? "out" : /questionable|day[- ]to[- ]day/i.test(hit.status) ? "q" : "in";
  return {
    name: player.name,
    pos: player.pos,
    availability,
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
  };
}

export function PropBoard() {
  const [picks, setPicks] = useState<PropPick[]>([]);
  const [nflPicks, setNflPicks] = useState<NflPropPick[]>([]);
  const [nflNote, setNflNote] = useState("Checking NFL player props.");
  const [left, setLeft] = useState<Watch[]>([]);
  const [logs, setLogs] = useState<Record<string, LogRow[]>>({});
  const [note, setNote] = useState("Checking props.");

  useEffect(() => {
    let stop = false;
    void (async () => {
      void (async () => {
        try {
          // NFL props use actual named-player game logs, not the generic role priors
          // used by the team-level NFL game simulator.
          try {
            const nflSlate = await loadSlate({ data: { sport: "nfl" } });
            const nflGames = nflSlate.games.filter((game) => game.state === "pre");
            const nflCards = await Promise.all(nflGames.map(async (game) => {
              try {
                const card = await loadCard({
                  data: {
                    sport: "nfl",
                    eventId: game.id,
                    homeId: game.homeId,
                    awayId: game.awayId,
                    homeAbbr: game.homeAbbr,
                    awayAbbr: game.awayAbbr,
                  },
                });
                return { game, card };
              } catch {
                return null;
              }
            }));
            const nflIds = [...new Set(
              nflCards.filter((item) => item !== null)
                .flatMap((item) => item.card.pack.markets.flatMap((market) => market.players.map((player) => player.id)))
                .filter(Boolean),
            )].slice(0, 60);
            const nflLogs: Record<string, NflGameLog[]> = nflIds.length ? await loadNflLogs({ data: { ids: nflIds } }).catch(() => ({})) : {};
            const nflRanked: NflPropPick[] = [];
            for (const item of nflCards) {
              if (!item) continue;
              nflRanked.push(...buildNflPropPicks(item.game.id, item.card.pack.markets, nflLogs));
            }
            nflRanked.sort((a, b) => b.edge - a.edge);
            if (!stop) {
              setNflPicks(nflRanked.slice(0, 5));
              setNflNote(nflRanked.length ? "" : "No NFL prop cleared the game-log sample, two-sided price, market-edge, and expected-value filters. Missing or ambiguous player logs remain passes.");
            }
          } catch {
            if (!stop) setNflNote("NFL prop data did not load. No NFL props were recommended.");
          }
  
        } catch {
          if (!stop) setNflNote("NFL prop data did not load. No NFL props were recommended.");
        }
      })();

      try {
        const slate = await loadSlate({ data: { sport: "nba" } });
        const games = slate.games.filter((game) => game.state === "pre");
        const ranked: PropPick[] = [];
const calls: PropCall[] = [];
const allCards = await Promise.all(
  games.map(async (game) => {
    try {
      const card = await loadCard({
        data: {
          sport: "nba",
          eventId: game.id,
          homeId: game.homeId,
          awayId: game.awayId,
          homeAbbr: game.homeAbbr,
          awayAbbr: game.awayAbbr,
        },
      });
      return { game, card };
    } catch {
      return null;
    }
  }),
);

const ids = [...new Set(
  allCards
    .filter((item) => item !== null)
    .flatMap((item) => item.card.pack.markets.flatMap((market) => market.players.map((player) => player.id)))
    .filter(Boolean),
)].slice(0, 100);

const recentLogs = ids.length
  ? await loadLogs({ data: { ids } }).catch(() => ({}))
  : {};

if (!stop) setLogs(recentLogs);
       for (const item of allCards) {
  if (stop) return;
  if (!item) continue;

  const { game, card } = item;

  try {
    const withInjuries: SlateGame = {
      ...game,
      injuries: card.form.injuries.length
        ? card.form.injuries
        : game.injuries,
    };

    const home = side(game.homeAbbr, withInjuries.injuries);
    const away = side(game.awayAbbr, withInjuries.injuries);

    if (!home || !away) continue;

    const sim = simulateNba({
      home,
      away,
      n: PROP_SIMULATIONS,
      seed: seedForGame(game.id),
      homeField: true,
      spread: game.spreadHome == null ? null : Number(game.spreadHome),
      totalLine: game.total == null ? null : Number(game.total),
    });

    const book = scanProps(withInjuries, sim, card.pack, recentLogs);
    ranked.push(...book.picks);
    calls.push(...book.calls);
  } catch {
    /* one game with no prop book does not blank the board */
  }
}
         
        
        ranked.sort((a, b) => b.profitPer100 * b.probability - a.profitPer100 * a.probability);
        const prior = readCalls();
        const byCall = new Map(prior.map((row) => [row.id, row]));
        for (const row of calls) byCall.set(row.id, row);
        localStorage.setItem(CALLS, JSON.stringify([...byCall.values()].slice(-400)));
        const top = ranked.slice(0, 5);
        const saved = JSON.parse(localStorage.getItem(WATCH) || "[]") as Watch[];
        const byId = new Map(saved.map((row) => [row.id, row]));
        const pulled: Watch[] = [];
        for (const pick of top) {
          const prev = byId.get(pick.id);
          if (!prev) byId.set(pick.id, { id: pick.id, price: pick.price, title: pick.title, dead: false });
          else if (prev.price !== pick.price && worse(pick.price, prev.price)) {
            const row = { ...prev, dead: true, title: pick.title };
            byId.set(pick.id, row);
            pulled.push(row);
          }
        }
        localStorage.setItem(WATCH, JSON.stringify([...byId.values()].slice(-40)));
        if (!stop) {
          setPicks(top);
          setLeft(pulled);
          setNote(top.length ? "" : "No prop book is posted for these games yet.");
        }

      } catch (err) {
        if (!stop) setNote(err instanceof Error ? err.message : "Props did not load.");
      }
    })();
    return () => {
      stop = true;
    };
  }, []);

  return (
    <section className="mt-4 rounded-lg border border-line bg-surface p-4">
      <h2 className="font-mono text-xs uppercase tracking-widest text-ink">Best props</h2>
      <p className="mt-1 text-sm text-muted">Every priced points, rebounds, and assists prop. Ranked by the share of draws that clear the line and by the price. A higher average is not the ticket. A hot history is not the ticket.</p>
      {note ? <p className="mt-2 text-sm text-ink">{note}</p> : null}
      {picks.length > 0 ? (
        <div className="mt-3 overflow-hidden rounded-lg border border-line">
          <div className="grid grid-cols-4 gap-2 border-b border-line px-2 py-2 font-mono text-[10px] uppercase tracking-widest text-muted">
            <span>Player</span>
            <span>Prop</span>
            <span className="text-right">Proj</span>
            <span className="text-right">Line</span>
          </div>
         
          {picks.map((pick) => (
            <div key={pick.id} className="grid grid-cols-4 gap-2 border-b border-line px-2 py-2 text-sm text-ink last:border-0">
              <span className="truncate">{pick.player.split(" ").slice(-1)}</span>
              <span className="capitalize">{pick.prop}</span>
              <span className="text-right tabular-nums">{pick.projection.toFixed(1)}</span>
              <span className="text-right tabular-nums text-muted">{pick.line}</span>
            </div>
          ))}
        </div>
      ) : null}
      <ol className="mt-3 flex flex-col gap-3">
        {picks.map((pick, index) => (
          <li key={pick.id} className="rounded-lg border border-line bg-bg p-3">
            <p className="text-lg font-medium text-ink">
              {index + 1}. {pick.title}
            </p>
            <p className="mt-1 text-xs text-muted">{pick.game}</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Cell label="Price" value={pick.price} />
              <Cell label="Ticket" value={`${Math.round(pick.probability * 100)}%`} />
              <Cell label="Per $100" value={`+$${Math.round(pick.profitPer100)}`} good />
              <Cell label="Dead past" value={pick.deadPrice} />
            </div>
            <p className="mt-3 text-xs text-muted">Distribution of {pick.draws.toLocaleString()} draws. Green is over the line. Red is under. The mark is the line.</p>
            <SpreadChart bins={pick.bins} binMax={pick.binMax} line={pick.line} />
            <p className="mt-1 text-sm text-ink">
              Mean {pick.projection.toFixed(1)} against {pick.line} is not the chance. {Math.round(pick.overShare * 100)}% of the draws finished over. {Math.round((1 - pick.overShare) * 100)}% finished under.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Cell label="Season avg" value={pick.playerAvg.toFixed(1)} />
              <Cell label="Mean of draws" value={pick.projection.toFixed(1)} />
            </div>
             <div className="mt-2 grid grid-cols-2 gap-2">
               <Cell label="Avg simulated minutes" value={typeof pick.avgMinutes === "number" ? pick.avgMinutes.toFixed(1) : "Missing"} />
  <Cell label="Blowout draws" value={typeof pick.blowRate === "number" ? `${Math.round(pick.blowRate * 100)}%` : "Missing"} />
<Cell label="Foul trouble draws" value={typeof pick.foulRate === "number" ? `${Math.round(pick.foulRate * 100)}%` : "Missing"} />
</div>
            <p className="mt-3 text-sm text-ink">{versus(logs[pick.athleteId], pick)}</p>
            <p className="mt-1 text-sm text-muted">{pick.oppNote}</p>
            <p className="mt-1 text-sm text-ink">{pick.minutes}</p>
           <LogChart rows={logs[pick.athleteId]} line={pick.line} prop={pick.prop} />
            <p className="mt-1 text-sm text-ink">{pick.why}</p>
            <p className="mt-1 text-sm text-ada">{pick.risk}</p>
          </li>
        ))}
      </ol>
      <div className="mt-5 border-t border-line pt-4">
        <h3 className="font-mono text-xs uppercase tracking-widest text-ink">NFL player props</h3>
        <p className="mt-1 text-xs text-muted">Uses named-player ESPN game logs and matched two-sided prop prices. Estimates are shrunk toward the no-vig market; they are screening signals, not calibrated probabilities.</p>
        {nflNote ? <p className="mt-2 text-sm text-ink">{nflNote}</p> : null}
        {nflPicks.map((pick, index) => (
          <div key={pick.id} className="mt-3 rounded-lg border border-line bg-bg p-3">
            <p className="text-base font-medium text-ink">{index + 1}. {pick.player} {pick.side} {pick.line} {pick.market.toLowerCase()}</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Cell label="Price" value={pick.price} />
              <Cell label="Screening estimate" value={`${Math.round(pick.probability * 100)}%`} />
              <Cell label="No-vig market" value={`${Math.round(pick.marketProbability * 100)}%`} />
              <Cell label="Edge" value={`+${(pick.edge * 100).toFixed(1)} pts`} good />
              <Cell label="Projection" value={pick.projection.toFixed(1)} />
              <Cell label="Recent sample" value={`${pick.sample} games · ${Math.round(pick.recentHitRate * 100)}% hit`} />
              <Cell label="EV per $100" value={`+${pick.evPer100.toFixed(0)}`} />
              <Cell label="Fair price" value={pick.fairPrice} />
            </div>
            <p className="mt-2 text-xs text-muted">{pick.note}</p>
          </div>
        ))}
      </div>
      {left.length > 0 ? (
        <div className="mt-3">
          {left.map((row) => (
            <p key={row.id} className="text-sm text-rocco">
              Price left. {row.title} qualified at {row.price}. It is no longer worth taking.
            </p>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function SpreadChart({ bins, binMax, line }: { bins: number[]; binMax: number; line: number }) {
  const max = Math.max(...bins, 1);
  const linePct = binMax > 0 ? line / binMax : 0;
  return (
    <div className="relative mt-1 h-16">
      <div className="flex h-full items-end gap-1">
        {bins.map((count, index) => {
          const center = ((index + 0.5) / bins.length) * binMax;
          return <div key={index} className={`flex-1 rounded-sm ${center > line ? "bg-enzo" : "bg-rocco"}`} style={{ height: `${Math.max(8, (count / max) * 100)}%` }} />;
        })}
      </div>
      <div className="absolute bottom-0 top-0 w-0.5 bg-ada" style={{ left: `${Math.max(0, Math.min(98, linePct * 100))}%` }} />
    </div>
  );
}

function versus(rows: LogRow[] | undefined, pick: PropPick): string {
  if (!rows) return "Checking what he has done against this opponent.";
  const values = rows.filter((row) => row.opp === pick.oppAbbr).map((row) => (pick.prop === "rebounds" ? row.reb : pick.prop === "assists" ? row.ast : row.pts));
  if (!values.length) return `No game against ${pick.oppAbbr} in this log. There is no player-versus-team sample, so that is not invented.`;
  const clears = values.filter((value) => value > pick.line).length;
  return `Against ${pick.oppAbbr} in this log: ${values.join(", ")} ${pick.prop}. ${clears} of ${values.length} cleared ${pick.line}. That sample does not set the ticket.`;
}

function readCalls(): PropCall[] {
  try {
    return JSON.parse(localStorage.getItem(CALLS) || "[]") as PropCall[];
  } catch {
    return [];
  }
}

function LogChart({ rows, line, prop }: {
  rows: LogRow[] | undefined;
  line: number;
  prop: string;
}) {
  if (!rows) return <p className="mt-3 text-xs text-muted">Last 15 are still loading.</p>;
  if (!rows.length) return <p className="mt-3 text-xs text-muted">No game log for this player.</p>;

  const values = rows.map((row) =>
    prop === "rebounds" ? row.reb : prop === "assists" ? row.ast : row.pts
  );
  const max = Math.max(line, ...values, 1);
  const clears = values.filter((value) => value > line).length;

  return (
    <div className="mt-3">
      <p className="text-xs text-muted">Last {rows.length} games. Green cleared {line}. Red did not.</p>
      <div className="mt-1 flex h-14 items-end gap-0.5">
        {rows.map((row, index) => {
          const value = values[index];
          return (
            <div
              key={index}
              className={`flex-1 rounded-sm ${value > line ? "bg-enzo" : "bg-rocco"}`}
              style={{ height: `${Math.max(8, (value / max) * 100)}%` }}
              title={`Game ${index + 1}: ${value} ${prop}, ${row.minutes} minutes`}
            />
          );
        })}
      </div>
      <p className="mt-1 text-xs text-muted">
        {clears} of {rows.length} cleared the line.
      </p>
      <p className="mt-2 text-xs text-muted">
        Minutes by game: {rows.map((row) => row.minutes).join(" / ")}
      </p>
      <p className="text-xs text-muted">
        {prop} by game: {values.join(" / ")}
      </p>
    </div>
  );
}
function logValues(rows: LogRow[] | undefined, prop: string): number[] | null {
  if (!rows) return null;
  if (prop === "rebounds") return rows.map((row) => row.reb);
  if (prop === "assists") return rows.map((row) => row.ast);
  return rows.map((row) => row.pts);
}

function Cell({ label, value, good }: { label: string; value: string; good?: boolean }) {
  return (
    <div className="rounded-md border border-line px-3 py-2">
      <p className="font-mono text-[10px] uppercase tracking-widest text-muted">{label}</p>
      <p className={`mt-1 text-lg tabular-nums ${good ? "text-enzo" : "text-ink"}`}>{value}</p>
    </div>
  );
}

function worse(next: string, prev: string): boolean {
  const a = parseNumber(next);
  const b = parseNumber(prev);
  if (a == null || b == null) return false;
  const implied = (odds: number) => (odds > 0 ? 100 / (odds + 100) : Math.abs(odds) / (Math.abs(odds) + 100));
  return implied(a) > implied(b) + 0.08;
}

function parseNumber(price: string): number | null {
  const n = Number(price.replace("+", ""));
  return Number.isFinite(n) ? n : null;
}
