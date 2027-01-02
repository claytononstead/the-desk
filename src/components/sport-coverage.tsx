import { useEffect, useMemo, useState } from "react";
import { loadSportDiscovery } from "@/lib/poly/server";
import {
  discoveryCounts,
  filterSportDiscovery,
  groupSportDiscovery,
  SPORT_READINESS,
  type DiscoveryCategory,
  type DiscoveryFilter,
  type DiscoveryGroup,
  type DiscoveredSport,
} from "@/lib/poly/sports";

const CATEGORY_LABEL: Record<DiscoveryCategory, string> = {
  active: "Active · recommendations",
  limited: "Limited model",
  research: "Research only",
  "not-modeled": "Not modeled",
  unmapped: "Unmapped",
};

const CATEGORY_BADGE: Record<DiscoveryCategory, string> = {
  active: "border-ada/30 bg-ada/10 text-ada",
  limited: "border-enzo/30 bg-enzo/10 text-enzo",
  research: "border-line text-muted",
  "not-modeled": "border-line text-muted",
  unmapped: "border-line text-muted",
};

const FILTER_OPTIONS: { value: DiscoveryFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "limited", label: "Limited" },
  { value: "research", label: "Research only" },
  { value: "not-modeled", label: "Not modeled" },
  { value: "unmapped", label: "Unmapped" },
];

const COLLAPSIBLE_CATEGORIES: Exclude<DiscoveryCategory, "active">[] = [
  "limited",
  "research",
  "not-modeled",
  "unmapped",
];

export function SportCoverage() {
  const [sports, setSports] = useState<DiscoveredSport[]>([]);
  const [note, setNote] = useState("Checking available sports and leagues…");
  const [fetchedAt, setFetchedAt] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<DiscoveryFilter>("all");
  const [expanded, setExpanded] = useState<Partial<Record<Exclude<DiscoveryCategory, "active">, boolean>>>({});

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

  const counts = useMemo(() => discoveryCounts(sports), [sports]);
  const matches = useMemo(() => filterSportDiscovery(sports, query, filter), [sports, query, filter]);
  const groups = useMemo(() => groupSportDiscovery(matches), [matches]);
  const activeGroups = groups.filter((group) => group.category === "active");
  const groupsFor = (category: DiscoveryCategory) => groups.filter((group) => group.category === category);

  return (
    <section className="mt-4 rounded-xl border border-line bg-surface p-4 shadow-lg shadow-black/10 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-enzo">Model availability</p>
          <h2 className="mt-1 text-base font-semibold tracking-tight text-ink">Sport & league coverage</h2>
        </div>
        <span className="text-[11px] text-muted">{sports.length ? `${sports.length} catalog entries` : "Discovery"}</span>
      </div>
      <p className="mt-2 text-sm text-muted">{note}</p>
      <p className="mt-1 text-xs text-muted">Live betting is disabled: the current scheduled worker is not a persistent score-and-order-book stream. Live prices must pass separate freshness and spread checks before this can change.</p>
      {sports.length ? (
        <>
          <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Filter catalog by model status">
            {FILTER_OPTIONS.map((option) => {
              const count = option.value === "all" ? sports.length : counts[option.value];
              const selected = filter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setFilter(option.value)}
                  aria-pressed={selected}
                  className={`rounded-md border px-2.5 py-1.5 text-xs transition-colors ${selected ? "border-enzo/50 bg-enzo/10 text-ink" : "border-line text-muted hover:text-ink"}`}
                >
                  {option.label} <span className="ml-1 font-mono tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>
          <label htmlFor="sport-coverage-search" className="sr-only">Search all sports and leagues</label>
          <input
            id="sport-coverage-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search sport, league, or code"
            className="mt-3 h-9 w-full rounded-md border border-line bg-bg px-3 text-sm text-ink placeholder:text-muted focus:border-enzo focus:outline-none sm:max-w-md"
          />
          <p className="mt-1 text-[11px] text-muted" aria-live="polite">
            {query || filter !== "all" ? `${matches.length} matching catalog ${matches.length === 1 ? "entry" : "entries"}` : "Counts show the full discovery catalog."}
          </p>

          {(filter === "all" || filter === "active") && (
            <section className="mt-4 rounded-lg border border-ada/30 bg-ada/5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-ink">Recommendation-enabled sports</h3>
                <span className="rounded-full border border-ada/30 px-2 py-0.5 font-mono text-[10px] text-ada">{counts.active} active</span>
              </div>
              <p className="mt-1 text-[11px] text-muted">Only existing active models are eligible to recommend bets; all current pricing, injury, and paper-only safeguards still apply.</p>
              {activeGroups.length ? (
                <div className="mt-3 grid gap-2 md:grid-cols-2">
                  {activeGroups.map((group) => <DiscoveryGroupCard key={group.modelSport ?? group.label} group={group} />)}
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted">No active-model entries match this search.</p>
              )}
            </section>
          )}

          <div className="mt-3 space-y-2">
            {COLLAPSIBLE_CATEGORIES.map((category) => {
              if (filter !== "all" && filter !== category) return null;
              const categoryGroups = groupsFor(category);
              const matchingCount = categoryGroups.reduce((sum, group) => sum + group.entries.length, 0);
              if (query.trim() && matchingCount === 0) return null;
              if (!query.trim() && filter === "all" && matchingCount === 0) return null;
              const autoOpen = Boolean(query.trim()) || filter === category;
              const isOpen = expanded[category] ?? autoOpen;
              const sectionId = `sport-coverage-${category}`;
              return (
                <section key={category} className="overflow-hidden rounded-lg border border-line">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={sectionId}
                    onClick={() => setExpanded((current) => ({ ...current, [category]: !isOpen }))}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-bg/40"
                  >
                    <span className="flex items-center gap-2">
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wide ${CATEGORY_BADGE[category]}`}>{CATEGORY_LABEL[category]}</span>
                      <span className="font-mono text-[10px] text-muted">{counts[category]} total{query || filter !== "all" ? ` · ${matchingCount} shown` : ""}</span>
                    </span>
                    <span className="text-xs text-muted">{isOpen ? "Hide" : "Show"}</span>
                  </button>
                  <div id={sectionId} hidden={!isOpen} className={isOpen ? "border-t border-line p-2" : undefined}>
                    {isOpen ? (
                      categoryGroups.length ? (
                        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                          {categoryGroups.map((group) => <DiscoveryGroupCard key={group.modelSport ?? group.label} group={group} />)}
                        </div>
                      ) : (
                        <p className="px-2 py-1 text-xs text-muted">No entries match the current filters.</p>
                      )
                    ) : null}
                  </div>
                </section>
              );
            })}
          </div>
          {matches.length === 0 ? <p className="mt-3 text-xs text-muted">No catalog entries match your search and status filter.</p> : null}
        </>
      ) : null}
      {fetchedAt ? <p className="mt-2 text-[10px] text-muted">Updated {new Date(fetchedAt).toLocaleString()}</p> : null}
    </section>
  );
}

function DiscoveryGroupCard({ group }: { group: DiscoveryGroup }) {
  const model = group.modelSport ? SPORT_READINESS.find((row) => row.id === group.modelSport) : null;
  return (
    <article className="rounded-md border border-line bg-bg/50 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-medium text-ink">{group.label}</h4>
        <span className={`rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wide ${CATEGORY_BADGE[group.category]}`}>{CATEGORY_LABEL[group.category]}</span>
      </div>
      {model ? <p className="mt-1 text-[11px] text-muted">{model.model}</p> : null}
      {!group.entries.every((entry) => entry.recommendationEnabled) ? (
        <p className="mt-1 text-[11px] text-muted">Discovery only — no automatic bet recommendations.</p>
      ) : null}
      <ul className="mt-2 space-y-1.5">
        {group.entries.map((entry) => (
          <li key={entry.slug} className="rounded border border-line/70 px-2 py-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="text-xs font-medium text-ink">{entry.label}</span>
              <code className="text-[10px] text-muted">{entry.slug}</code>
            </div>
            {entry.leagues.length ? <p className="mt-1 text-[10px] text-muted">{entry.leagues.map((league) => league.label).join(" · ")}</p> : null}
          </li>
        ))}
      </ul>
    </article>
  );
}
