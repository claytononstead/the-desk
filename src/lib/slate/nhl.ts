export type SkaterRate = {
  name: string;
  pos: string;
  teamId: string;
  gpg: number;
  apg: number;
  ppg: number;
};

export type ClubRate = { gf: number; ga: number };

type Json = Record<string, unknown>;

let skaters: { at: number; rows: SkaterRate[] } | null = null;
const clubs = new Map<string, { at: number; rate: ClubRate | null }>();

async function getJson(url: string): Promise<Json> {
  const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`NHL feed ${res.status}`);
  return (await res.json()) as Json;
}

function num(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

export async function loadSkaters(): Promise<SkaterRate[]> {
  if (skaters && Date.now() - skaters.at < 30 * 60 * 1000) return skaters.rows;
  const payload = await getJson(
    "https://site.api.espn.com/apis/common/v3/sports/hockey/nhl/statistics/byathlete?region=us&lang=en&limit=120&sort=offensive.points&dir=desc&season=2027&seasontype=2",
  );
  const rows: SkaterRate[] = [];
  for (const row of Array.isArray(payload.athletes) ? payload.athletes : []) {
    const athlete = (row as Json).athlete as Json | undefined;
    const categories = Array.isArray((row as Json).categories) ? ((row as Json).categories as Json[]) : [];
    const general = categories.find((item) => item.name === "general");
    const offense = categories.find((item) => item.name === "offensive");
    const games = num((general?.totals as unknown[] | undefined)?.[0]);
    const goals = num((offense?.totals as unknown[] | undefined)?.[0]);
    const assists = num((offense?.totals as unknown[] | undefined)?.[1]);
    const points = num((offense?.totals as unknown[] | undefined)?.[2]);
    const name = String(athlete?.displayName ?? "");
    const teamId = String(athlete?.teamId ?? "");
    if (!name || !teamId || games < 5) continue;
    rows.push({
      name,
      pos: String((athlete?.position as Json | undefined)?.abbreviation ?? "F"),
      teamId,
      gpg: goals / games,
      apg: assists / games,
      ppg: points / games,
    });
  }
  skaters = { at: Date.now(), rows };
  return rows;
}

export async function loadClub(teamId: string): Promise<ClubRate | null> {
  if (!teamId) return null;
  const hit = clubs.get(teamId);
  if (hit && Date.now() - hit.at < 30 * 60 * 1000) return hit.rate;
  let rate: ClubRate | null = null;
  try {
    const payload = await getJson(`https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/teams/${teamId}/statistics`);
    const categories = (((payload.results as Json | undefined)?.stats as Json | undefined)?.categories ?? []) as Json[];
    const read = (cat: string, stat: string) => {
      const found = categories.find((item) => item.name === cat);
      const stats = Array.isArray(found?.stats) ? (found.stats as Json[]) : [];
      return num(stats.find((item) => item.name === stat)?.value);
    };
    const games = read("general", "games");
    const goals = read("offensive", "goals");
    const against = read("defensive", "goalsAgainst");
    if (games > 0 && goals > 0 && against > 0) rate = { gf: goals / games, ga: against / games };
  } catch {
    rate = null;
  }
  clubs.set(teamId, { at: Date.now(), rate });
  return rate;
}
