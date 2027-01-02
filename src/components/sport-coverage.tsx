import { useEffect, useState } from "react";
import { loadSportDiscovery } from "@/lib/poly/server";
import type { DiscoveredSport } from "@/lib/poly/sports";

const MODE_LABEL: Record<DiscoveredSport["readiness"], string> = {
  recommendations: "Model active",
  limited: "Limited model",
  research: "Research only",
  disabled: "Not modeled",
  unmapped: "Unmapped",
};

export function SportCoverage() {
  const [sports, setSports] = useState<DiscoveredSport[]>([]);
  const [note, setNote] = useState("Checking available sports and leagues…");
  const [fetchedAt, setFetchedAt] = useState("");

  useEffect(() => {
    let stop = false;
    void loadSportDiscovery()
      .then((result) => {
        if (stop) return;
        setSports(result.sports);
        setFetchedAt(result.fetchedAt);
        setNote(result.note);
      })
      .catch((error: unknown) => {
        if (!stop) setNote(error instanceof Error ? error.message : "Sport discovery is unavailable.");
      });
    return () => { stop = true; };
  }, []);

  return (
    <section className="mt-4 rounded-xl border border-line bg-surface p-5 shadow-lg shadow-black/10">
      <div className="flex items-center justify-between gap-3">
        <div><p className="font-mono text-[10px] uppercase tracking-[0.2em] text-enzo">Model availability</p><h2 className="mt-1 text-base font-semibold tracking-tight text-ink">Sport & league coverage</h2></div>
        <span className="text-[11px] text-muted">{sports.length ? `${sports.length} sports found` : "Discovery"}</span>
      </div>
      <p className="mt-2 text-sm text-muted">{note}</p>
      <p className="mt-1 text-xs text-muted">Live betting is disabled: the current scheduled worker is not a persistent score-and-order-book stream. Live prices must pass separate freshness and spread checks before this can change.</p>
      {sports.length ? (
        <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {sports.map((sport) => (
            <article key={sport.slug} className="rounded-lg border border-line bg-bg/50 px-3 py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium text-ink">{sport.label}</p>
                <span className="text-[10px] uppercase tracking-wide text-muted">{MODE_LABEL[sport.readiness]}</span>
              </div>
              {sport.leagues.length ? (
                <p className="mt-1 text-xs text-muted">{sport.leagues.map((league) => league.label).join(" · ")}</p>
              ) : null}
              {!sport.recommendationEnabled ? (
                <p className="mt-1 text-[11px] text-muted">Discovery only — no automatic bet recommendations.</p>
              ) : null}
            </article>
          ))}
        </div>
      ) : null}
      {fetchedAt ? <p className="mt-2 text-[10px] text-muted">Updated {new Date(fetchedAt).toLocaleString()}</p> : null}
    </section>
  );
}
