type Json = Record<string, unknown>;

export type WomanMatch = {
  date: number;
  surface: string;
  winner: string;
  loser: string;
  minutes: number | null;
  retired: boolean;
};

export type WomanForm = {
  played: number;
  wins: number;
  restDays: number | null;
  lastMinutes: number | null;
  weekMinutes: number;
  retired: number;
  oppWins: number | null;
  line: string;
};

const matches: WomanMatch[] = [];
const byPlayer = new Map<string, WomanMatch[]>();
let loading: Promise<void> | null = null;

function norm(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function surfaceName(value: string): string {
  const text = value.toLowerCase();
  if (text.startsWith("hard")) return "Hard";
  if (text.startsWith("clay")) return "Clay";
  if (text.startsWith("grass")) return "Grass";
  return "";
}

function minutesOf(value: string): number | null {
  const parts = value.split(":").map(Number);
  if (parts.length < 2 || parts.some((part) => !Number.isFinite(part))) return null;
  const [hours, mins] = parts;
  return hours * 60 + mins;
}

async function getJson(url: string): Promise<Json | null> {
  try {
    const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return (await res.json()) as Json;
  } catch {
    return null;
  }
}

export function loadWtaHistory(): Promise<void> {
  if (!loading) {
    loading = build().catch((err) => {
      loading = null;
      throw err;
    });
  }
  return loading;
}

async function build(): Promise<void> {
  if (matches.length) return;
  const listed: { id: number; year: number; surface: string; end: string }[] = [];
  for (const page of [0, 1]) {
    const data = await getJson(`https://api.wtatennis.com/tennis/tournaments?from=2026-11-15&to=2026-12-31&pageSize=100&page=${page}`);
    const rows = Array.isArray(data?.content) ? (data.content as Json[]) : [];
    for (const row of rows) {
      const group = row.tournamentGroup as Json | undefined;
      const id = Number(group?.id);
      const year = Number(row.year);
      const surface = surfaceName(String(row.surface ?? ""));
      const end = String(row.endDate ?? "");
      if (!id || !year || !surface || !end) continue;
      listed.push({ id, year, surface, end });
    }
    if (rows.length < 100) break;
  }
  listed.sort((a, b) => b.end.localeCompare(a.end));
  const chosen = listed;
  for (let i = 0; i < chosen.length; i += 8) {
    const chunk = chosen.slice(i, i + 8);
    const packs = await Promise.all(chunk.map((event) => getJson(`https://api.wtatennis.com/tennis/tournaments/${event.id}/${event.year}/matches`)));
    packs.forEach((pack, index) => {
      const event = chunk[index];
      const rows = Array.isArray(pack?.matches) ? (pack.matches as Json[]) : [];
      for (const row of rows) {
        if (String(row.DrawMatchType ?? "S") !== "S") continue;
        if (String(row.MatchState ?? "") !== "F") continue;
        const a = `${String(row.PlayerNameFirstA ?? "")} ${String(row.PlayerNameLastA ?? "")}`.trim();
        const b = `${String(row.PlayerNameFirstB ?? "")} ${String(row.PlayerNameLastB ?? "")}`.trim();
        if (!a || !b || a.includes("/") || b.includes("/")) continue;
        let setsA = 0;
        let setsB = 0;
        for (const set of [1, 2, 3]) {
          const left = Number(row[`ScoreSet${set}A`]);
          const right = Number(row[`ScoreSet${set}B`]);
          if (!left && !right) continue;
          if (left > right) setsA += 1;
          else if (right > left) setsB += 1;
        }
        if (setsA === setsB) continue;
        const stamp = Date.parse(String(row.MatchTimeStamp ?? ""));
        const played: WomanMatch = {
          date: Number.isFinite(stamp) ? stamp : Date.parse(event.end),
          surface: event.surface,
          winner: setsA > setsB ? a : b,
          loser: setsA > setsB ? b : a,
          minutes: minutesOf(String(row.MatchTimeTotal ?? "")),
          retired: /ret/i.test(String(row.ResultString ?? "")),
        };
        matches.push(played);
        for (const name of [played.winner, played.loser]) {
          const key = norm(name);
          const bag = byPlayer.get(key) ?? [];
          bag.push(played);
          byPlayer.set(key, bag);
        }
      }
    });
  }
  for (const bag of byPlayer.values()) bag.sort((a, b) => a.date - b.date);
}

export function womanForm(name: string, surface: string, now = Date.now()): WomanForm | null {
  const bag = (byPlayer.get(norm(name)) ?? []).filter((row) => row.surface === surface);
  if (!bag.length) return null;
  const wins = bag.filter((row) => norm(row.winner) === norm(name)).length;
  const last = bag[bag.length - 1];
  const restDays = last ? (now - last.date) / 86_400_000 : null;
  const week = bag.filter((row) => now - row.date <= 7 * 86_400_000);
  const weekMinutes = week.reduce((sum, row) => sum + (row.minutes ?? 0), 0);
  const retired = bag.slice(-3).filter((row) => row.retired && norm(row.loser) === norm(name)).length;
  const foes = bag.map((row) => (norm(row.winner) === norm(name) ? row.loser : row.winner));
  const rates = foes
    .map((foe) => {
      const foeBag = (byPlayer.get(norm(foe)) ?? []).filter((row) => row.surface === surface);
      if (foeBag.length < 4) return null;
      return foeBag.filter((row) => norm(row.winner) === norm(foe)).length / foeBag.length;
    })
    .filter((rate): rate is number => rate != null);
  const oppWins = rates.length ? rates.reduce((sum, rate) => sum + rate, 0) / rates.length : null;
  const rest = restDays == null ? "rest unknown" : `${restDays.toFixed(0)} days since the last ${surface.toLowerCase()} match`;
  const length = last?.minutes == null ? "match length missing on the last one" : `last match ${last.minutes} minutes`;
  const opp = oppWins == null ? "opponent records in this window are thin" : `those opponents won ${Math.round(oppWins * 100)}% on ${surface.toLowerCase()}`;
  return {
    played: bag.length,
    wins,
    restDays,
    lastMinutes: last?.minutes ?? null,
    weekMinutes,
    retired,
    oppWins,
    line: `${surface} results since November 15: ${wins}-${bag.length - wins}. ${opp}. ${rest}. ${length}. ${weekMinutes ? `${weekMinutes} minutes in the last 7 days.` : ""}`.replace(/\s+/g, " ").trim(),
  };
}

export function recentMeeting(a: string, b: string, now = Date.now()): { winner: string; retired: boolean } | null {
  const bag = byPlayer.get(norm(a)) ?? [];
  const found = [...bag].reverse().find((row) => {
    const names = [norm(row.winner), norm(row.loser)];
    return names.includes(norm(a)) && names.includes(norm(b)) && now - row.date <= 4 * 86_400_000;
  });
  if (!found) return null;
  return { winner: found.winner, retired: found.retired };
}
