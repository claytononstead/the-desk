import { useEffect, useState } from "react";
import { DeskReview } from "@/components/desk-review";
import { Performance } from "@/components/performance";
import { PolyDesk } from "@/components/poly-desk";
import { PropBoard } from "@/components/prop-board";
import { SportDesk, type DeskSport } from "@/components/sport-desk";
import { TennisBoard } from "@/components/tennis-board";
import { DeskPersist } from "@/components/desk-persist";
import { WorkerUptime } from "@/components/worker-uptime";
import { loadPulse, type Pulse } from "@/lib/worker/server";
import { SportCoverage } from "@/components/sport-coverage";

const SPORTS: { id: DeskSport; label: string }[] = [
  { id: "nba", label: "NBA" },
  { id: "nfl", label: "NFL" },
  { id: "nhl", label: "NHL" },
  { id: "cbb", label: "College basketball" },
  { id: "tennis", label: "Tennis" },
];

const TABS = [
  { id: "picks", label: "Picks" },
  { id: "analytics", label: "Analytics" },
  { id: "parlays", label: "Parlays" },
  { id: "performance", label: "Performance" },
] as const;

type Tab = (typeof TABS)[number]["id"];

function PulseLine() {
  const [pulse, setPulse] = useState<Pulse | null>(null);
  useEffect(() => {
    let stop = false;
    const read = () => {
      void loadPulse()
        .then((row) => {
          if (!stop) setPulse(row);
        })
        .catch(() => {
          if (!stop) setPulse(null);
        });
    };
    read();
    const timer = window.setInterval(read, 10000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, []);
  const text = !pulse
    ? "Pulse not checked yet."
    : pulse.alive
      ? `Pulse alive · ${pulse.beats} beats · ${pulse.note}`
      : pulse.note;
  return <p className="mt-3 font-mono text-[11px] text-muted">{text}</p>;
}

export function BettingDesk() {
  const [sport, setSport] = useState<DeskSport>("nba");
  const [tab, setTab] = useState<Tab>("picks");
  const [bankroll, setBankroll] = useState(100);

  useEffect(() => {
    const saved = Number(localStorage.getItem("desk-bankroll"));
    if (saved > 0) setBankroll(saved);
  }, []);

  return (
    <main className="mx-auto w-full max-w-[1440px] px-4 pb-16 sm:px-6 lg:px-8">
      <DeskPersist />
      <header className="sticky top-0 z-20 -mx-4 border-b border-line bg-bg/95 px-4 py-4 shadow-lg shadow-black/20 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="flex items-center justify-between gap-3">
          <div><p className="font-mono text-[11px] uppercase tracking-[0.22em] text-enzo">The Desk</p><p className="mt-1 text-lg font-semibold tracking-tight text-ink">Sports intelligence</p></div>
          <label className="sr-only" htmlFor="sport">
            Sport
          </label>
          <select
            id="sport"
            value={sport}
            onChange={(event) => setSport(event.target.value as DeskSport)}
            className="h-10 rounded-lg border border-line bg-surface px-2 font-mono text-sm text-ink"
          >
            {SPORTS.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </div>
        <nav className="mt-4 grid grid-cols-4 gap-2 sm:max-w-2xl">
          {TABS.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => setTab(row.id)}
              className={`h-11 rounded-lg text-sm font-medium transition-colors ${tab === row.id ? "bg-enzo text-bg shadow-sm" : "border border-line bg-surface text-muted hover:text-ink"}`}
            >
              {row.label}
            </button>
          ))}
        </nav>
      </header>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line/70 bg-surface/60 px-3 py-2"><PulseLine /><span className="font-mono text-[10px] uppercase tracking-wider text-muted">Paper trading · No orders placed</span></div>
      <SportCoverage />
      <WorkerUptime />
      {tab === "picks" ? (
        <>
          <p className="mt-5 text-sm text-muted">One probability per card. One bet per game. A missing price is not a bet.</p>
          <DeskReview sport={sport} />
          {sport === "nba" ? <PropBoard /> : null}
          {sport === "tennis" ? <TennisBoard /> : <PolyDesk sport={sport} bankroll={bankroll} />}
        </>
      ) : null}
      {tab === "analytics" || tab === "parlays" ? (
        <>
          {tab === "analytics" ? (
            <label className="mt-4 block text-xs text-muted" htmlFor="bankroll">
              Bankroll, for the stake cap only
              <input
                id="bankroll"
                inputMode="decimal"
                value={bankroll}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  const safe = Number.isFinite(next) && next > 0 ? next : 0;
                  setBankroll(safe);
                  if (safe > 0) localStorage.setItem("desk-bankroll", String(safe));
                }}
                className="mt-1 h-11 w-full rounded-lg border border-line bg-surface px-3 text-base text-ink"
              />
            </label>
          ) : null}
          <SportDesk sport={sport} mode={tab === "parlays" ? "parlays" : "analytics"} />
        </>
      ) : null}
      {tab === "performance" ? <Performance /> : null}
    </main>
  );
}