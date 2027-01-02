type Json = Record<string, unknown>;

export type ItfMatch = {
  date: number;
  surface: string;
  winner: string;
  loser: string;
};

export type ItfPlayerForm = {
  played: number;
  wins: number;
  restDays: number | null;
  opponentWinRate: number | null;
  line: string;
};

const byPlayer = new Map<string, ItfMatch[]>();
let loaded = false;
let loading: Promise<void> | null = null;

function norm(name: string): string {
  return name.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase().replace(/[^a-z\\s]/g, " ").replace(/\\s+/g, " ").trim();
}

function surfaceName(value: unknown): string {
  const text = String(value ?? "").toLowerCase();
  if (text.startsWith("hard")) return "Hard";
  if (text.startsWith("clay")) return "Clay";
  if (text.startsWith("grass")) return "Grass";
  return "";
}

export function parseMenItfResults(payload: Json, since = Date.parse("2026-11-15T00:00:00Z")): ItfMatch[] {
  const items = Array.isArray(payload.items) ? payload.items as Json[] : [];
  const parsed: ItfMatch[] = [];
  for (const item of items) {
    if (String(item.tour ?? "").toUpperCase() !== "ATP") continue;
    const date = Date.parse(String(item.match_date ?? item.date ?? ""));
    const surface = surfaceName(item.surface);
    const winner = String((item.winner as Json | undefined)?.name ?? "");
    const loser = String((item.loser as Json | undefined)?.name ?? "");
    if (!Number.isFinite(date) || date < since || !surface || !winner || !loser) continue;
    parsed.push({ date, surface, winner, loser });
  }
  return parsed;
}

export async function loadMenItfHistory(): Promise<void> {
  if (loaded) return;
  if (!process.env.CITO_API_KEY) return;
  if (!loading) {
    loading = (async () => {
      const response = await fetch("https://api.citoapi.com/api/v1/tennis/matches/recent?level=itf&limit=500", {
        headers: { accept: "application/json", "x-api-key": process.env.CITO_API_KEY ?? "" },
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error(`Men's ITF results feed ${response.status}`);
      const payload = await response.json() as Json;
      const parsed = parseMenItfResults(payload);
      for (const match of parsed) {
        for (const name of [match.winner, match.loser]) {
          const key = norm(name);
          const rows = byPlayer.get(key) ?? [];
          rows.push(match);
          byPlayer.set(key, rows);
        }
      }
      for (const rows of byPlayer.values()) rows.sort((a, b) => a.date - b.date);
      loaded = true;
    })().catch((error) => {
      loading = null;
      throw error;
    });
  }
  return loading;
}

export function menItfForm(name: string, surface: string, now = Date.now()): ItfPlayerForm | null {
  const rows = (byPlayer.get(norm(name)) ?? []).filter((row) => row.surface === surface);
  if (!rows.length) return null;
  const key = norm(name);
  const wins = rows.filter((row) => norm(row.winner) === key).length;
  const last = rows[rows.length - 1];
  const opponents = rows.map((row) => norm(row.winner) === key ? row.loser : row.winner);
  const rates = opponents.map((opponent) => {
    const history = (byPlayer.get(norm(opponent)) ?? []).filter((row) => row.surface === surface);
    if (history.length < 4) return null;
    return history.filter((row) => norm(row.winner) === norm(opponent)).length / history.length;
  }).filter((rate): rate is number => rate != null);
  const opponentWinRate = rates.length ? rates.reduce((sum, rate) => sum + rate, 0) / rates.length : null;
  const restDays = (now - last.date) / 86_400_000;
  const opponentText = opponentWinRate == null ? "opponent sample is thin" : `opponents' recorded win rate ${Math.round(opponentWinRate * 100)}%`;
  return {
    played: rows.length,
    wins,
    restDays,
    opponentWinRate,
    line: `Men's ITF ${surface.toLowerCase()} results since November 15: ${wins}-${rows.length - wins}; ${opponentText}; ${Math.max(0, Math.floor(restDays))} days since last recorded match.`,
  };
}
