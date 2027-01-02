import { createServerFn } from "@tanstack/react-start";
import { jobStaleMs } from "@/lib/worker/health";
import { bankrollOf, readBook, readPredictionPerformance, usesPostgres } from "@/lib/worker/store";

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
