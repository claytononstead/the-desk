import { createServerFn } from "@tanstack/react-start";
import { jobStaleMs } from "@/lib/worker/health";
import { bankrollOf, readBook, readPredictionPerformance, readWalkForwardBacktest, savePrediction, usesPostgres } from "@/lib/worker/store";
import type { PredictionRecord } from "@/lib/worker/store-pg";

export type Pulse = {
  alive: boolean;
  startedAt: string;
  beatAt: string;
  beats: number;
  scans: number;
  simsRun: number;
  simsSkipped: number;
  waiting: number;
  opportunities: string[];
  scanOk: boolean;
  note: string;
};

export const loadPulse = createServerFn({ method: "POST" }).handler(async (): Promise<Pulse> => {
  const book = await readBook();
  const open = book.tickets.filter((ticket) => ticket.result == null);
  const health = book.jobs.health;
  const scan = book.jobs.scan;
  const settle = book.jobs.settle;
  const beatAt = health?.at || settle?.at || scan?.at || "";
  const age = beatAt ? Date.now() - new Date(beatAt).getTime() : Number.POSITIVE_INFINITY;
  const titles = open.map((ticket) => ticket.title).slice(0, 2);
  return {
    alive: age < jobStaleMs(),
    startedAt: beatAt,
    beatAt,
    beats: book.tickets.length,
    scans: open.length,
    simsRun: 0,
    simsSkipped: 0,
    waiting: open.length,
    opportunities: titles,
    scanOk: Boolean(scan?.at),
    note: health?.note || settle?.note || `${open.length} open tickets. Bankroll $${bankrollOf(book.tickets)}.`,
  };
});

export const loadPredictionPerformance = createServerFn({ method: "POST" }).handler(async () => {
  if (!usesPostgres()) return [];
  return readPredictionPerformance();
});

export const loadPredictionBacktest = createServerFn({ method: "POST" }).handler(async () => {
  if (!usesPostgres()) return [];
  return readWalkForwardBacktest();
});

export const recordPredictionHistory = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const rows = (input as { rows?: unknown[] } | null)?.rows ?? [];
    if (!Array.isArray(rows)) throw new Error("Prediction rows must be an array.");
    return {
      rows: rows.slice(0, 100).map((value) => {
        const row = value as Partial<PredictionRecord>;
        const allowedSport = ["nba", "nfl", "nhl", "cbb"].includes(String(row.sport));
        const allowedMarket = ["moneyline", "spread", "total"].includes(String(row.market));
        const allowedSide = ["home", "away", "over", "under"].includes(String(row.side));
        if (!row.id || !row.eventId || !allowedSport || !allowedMarket || !allowedSide) {
          throw new Error("Prediction row has an invalid event, sport, market, or side.");
        }
        return {
          id: String(row.id).slice(0, 240),
          eventId: String(row.eventId).slice(0, 120),
          sport: String(row.sport),
          game: String(row.game ?? "").slice(0, 240),
          market: String(row.market),
          side: String(row.side),
          line: typeof row.line === "number" && Number.isFinite(row.line) ? row.line : null,
          title: String(row.title ?? "").slice(0, 400),
          modelProbability: Number(row.modelProbability),
          rawModelProbability: Number.isFinite(Number(row.rawModelProbability)) ? Number(row.rawModelProbability) : Number(row.modelProbability),
          marketPrice: Number(row.marketPrice),
          recommended: row.recommended === true,
          eventStart: String(row.eventStart ?? ""),
          awayTeam: String(row.awayTeam ?? "").slice(0, 120),
          homeTeam: String(row.homeTeam ?? "").slice(0, 120),
        } satisfies PredictionRecord;
      }),
    };
  })
  .handler(async ({ data }) => {
    if (!usesPostgres()) return { saved: 0, enabled: false };
    let saved = 0;
    for (const row of data.rows) {
      const result = await savePrediction(row);
      if (result === "saved") saved += 1;
    }
    return { saved, enabled: true };
  });
