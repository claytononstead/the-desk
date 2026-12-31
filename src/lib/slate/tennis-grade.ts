import { loadWtaHistory, recentMeeting } from "./wta-history";

type Json = Record<string, unknown>;

function list(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch {
      return [];
    }
  }
  return [];
}

function last(name: string): string {
  return name.split(" ").filter(Boolean).at(-1)?.toLowerCase() ?? "";
}

export async function gradeTennisCalls(calls: { id: string; pick: string }[]): Promise<{ id: string; grade: "hit" | "miss" | "void" }[]> {
  await loadWtaHistory().catch(() => undefined);
  const out: { id: string; grade: "hit" | "miss" | "void" }[] = [];
  for (const call of calls.slice(0, 12)) {
    const [player, opponent] = call.id.split("|");
    if (!player || !opponent) continue;
    const meeting = recentMeeting(player, opponent);
    if (meeting) {
      const pick = last(call.pick);
      out.push({ id: call.id, grade: meeting.winner.toLowerCase().includes(pick) ? "hit" : "miss" });
      continue;
    }
    try {
      const res = await fetch(`https://gamma-api.polymarket.com/public-search?q=${encodeURIComponent(`${player} ${opponent}`)}&limit_per_type=5`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as { events?: Json[] };
      const event = (data.events ?? []).find((row) => {
        const title = String(row.title ?? "").toLowerCase();
        return row.closed === true && title.includes(last(player)) && title.includes(last(opponent));
      });
      if (!event) continue;
      const text = `${String(event.title ?? "")} ${String(event.description ?? "")}`.toLowerCase();
      if (/walkover|walk over|\bw\/o\b/.test(text)) {
        out.push({ id: call.id, grade: "void" });
        continue;
      }
      const markets = Array.isArray(event.markets) ? (event.markets as Json[]) : [];
      const market = markets.find((row) => !row.sportsMarketType || row.sportsMarketType === "moneyline") ?? markets[0];
      if (!market) continue;
      const outcomes = list(market.outcomes);
      const prices = list(market.outcomePrices).map(Number);
      const winner = outcomes.find((_, index) => prices[index] >= 0.99) ?? "";
      if (!winner) continue;
      const pick = last(call.pick);
      out.push({ id: call.id, grade: winner.toLowerCase().includes(pick) ? "hit" : "miss" });
    } catch {
      continue;
    }
  }
  return out;
}
