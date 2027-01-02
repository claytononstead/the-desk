import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DATA_AS_OF, NBA_TEAMS, NFL_TEAMS, nbaRatingsFresh, nflRatingsFresh, NBA_RATINGS_AS_OF, NFL_RATINGS_AS_OF } from "@/lib/sim/data";
import { simulateNba } from "@/lib/sim/nba";
import { simulateNfl } from "@/lib/sim/nfl";
import type {
  Availability,
  HistBin,
  NbaTeam,
  NflTeam,
  PlayerInput,
  PlayerProjection,
  SideInput,
  SimResult,
  Sport,
} from "@/lib/sim/types";

const SIM_CHOICES = [500, 2000, 10000] as const;

function fromNba(team: NbaTeam): SideInput {
  return {
    id: team.id,
    label: team.name,
    ortg: team.ortg,
    drtg: team.drtg,
    pace: team.pace,
    offEpa: 0,
    defEpa: 0,
    players: team.players.map((p) => ({
      name: p.name,
      pos: p.pos,
      availability: "in" as Availability,
      ppg: p.ppg,
      rpg: p.rpg,
      apg: p.apg,
      off: p.off,
      def: p.def,
      passYds: 0,
      rushYds: 0,
      recYds: 0,
      receptions: 0,
      passTd: 0,
      rushTd: 0,
      recTd: 0,
    })),
  };
}

function fromNfl(team: NflTeam): SideInput {
  return {
    id: team.id,
    label: team.name,
    ortg: 0,
    drtg: 0,
    pace: 0,
    offEpa: team.offEpa,
    defEpa: team.defEpa,
    players: team.players.map((p) => ({
      name: p.name,
      pos: p.pos,
      availability: "in" as Availability,
      ppg: 0,
      rpg: 0,
      apg: 0,
      off: p.off,
      def: 0,
      passYds: p.passYds,
      rushYds: p.rushYds,
      recYds: p.recYds,
      receptions: p.receptions,
      passTd: p.passTd,
      rushTd: p.rushTd,
      recTd: p.recTd,
    })),
  };
}

function pct(n: number, d: number): string {
  if (d <= 0) return "—";
  return `${((100 * n) / d).toFixed(1)}%`;
}

function num(n: number, digits = 1): string {
  return n.toFixed(digits);
}

function parseLine(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

export function Desk() {
  const [sport, setSport] = useState<Sport>("nba");
  const [homeId, setHomeId] = useState("");
  const [awayId, setAwayId] = useState("");
  const [home, setHome] = useState<SideInput | null>(null);
  const [away, setAway] = useState<SideInput | null>(null);
  const [sims, setSims] = useState<number>(2000);
  const [spreadText, setSpreadText] = useState("");
  const [totalText, setTotalText] = useState("");
  const [homeField, setHomeField] = useState(true);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SimResult | null>(null);
  const [seed, setSeed] = useState<number | null>(null);
  const [mounted, setMounted] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!homeId) {
      setHome(null);
      return;
    }
    if (sport === "nba") {
      const team = NBA_TEAMS.find((t) => t.id === homeId);
      if (team) setHome(fromNba(team));
    } else {
      const team = NFL_TEAMS.find((t) => t.id === homeId);
      if (team) setHome(fromNfl(team));
    }
  }, [homeId, sport]);

  useEffect(() => {
    if (!awayId) {
      setAway(null);
      return;
    }
    if (sport === "nba") {
      const team = NBA_TEAMS.find((t) => t.id === awayId);
      if (team) setAway(fromNba(team));
    } else {
      const team = NFL_TEAMS.find((t) => t.id === awayId);
      if (team) setAway(fromNfl(team));
    }
  }, [awayId, sport]);

  const same = homeId !== "" && homeId === awayId;
  const ratingsFresh = sport === "nba" ? nbaRatingsFresh() : nflRatingsFresh();
  const ready = Boolean(home && away && !same && ratingsFresh);

  function switchSport(next: Sport) {
    if (next === sport) return;
    setSport(next);
    setHomeId("");
    setAwayId("");
    setResult(null);
    setError("");
  }

  function swap() {
    setHomeId(awayId);
    setAwayId(homeId);
    setResult(null);
  }

  function loadExample(h: string, a: string, next: Sport) {
    setSport(next);
    setHomeId(h);
    setAwayId(a);
    setResult(null);
    setError("");
  }

  function run(nextSeed?: number) {
    if (!ratingsFresh) {
      const asOf = sport === "nba" ? NBA_RATINGS_AS_OF : NFL_RATINGS_AS_OF;
      setError(`${sport.toUpperCase()} ratings are stale (as of ${asOf}). A verified team-rating refresh is required before running this simulation.`);
      return;
    }
    if (!home || !away || same) {
      setError("Pick two different teams before the first run.");
      return;
    }
    const useSeed = nextSeed ?? Math.floor(Math.random() * 1_000_000_000);
    setSeed(useSeed);
    setError("");
    setRunning(true);
    window.setTimeout(() => {
      try {
        const spread = parseLine(spreadText);
        const totalLine = parseLine(totalText);
        const out =
          sport === "nba"
            ? simulateNba({ home, away, n: sims, seed: useSeed, homeField, spread, totalLine })
            : simulateNfl({ home, away, n: sims, seed: useSeed, homeField, spread, totalLine });
        setResult(out);
      } catch (err) {
        setError(err instanceof Error ? err.message : "The run failed.");
      } finally {
        setRunning(false);
      }
    }, 30);
  }

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 pb-16 pt-6 sm:px-6">
      <header className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-sm bg-accent font-display text-xl text-accent-ink">
            RP
          </span>
          <div>
            <h1 className="font-display text-4xl uppercase leading-none tracking-wide text-fg">Run of Play</h1>
            <p className="text-sm text-muted">Monte Carlo desk · ratings through {DATA_AS_OF}</p>
          </div>
        </div>
        <div className="flex rounded-md border border-line p-1">
          {(["nba", "nfl"] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => switchSport(key)}
              className={
                "h-10 min-w-14 rounded-sm px-3 font-display text-xl uppercase tracking-wide " +
                (sport === key ? "bg-accent text-accent-ink" : "text-muted")
              }
            >
              {key}
            </button>
          ))}
        </div>
      </header>

      <section className="mt-6 rounded-lg border border-line bg-surface p-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-end">
          <TeamSelect label="Home" value={homeId} sport={sport} onChange={setHomeId} />
          <button
            type="button"
            onClick={swap}
            className="h-12 rounded-md border border-line px-3 text-sm text-fg sm:mb-0"
            aria-label="Swap home and away"
          >
            Swap
          </button>
          <TeamSelect label="Away" value={awayId} sport={sport} onChange={setAwayId} />
        </div>
        {same ? <p className="mt-3 text-sm text-muted">Home and away have to be different clubs.</p> : null}

        <div className="mt-4 flex flex-wrap gap-2">
          {sport === "nba" ? (
            <>
              <Example label="Spurs vs Kings" onClick={() => loadExample("SAS", "SAC", "nba")} />
              <Example label="Lakers vs Celtics" onClick={() => loadExample("LAL", "BOS", "nba")} />
              <Example label="Nuggets vs Thunder" onClick={() => loadExample("DEN", "OKC", "nba")} />
            </>
          ) : (
            <>
              <Example label="49ers vs Chiefs" onClick={() => loadExample("SF", "KC", "nfl")} />
              <Example label="Bills vs Lions" onClick={() => loadExample("BUF", "DET", "nfl")} />
              <Example label="Eagles vs Cardinals" onClick={() => loadExample("PHI", "ARI", "nfl")} />
            </>
          )}
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <fieldset>
            <legend className="text-xs uppercase tracking-wide text-muted">Simulations</legend>
            <div className="mt-2 flex gap-2">
              {SIM_CHOICES.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setSims(n)}
                  className={
                    "h-11 flex-1 rounded-md border font-display text-xl tabular-nums " +
                    (sims === n ? "border-accent bg-accent text-accent-ink" : "border-line text-fg")
                  }
                >
                  {n.toLocaleString()}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset className="grid grid-cols-2 gap-3">
            <label className="block text-xs uppercase tracking-wide text-muted">
              Home spread
              <input
                inputMode="decimal"
                value={spreadText}
                placeholder="−6.5"
                onChange={(e) => setSpreadText(e.target.value)}
                className="mt-2 h-11 w-full rounded-md border border-line bg-bg px-3 text-base tabular-nums text-fg"
              />
            </label>
            <label className="block text-xs uppercase tracking-wide text-muted">
              Total
              <input
                inputMode="decimal"
                value={totalText}
                placeholder={sport === "nba" ? "224.5" : "45.5"}
                onChange={(e) => setTotalText(e.target.value)}
                className="mt-2 h-11 w-full rounded-md border border-line bg-bg px-3 text-base tabular-nums text-fg"
              />
            </label>
          </fieldset>
        </div>
        <p className="mt-3 text-sm text-muted">
          Spread is from the home side. −6.5 means home lays 6.5. Leave a line blank if you only want the score.
        </p>
        <label className="mt-3 flex min-h-11 items-center gap-3 text-sm text-fg">
          <input
            type="checkbox"
            checked={homeField}
            onChange={(e) => setHomeField(e.target.checked)}
            className="h-5 w-5 accent-accent"
          />
          Home field is on
          <span className="text-muted">{sport === "nba" ? "(about +3 points)" : "(about +2.4 points)"}</span>
        </label>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            disabled={!ready || running}
            onClick={() => run()}
            className="h-12 flex-1 rounded-md bg-accent font-display text-2xl uppercase tracking-wide text-accent-ink disabled:opacity-40"
          >
            {running ? "Running" : ready ? `Run ${sims.toLocaleString()}` : "Pick two teams"}
          </button>
          <button
            type="button"
            disabled={!ready || running || seed === null}
            onClick={() => seed !== null && run(seed)}
            className="h-12 rounded-md border border-line px-4 text-sm text-fg disabled:opacity-40"
          >
            Replay
          </button>
        </div>
      </section>

      {home && away ? (
        <section className="mt-4 grid gap-4 lg:grid-cols-2">
          <SideEditor sport={sport} title="Home ratings" side={home} onChange={setHome} />
          <SideEditor sport={sport} title="Away ratings" side={away} onChange={setAway} />
        </section>
      ) : (
        <section className="mt-4 rounded-lg border border-dashed border-line px-4 py-8">
          <h2 className="font-display text-3xl uppercase tracking-wide">Who’s playing?</h2>
          <p className="mt-2 max-w-xl text-sm text-muted">
            Choose a home team and an away team, then set any spread or total you want to stress-test. Nothing runs
            until you say so. Ratings are season-to-date priors — edit them if you have a better number.
          </p>
        </section>
      )}

      {error ? <p className="mt-4 text-sm text-fg">{error}</p> : null}

      {result ? <Results result={result} mounted={mounted} /> : null}
    </main>
  );
}

function Example({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="h-10 rounded-full border border-line px-3 text-sm text-fg">
      {label}
    </button>
  );
}

function TeamSelect({
  label,
  value,
  sport,
  onChange,
}: {
  label: string;
  value: string;
  sport: Sport;
  onChange: (id: string) => void;
}) {
  const groups = useMemo(() => {
    if (sport === "nba") {
      return [
        { name: "East", teams: NBA_TEAMS.filter((t) => t.conf === "East") },
        { name: "West", teams: NBA_TEAMS.filter((t) => t.conf === "West") },
      ];
    }
    const divs = ["East", "North", "South", "West"];
    return (["AFC", "NFC"] as const).flatMap((conf) =>
      divs.map((div) => ({
        name: `${conf} ${div}`,
        teams: NFL_TEAMS.filter((t) => t.conf === conf && t.div === div),
      })),
    );
  }, [sport]);

  return (
    <label className="block">
      <span className="text-xs uppercase tracking-wide text-muted">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-2 h-12 w-full rounded-md border border-line bg-bg px-3 font-display text-xl uppercase tracking-wide text-fg"
      >
        <option value="">Choose</option>
        {groups.map((g) => (
          <optgroup key={g.name} label={g.name}>
            {g.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {sport === "nba"
                  ? `${t.id} ${t.name} ${(t as NbaTeam).ortg - (t as NbaTeam).drtg >= 0 ? "+" : ""}${((t as NbaTeam).ortg - (t as NbaTeam).drtg).toFixed(1)}`
                  : `${t.id} ${t.name} ${(t as NflTeam).record}`}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

function SideEditor({
  sport,
  title,
  side,
  onChange,
}: {
  sport: Sport;
  title: string;
  side: SideInput;
  onChange: (next: SideInput) => void;
}) {
  function setRating(key: "ortg" | "drtg" | "pace" | "offEpa" | "defEpa", raw: string) {
    const v = Number(raw);
    if (!Number.isFinite(v)) return;
    onChange({ ...side, [key]: v });
  }

  function setPlayer(index: number, patch: Partial<PlayerInput>) {
    const players = side.players.map((p, i) => (i === index ? { ...p, ...patch } : p));
    onChange({ ...side, players });
  }

  return (
    <details className="rounded-lg border border-line bg-surface p-4">
      <summary className="cursor-pointer font-display text-2xl uppercase tracking-wide">{title}</summary>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {sport === "nba" ? (
          <>
            <Num label="Off /100" value={side.ortg} step={0.1} onChange={(v) => setRating("ortg", v)} />
            <Num label="Def /100" value={side.drtg} step={0.1} onChange={(v) => setRating("drtg", v)} />
            <Num label="Pace" value={side.pace} step={0.1} onChange={(v) => setRating("pace", v)} />
          </>
        ) : (
          <>
            <Num label="Off EPA" value={side.offEpa} step={0.01} onChange={(v) => setRating("offEpa", v)} />
            <Num label="Def EPA" value={side.defEpa} step={0.01} onChange={(v) => setRating("defEpa", v)} />
            <div className="flex items-end text-xs text-muted">Def EPA allowed. Negative is good.</div>
          </>
        )}
      </div>
      <ul className="mt-4 flex flex-col gap-3">
        {side.players.length === 0 ? (
          <li className="text-sm text-muted">No named priors. The whole night goes to the rest of the rotation.</li>
        ) : null}
        {side.players.map((p, i) => (
          <li key={`${p.pos}-${i}`} className="rounded-md border border-line bg-bg p-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={p.name}
                onChange={(e) => setPlayer(i, { name: e.target.value })}
                className="h-11 min-w-0 flex-1 rounded-sm border border-line bg-surface px-2 text-base text-fg"
                aria-label="Player name"
              />
              <span className="font-display text-lg text-muted">{p.pos}</span>
            </div>
            <div className="mt-2 flex gap-1">
              {(
                [
                  ["in", "Active"],
                  ["q", "50/50"],
                  ["out", "Out"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPlayer(i, { availability: key })}
                  className={
                    "h-10 flex-1 rounded-sm text-xs " +
                    (p.availability === key ? "bg-accent text-accent-ink" : "border border-line text-muted")
                  }
                >
                  {label}
                </button>
              ))}
            </div>
            {sport === "nba" ? (
              <div className="mt-2 grid grid-cols-3 gap-2">
                <Num label="PTS" value={p.ppg} step={0.1} onChange={(v) => setPlayer(i, { ppg: Number(v) })} />
                <Num label="REB" value={p.rpg} step={0.1} onChange={(v) => setPlayer(i, { rpg: Number(v) })} />
                <Num label="AST" value={p.apg} step={0.1} onChange={(v) => setPlayer(i, { apg: Number(v) })} />
              </div>
            ) : (
              <div className="mt-2 grid grid-cols-3 gap-2">
                <Num label="Pass yds" value={p.passYds} step={1} onChange={(v) => setPlayer(i, { passYds: Number(v) })} />
                <Num label="Rush yds" value={p.rushYds} step={1} onChange={(v) => setPlayer(i, { rushYds: Number(v) })} />
                <Num label="Rec yds" value={p.recYds} step={1} onChange={(v) => setPlayer(i, { recYds: Number(v) })} />
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted">
        Out removes their on/off from every sim. 50/50 flips a coin each game. Season ratings already include past
        absences, so only dock a new one.
      </p>
    </details>
  );
}

function Num({
  label,
  value,
  step,
  onChange,
}: {
  label: string;
  value: number;
  step: number;
  onChange: (raw: string) => void;
}) {
  const shown = Number.isFinite(value) ? String(Math.round(value * 1000) / 1000) : "";
  return (
    <label className="block text-xs uppercase tracking-wide text-muted">
      {label}
      <input
        key={`${label}-${shown}`}
        inputMode="decimal"
        step={step}
        defaultValue={shown}
        onBlur={(e) => {
          if (e.target.value.trim() === "") return;
          onChange(e.target.value);
        }}
        className="mt-1 h-11 w-full rounded-sm border border-line bg-bg px-2 text-base tabular-nums text-fg"
      />
    </label>
  );
}

function Results({ result, mounted }: { result: SimResult; mounted: boolean }) {
  const homePct = result.homeWins / result.n;
  const awayPct = result.awayWins / result.n;
  const dog = homePct < awayPct ? result.homeLabel : result.awayLabel;
  const dogPct = Math.min(homePct, awayPct);
  return (
    <section className="mt-4 flex flex-col gap-4">
      <div className="rounded-lg border border-line bg-surface p-4">
        <p className="text-xs uppercase tracking-wide text-muted">
          {result.n.toLocaleString()} games · seed {result.seed} · {result.ms} ms
        </p>
        <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted">Home</p>
            <p className="font-display text-5xl leading-none tabular-nums text-fg">{num(result.meanHome)}</p>
            <p className="mt-1 font-display text-2xl uppercase text-fg">{result.homeLabel}</p>
          </div>
          <p className="pb-6 font-display text-3xl text-muted">–</p>
          <div className="text-right">
            <p className="text-xs uppercase tracking-wide text-muted">Away</p>
            <p className="font-display text-5xl leading-none tabular-nums text-fg">{num(result.meanAway)}</p>
            <p className="mt-1 font-display text-2xl uppercase text-fg">{result.awayLabel}</p>
          </div>
        </div>
        <p className="mt-2 text-sm text-muted">
          Mean score. Median {Math.round(result.medianHome)}–{Math.round(result.medianAway)}. Home scores{" "}
          {Math.round(result.p10Home)}–{Math.round(result.p90Home)} in the middle 80%. Margin noise ±
          {num(result.marginSd, 1)}.
        </p>
        <div className="mt-4 flex h-12 overflow-hidden rounded-md">
          <div className="flex items-center justify-center bg-accent text-accent-ink" style={{ width: `${Math.max(homePct * 100, 8)}%` }}>
            <span className="font-display text-2xl tabular-nums">{pct(result.homeWins, result.n)}</span>
          </div>
          <div className="flex flex-1 items-center justify-center bg-surface-2 text-fg">
            <span className="font-display text-2xl tabular-nums">{pct(result.awayWins, result.n)}</span>
          </div>
        </div>
        <p className="mt-2 text-sm text-muted">
          {result.ties > 0 ? `${pct(result.ties, result.n)} ties. ` : ""}
          {dogPct > 0.08 && dogPct < 0.45
            ? `${dog} still wins about 1 in ${Math.max(2, Math.round(1 / dogPct))}. The favorite is real. So is the tail.`
            : dogPct <= 0.08
              ? `${dog} is a long shot here, but it is not zero.`
              : "This is close to a coin flip once you include home field."}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Chip
          k="Home cover"
          v={result.spread === null ? "No line" : pct(result.homeCover, result.n)}
          d={result.spread === null ? "Add a spread" : `${result.spread > 0 ? "+" : ""}${result.spread}`}
        />
        <Chip
          k="Over"
          v={result.totalLine === null ? "No line" : pct(result.over, result.n)}
          d={
            result.totalLine === null
              ? "Add a total"
              : `Under ${pct(result.under, result.n)}${result.totalPush ? ` · push ${pct(result.totalPush, result.n)}` : ""}`
          }
        />
        <Chip k="Away win" v={pct(result.awayWins, result.n)} d={result.spreadPush ? `Spread pushes ${pct(result.spreadPush, result.n)}` : "Regulation plus overtime"} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Home margin" hint="Positive means the home side won by that many">
          {mounted ? <MarginChart data={result.marginHist} /> : <div className="h-48" />}
        </ChartCard>
        <ChartCard title="Total points" hint={result.totalLine === null ? "No total marked" : `Line ${result.totalLine}`}>
          {mounted ? <TotalChart data={result.totalHist} line={result.totalLine} /> : <div className="h-48" />}
        </ChartCard>
      </div>

      <div className="rounded-lg border border-line bg-surface p-4">
        <h2 className="font-display text-2xl uppercase tracking-wide">How the games landed</h2>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {result.buckets.map((b) => (
            <li key={b.label} className="flex items-center justify-between gap-3 text-sm">
              <span className="text-fg">{b.label}</span>
              <span className="tabular-nums text-muted">
                {pct(b.count, result.n)} · {b.count.toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <PlayerCard title={result.homeLabel} rows={result.homePlayers} />
        <PlayerCard title={result.awayLabel} rows={result.awayPlayers} />
      </div>

      {result.sampleQuarters.length > 0 ? (
        <div className="rounded-lg border border-line bg-surface p-4">
          <h2 className="font-display text-2xl uppercase tracking-wide">One draw from this seed</h2>
          <p className="mt-1 text-sm text-muted">
            {result.sport === "nba" ? "Running score by quarter." : "Running score after each drive."}
          </p>
          <div className="mt-3 flex gap-3 overflow-x-auto pb-1">
            {result.sampleQuarters.map((q) => (
              <div key={q.q} className="min-w-16">
                <p className="text-xs text-muted">{q.q}</p>
                <p className="font-display text-2xl tabular-nums text-fg">
                  {q.home}–{q.away}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <p className="text-xs leading-relaxed text-muted">
        NBA games are possession chains: turnover, free throws, two, three, and the offensive rebound that keeps the
        trip alive. Points per possession are the matchup of offensive rating and the opponent’s defensive rating,
        divided by the league average. NFL games are about eleven drives, with touchdowns, field goals, and empty
        trips tuned to opponent-adjusted EPA. Player yards start from attempts, carries, and targets, then a rate against the opponent's EPA allowed. A role name is not a prop, and a draw share is not a calibrated 70%. Both are Monte Carlo, so a bad favorite can lose. Not a
        betting advice service — a distribution you can argue with.
      </p>
    </section>
  );
}

function Chip({ k, v, d }: { k: string; v: string; d: string }) {
  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <p className="text-xs uppercase tracking-wide text-muted">{k}</p>
      <p className="font-display text-4xl tabular-nums text-fg">{v}</p>
      <p className="text-sm text-muted">{d}</p>
    </div>
  );
}

function ChartCard({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <h2 className="font-display text-2xl uppercase tracking-wide">{title}</h2>
      <p className="text-sm text-muted">{hint}</p>
      <div className="mt-3 h-48">{children}</div>
    </div>
  );
}

function MarginChart({ data }: { data: HistBin[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 0, left: -24, bottom: 0 }}>
        <XAxis dataKey="bucket" tick={{ fill: "var(--color-muted)", fontSize: 11 }} interval={3} axisLine={false} tickLine={false} />
        <YAxis tick={{ fill: "var(--color-muted)", fontSize: 11 }} axisLine={false} tickLine={false} width={36} />
        <Tooltip
          cursor={{ fill: "var(--color-surface-2)" }}
          contentStyle={{ background: "var(--color-bg)", border: "1px solid var(--color-line)", borderRadius: 8, color: "var(--color-fg)" }}
        />
        <ReferenceLine x="0" stroke="var(--color-muted)" />
        <Bar dataKey="games" radius={[2, 2, 0, 0]}>
          {data.map((d) => (
            <Cell key={d.bucket} fill={d.start >= 0 ? "var(--color-accent)" : "var(--color-muted)"} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function TotalChart({ data, line }: { data: HistBin[]; line: number | null }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
        <XAxis dataKey="bucket" tick={{ fill: "var(--color-muted)", fontSize: 11 }} interval={3} axisLine={false} tickLine={false} />
        <YAxis tick={{ fill: "var(--color-muted)", fontSize: 11 }} axisLine={false} tickLine={false} width={36} />
        <Tooltip
          cursor={{ fill: "var(--color-surface-2)" }}
          contentStyle={{ background: "var(--color-bg)", border: "1px solid var(--color-line)", borderRadius: 8, color: "var(--color-fg)" }}
        />
        {line !== null ? <ReferenceLine x={nearestBucket(data, line)} stroke="var(--color-accent)" /> : null}
        <Bar dataKey="games" fill="var(--color-fg)" radius={[2, 2, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

function nearestBucket(data: HistBin[], line: number): string {
  let best = data[0]?.bucket ?? "";
  let bestDist = Infinity;
  for (const d of data) {
    const dist = Math.abs(d.start - line);
    if (dist < bestDist) {
      bestDist = dist;
      best = d.bucket;
    }
  }
  return best;
}

function PlayerCard({ title, rows }: { title: string; rows: PlayerProjection[] }) {
  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <h2 className="font-display text-2xl uppercase tracking-wide">{title}</h2>
      <ul className="mt-3 flex flex-col gap-3">
        {rows.map((row) => (
          <li key={row.name} className="border-t border-line pt-3 first:border-t-0 first:pt-0">
            <p className="text-sm text-fg">
              {row.name} <span className="text-muted">{row.pos}</span>
            </p>
            {row.note ? <p className="mt-1 text-xs text-muted">{row.note}</p> : null}
            <div className="mt-1 grid grid-cols-3 gap-2">
              {row.stats.map((s) => (
                <div key={s.label}>
                  <p className="text-xs uppercase tracking-wide text-muted">{s.label}</p>
                  <p className="font-display text-3xl tabular-nums leading-none text-fg">{num(s.mean)}</p>
                  <p className="text-xs tabular-nums text-muted">
                    {num(s.p10, 0)}–{num(s.p90, 0)}
                  </p>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
