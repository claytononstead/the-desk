import { CollegeBoard } from "@/components/college-board";
import { SlateBoard } from "@/components/slate-board";
import { TennisBoard } from "@/components/tennis-board";

export type DeskSport = "nba" | "nfl" | "nhl" | "cbb" | "tennis";

export function SportDesk({ sport, mode }: { sport: DeskSport; mode: "analytics" | "parlays" }) {
  return (
    <section className="mt-4">
      <h2 className="font-mono text-xs uppercase tracking-widest text-ink">{mode === "parlays" ? "Parlays" : "Analytics"}</h2>
      <p className="mt-1 text-sm text-muted">
        {mode === "parlays"
          ? "Fewer legs. Same-game legs are linked, not multiplied. A price that already has the chance is not a leg."
          : "One book, DraftKings via ESPN. A blank price is not a bet. The win percent on a card is the sim, not a second market."}
      </p>
      {mode === "analytics" ? (
        <p className="mt-3 flex flex-wrap gap-2 font-mono text-[11px] uppercase tracking-widest">
          <span className="rounded bg-enzo/15 px-2 py-1 text-enzo">Plus EV</span>
          <span className="rounded bg-rocco/15 px-2 py-1 text-rocco">Minus</span>
          <span className="rounded bg-ada/15 px-2 py-1 text-ada">Warning</span>
        </p>
      ) : null}
      {sport === "cbb" && mode === "parlays" ? <p className="mt-3 text-sm text-ink">College parlays are not on this feed.</p> : null}
      {sport === "tennis" ? (
        <p className="mt-3 text-sm text-ink">Tennis parlays, set winners, and totals stay off until match winners are graded.</p>
      ) : null}
      {sport === "cbb" && mode === "analytics" ? <CollegeBoard /> : null}
      {sport === "tennis" && mode === "analytics" ? <TennisBoard /> : null}
      {sport !== "cbb" && sport !== "tennis" ? <SlateBoard sport={sport} mode={mode} /> : null}
    </section>
  );
}
