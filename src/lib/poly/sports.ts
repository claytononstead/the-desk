export type ModelSport = "nba" | "nfl" | "nhl" | "cbb" | "tennis" | "mlb" | "soccer" | "ufc" | "esports";

export type SportReadiness = {
  id: ModelSport;
  label: string;
  mode: "recommendations" | "limited" | "research" | "disabled";
  model: string;
  requiredEvidence: string[];
  reason: string;
};

export const SPORT_READINESS: SportReadiness[] = [
  { id: "nba", label: "NBA", mode: "recommendations", model: "NBA team simulation; separate player-prop screening model", requiredEvidence: ["fresh roster/injury feed", "current two-sided quote", "calibration and settled tracking"], reason: "Existing pregame model; props remain screening-only until independently graded." },
  { id: "nfl", label: "NFL", mode: "recommendations", model: "NFL team simulation; named-player historical-log prop screening", requiredEvidence: ["fresh roster/injury feed", "current two-sided quote", "calibration and settled tracking"], reason: "Existing pregame model; player props are not yet calibrated or fully tracked." },
  { id: "nhl", label: "NHL", mode: "limited", model: "Team goals-rate model with goalie/injury verification gate", requiredEvidence: ["confirmed starting goalie", "fresh team rates", "two-sided quote", "settled validation"], reason: "Limited model; no pick when goalie or team-rate evidence is incomplete." },
  { id: "cbb", label: "College basketball", mode: "research", model: "Record-based baseline", requiredEvidence: ["independent efficiency ratings", "roster/availability data", "walk-forward validation"], reason: "Research-only until the model is upgraded and validated." },
  { id: "tennis", label: "Tennis", mode: "limited", model: "Surface-specific serve/return model", requiredEvidence: ["sufficient point-level charting", "surface match history", "current player status", "settled validation"], reason: "Only charting-backed matches qualify; thin lower-tour data stays pass-only." },
  { id: "mlb", label: "MLB", mode: "disabled", model: "Not implemented", requiredEvidence: ["pitcher and lineup data", "park/weather context", "bullpen workload", "team/player models", "settled validation"], reason: "Market discovery only. No MLB predictions are generated." },
  { id: "soccer", label: "Soccer", mode: "disabled", model: "Not implemented", requiredEvidence: ["league-specific team ratings", "confirmed lineups", "injury/suspension data", "xG and shot data", "settled validation"], reason: "Market discovery only. No soccer predictions are generated." },
  { id: "ufc", label: "UFC / MMA", mode: "disabled", model: "Not implemented", requiredEvidence: ["fighter-level stats", "weight-cut/camp status", "fight-specific matchup model", "settled validation"], reason: "Market discovery only. No MMA predictions are generated." },
  { id: "esports", label: "Esports", mode: "disabled", model: "Not implemented", requiredEvidence: ["game-specific player/team data", "roster and patch context", "map/mode markets", "liquidity and settled validation"], reason: "Market discovery only. No esports predictions are generated." },
];

export type DiscoveredSport = {
  slug: string;
  label: string;
  leagues: { slug: string; label: string }[];
  readiness: SportReadiness["mode"] | "unmapped";
  modelSport: ModelSport | null;
  recommendationEnabled: boolean;
};

export type DiscoveryCategory = "active" | "limited" | "research" | "not-modeled" | "unmapped";
export type DiscoveryFilter = "all" | DiscoveryCategory;
export type DiscoveryCounts = Record<DiscoveryCategory, number>;
export type DiscoveryGroup = {
  category: DiscoveryCategory;
  modelSport: ModelSport | null;
  label: string;
  entries: DiscoveredSport[];
};

type Json = Record<string, unknown>;

function asRows(value: unknown): Json[] {
  if (Array.isArray(value)) return value.filter((item): item is Json => !!item && typeof item === "object");
  if (value && typeof value === "object") {
    const obj = value as Json;
    for (const key of ["sports", "data", "results"]) {
      if (Array.isArray(obj[key])) return (obj[key] as unknown[]).filter((item): item is Json => !!item && typeof item === "object");
    }
  }
  return [];
}

function slugOf(value: unknown): string {
  return String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function labelOf(row: Json): string {
  return String(row.sport ?? row.name ?? row.label ?? row.title ?? row.slug ?? "Unknown sport").trim();
}

function sportMatch(label: string, slug: string): ModelSport | null {
  const key = (label + " " + slug).toLowerCase();
  if (/\bnba\b|basketball.*nba/.test(key)) return "nba";
  if (/\bnfl\b|football.*nfl/.test(key)) return "nfl";
  if (/\bnhl\b|ice hockey/.test(key)) return "nhl";
  if (/ncaa.*basketball|college basketball|\bcbb\b/.test(key)) return "cbb";
  if (/tennis|atp|wta|itf/.test(key)) return "tennis";
  if (/\bmlb\b|baseball/.test(key)) return "mlb";
  if (/soccer|football.*(premier|liga|uefa|mls)/.test(key)) return "soccer";
  if (/ufc|mma|mixed martial/.test(key)) return "ufc";
  if (/esport|counter strike|\bcs2\b|league of legends|valorant/.test(key)) return "esports";
  return null;
}

function extractLeagues(row: Json): { slug: string; label: string }[] {
  const values = [row.tags, row.leagues, row.competitions].flatMap((v) => Array.isArray(v) ? v : []);
  const seen = new Set<string>();
  return values.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const item = value as Json;
    const label = String(item.label ?? item.name ?? item.title ?? "").trim();
    const slug = slugOf(item.slug ?? item.label ?? item.name);
    if (!label || !slug || seen.has(slug)) return [];
    seen.add(slug);
    return [{ slug, label }];
  });
}

export function discoveryCategory(sport: DiscoveredSport): DiscoveryCategory {
  if (sport.recommendationEnabled) return "active";
  switch (sport.readiness) {
    case "recommendations": return "not-modeled";
    case "limited": return "limited";
    case "research": return "research";
    case "disabled": return "not-modeled";
    case "unmapped": return "unmapped";
  }
}

export function discoveryCounts(sports: DiscoveredSport[]): DiscoveryCounts {
  const counts: DiscoveryCounts = {
    active: 0,
    limited: 0,
    research: 0,
    "not-modeled": 0,
    unmapped: 0,
  };
  for (const sport of sports) counts[discoveryCategory(sport)] += 1;
  return counts;
}

export function filterSportDiscovery(
  sports: DiscoveredSport[],
  query: string,
  category: DiscoveryFilter = "all",
): DiscoveredSport[] {
  const needle = query.trim().toLowerCase();
  const readiness = new Map(SPORT_READINESS.map((row) => [row.id, row]));
  return sports.filter((sport) => {
    if (category !== "all" && discoveryCategory(sport) !== category) return false;
    if (!needle) return true;
    const fields = [
      sport.slug,
      sport.label,
      sport.modelSport ? readiness.get(sport.modelSport)?.label ?? "" : "",
      ...sport.leagues.flatMap((league) => [league.slug, league.label]),
    ];
    return fields.some((field) => field.toLowerCase().includes(needle));
  });
}

export function groupSportDiscovery(sports: DiscoveredSport[]): DiscoveryGroup[] {
  const grouped = new Map<DiscoveryCategory, Map<ModelSport | null, DiscoveredSport[]>>();
  for (const sport of sports) {
    const category = discoveryCategory(sport);
    const byModel = grouped.get(category) ?? new Map<ModelSport | null, DiscoveredSport[]>();
    const entries = byModel.get(sport.modelSport) ?? [];
    entries.push(sport);
    byModel.set(sport.modelSport, entries);
    grouped.set(category, byModel);
  }

  const modelOrder = new Map(SPORT_READINESS.map((row, index) => [row.id, index]));
  const categoryOrder: DiscoveryCategory[] = ["active", "limited", "research", "not-modeled", "unmapped"];
  return categoryOrder.flatMap((category) => {
    const byModel = grouped.get(category);
    if (!byModel) return [];
    return [...byModel.entries()]
      .sort(([left], [right]) => {
        if (left === null) return right === null ? 0 : 1;
        if (right === null) return -1;
        return (modelOrder.get(left) ?? 0) - (modelOrder.get(right) ?? 0);
      })
      .map(([modelSport, entries]) => ({
        category,
        modelSport,
        label: modelSport
          ? SPORT_READINESS.find((row) => row.id === modelSport)?.label ?? modelSport
          : "Unmapped catalog",
        entries,
      }));
  });
}

export function parseSportsDiscovery(payload: unknown): DiscoveredSport[] {
  const readiness = new Map(SPORT_READINESS.map((item) => [item.id, item]));
  const seen = new Set<string>();
  return asRows(payload).flatMap((row) => {
    const label = labelOf(row);
    const slug = slugOf(row.slug ?? row.sport ?? row.name ?? label);
    if (!slug || seen.has(slug)) return [];
    seen.add(slug);
    const modelSport = sportMatch(label, slug);
    const model = modelSport ? readiness.get(modelSport) : undefined;
    const readinessState: DiscoveredSport["readiness"] = model?.mode ?? "unmapped";
    return [{
      slug,
      label,
      leagues: extractLeagues(row),
      readiness: readinessState,
      modelSport,
      recommendationEnabled: model?.mode === "recommendations",
    }];
  }).sort((a, b) => a.label.localeCompare(b.label));
}

export async function discoverPolymarketSports(fetcher: typeof fetch = fetch): Promise<{ fetchedAt: string; source: string; sports: DiscoveredSport[]; note: string }> {
  const response = await fetcher("https://gamma-api.polymarket.com/sports", {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`Polymarket sport discovery failed (${response.status}).`);
  const sports = parseSportsDiscovery(await response.json());
  if (!sports.length) throw new Error("Polymarket returned no parseable sport metadata; discovery is unavailable.");
  return {
    fetchedAt: new Date().toISOString(),
    source: "Polymarket Gamma /sports",
    sports,
    note: "Discovery only: a listed sport is not automatically model-supported or eligible for recommendations.",
  };
}
