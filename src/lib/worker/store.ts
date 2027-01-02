import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { WalkForwardRow } from "@/lib/desk/backtest";
import { dirname } from "node:path";
import { bookBankroll, type PaperBet } from "@/lib/desk/paper";
import {
  pgAddTicket,
  pgMarkJob,
  pgReadBook,
  pgRememberChecked,
  pgSettleTicket,
  pgSavePrediction,
  pgReadOpenPredictions,
  pgSettlePrediction,
  pgReadPredictionPerformance,
  pgReadSettledCalibration,
  pgReadMarketMovements,
  pgReadWalkForwardBacktest,
  type MarketMovement,
  type SettledCalibrationRow,
  type PredictionPerformance,
  type PredictionRecord,
} from "@/lib/worker/store-pg";

export type JobName = "scan" | "settle" | "health" | "refresh";

type JobBeat = { at: string; note: string };

export type BookFile = {
  tickets: PaperBet[];
  checked: string[];
  jobs: Partial<Record<JobName, JobBeat>>;
};

export function usesPostgres(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

function bookPath(): string {
  return process.env.DESK_BOOK || "/workspace/data/desk-book.json";
}

function emptyFile(): BookFile {
  return { tickets: [], checked: [], jobs: {} };
}

function readFileBook(): BookFile {
  try {
    const parsed = JSON.parse(readFileSync(bookPath(), "utf8")) as Partial<BookFile>;
    return {
      tickets: Array.isArray(parsed.tickets) ? parsed.tickets : [],
      checked: Array.isArray(parsed.checked) ? parsed.checked : [],
      jobs: parsed.jobs ?? {},
    };
  } catch {
    return emptyFile();
  }
}

function readLegacy(): PaperBet[] {
  if (process.env.DESK_BOOK) return [];
  try {
    const parsed = JSON.parse(readFileSync("/tmp/desk-paper.json", "utf8")) as { bets?: PaperBet[] };
    return Array.isArray(parsed.bets) ? parsed.bets : [];
  } catch {
    return [];
  }
}

function prefer(current: PaperBet | undefined, next: PaperBet): PaperBet {
  if (!current) return next;
  if (current.result && !next.result) return current;
  if (next.result && !current.result) return next;
  return current;
}

function writeFileBook(book: BookFile) {
  const prior = readFileBook();
  const byId = new Map<string, PaperBet>();
  for (const ticket of [...readLegacy(), ...prior.tickets, ...book.tickets]) {
    byId.set(ticket.id, prefer(byId.get(ticket.id), ticket));
  }
  const path = bookPath();
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(
    tmp,
    JSON.stringify({
      tickets: [...byId.values()],
      checked: [...new Set([...prior.checked, ...book.checked])],
      jobs: { ...prior.jobs, ...book.jobs },
    }),
  );
  renameSync(tmp, path);
}

let chain: Promise<unknown> = Promise.resolve();

function locked<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function bankrollOf(tickets: PaperBet[]): number {
  return Math.round(bookBankroll(tickets, "best-value") * 100) / 100;
}

export function readBook(): Promise<BookFile> {
  if (usesPostgres()) return pgReadBook();
  return locked(async () => {
    const file = readFileBook();
    const byId = new Map<string, PaperBet>();
    for (const ticket of [...readLegacy(), ...file.tickets]) byId.set(ticket.id, prefer(byId.get(ticket.id), ticket));
    const book = { tickets: [...byId.values()], checked: file.checked, jobs: file.jobs };
    writeFileBook(book);
    return book;
  });
}

export function addTicket(ticket: PaperBet): Promise<"added" | "duplicate"> {
  if (usesPostgres()) return pgAddTicket(ticket);
  return locked(async () => {
    const book = readFileBook();
    const tickets = [...readLegacy(), ...book.tickets];
    if (tickets.some((row) => row.id === ticket.id || (row.gameId === ticket.gameId && row.key === ticket.key))) return "duplicate";
    writeFileBook({ ...book, tickets: [...book.tickets, ticket] });
    return "added";
  });
}

export function settleTicket(id: string, result: "hit" | "miss" | "push", profit: number): Promise<"settled" | "already"> {
  if (usesPostgres()) return pgSettleTicket(id, result, profit);
  return locked(async () => {
    const book = readFileBook();
    const ticket = book.tickets.find((row) => row.id === id) ?? readLegacy().find((row) => row.id === id);
    if (!ticket || ticket.result) return "already";
    const next = book.tickets.some((row) => row.id === id) ? book.tickets : [...book.tickets, ticket];
    const saved = next.map((row) => (row.id === id ? { ...row, result, profit } : row));
    writeFileBook({ ...book, tickets: saved });
    return "settled";
  });
}

export function rememberChecked(gameId: string): Promise<void> {
  if (usesPostgres()) return pgRememberChecked(gameId);
  return locked(async () => {
    const book = readFileBook();
    if (book.checked.includes(gameId)) return;
    book.checked.push(gameId);
    writeFileBook(book);
  });
}

export function markJob(name: JobName, note: string): Promise<void> {
  if (usesPostgres()) return pgMarkJob(name, note);
  return locked(async () => {
    const book = readFileBook();
    book.jobs[name] = { at: new Date().toISOString(), note };
    writeFileBook(book);
  });
}
export function savePrediction(
  row: PredictionRecord,
): Promise<"saved" | "settled"> {
  if (!usesPostgres()) {
    throw new Error("Prediction history currently requires PostgreSQL.");
  }
  return pgSavePrediction(row);
}

export function readOpenPredictions(): Promise<PredictionRecord[]> {
  if (!usesPostgres()) {
    throw new Error("Prediction history currently requires PostgreSQL.");
  }
  return pgReadOpenPredictions();
}

export function settlePrediction(
  id: string,
  result: "hit" | "miss" | "push",
): Promise<"settled" | "already"> {
  if (!usesPostgres()) {
    throw new Error("Prediction history currently requires PostgreSQL.");
  }
  return pgSettlePrediction(id, result);
}

export function readPredictionPerformance(): Promise<PredictionPerformance[]> {
  if (!usesPostgres()) {
    throw new Error("Prediction performance currently requires PostgreSQL.");
  }
  return pgReadPredictionPerformance();
}

export function readSettledCalibration(): Promise<SettledCalibrationRow[]> {
  if (!usesPostgres()) {
    return Promise.resolve([]);
  }
  return pgReadSettledCalibration();
}

export function readMarketMovements(): Promise<MarketMovement[]> {
  if (!usesPostgres()) {
    return Promise.resolve([]);
  }
  return pgReadMarketMovements();
}

export function readWalkForwardBacktest(): Promise<WalkForwardRow[]> {
  if (!usesPostgres()) return Promise.resolve([]);
  return pgReadWalkForwardBacktest();
}
