import { toDecimal } from "@/lib/desk/price";
import { gradeNfl, type NflMarket, type NflTrack } from "@/lib/desk/nfl-track";
import { quarterKelly } from "@/lib/slate/stake";

export const PAPER_START = 1000;
export const PAPER_MAX_BET = 20;
export const PAPER_MAX_OPEN = 0.1;
export const PAPER_COMBINED_MAX_OPEN = PAPER_START * PAPER_MAX_OPEN;

export const PAPER_BOOKS = [
  { id: "most-likely", title: "Most likely" },
  { id: "best-value", title: "Best Value" },
  { id: "best-overall", title: "Best overall" },
] as const;

export type PaperStrategy = (typeof PAPER_BOOKS)[number]["id"];

export type PaperBet = {
  id: string;
  strategy: PaperStrategy;
  gameId: string;
  key: string;
  title: string;
  sport: string;
  model: number;
  american: number;
  stake: number;
  market: NflMarket;
  line: number | null;
  side: NflTrack["side"];
  result: "hit" | "miss" | "push" | null;
  profit: number | null;
};

export function paperStake(bankroll: number, open: number, model: number, american: number, combinedOpen = 0): number {
  const fraction = quarterKelly(model, american);
  if (!(fraction > 0) || !(bankroll > 0)) return 0;
  const room = Math.min(bankroll * PAPER_MAX_OPEN - open, PAPER_COMBINED_MAX_OPEN - combinedOpen);
  const dollars = Math.min(PAPER_MAX_BET, fraction * bankroll, room);
  if (!(dollars >= 1)) return 0;
  return Math.round(dollars * 100) / 100;
}

export function bookBankroll(rows: PaperBet[], strategy: PaperStrategy): number {
  const settled = rows.filter((row) => row.strategy === strategy && row.profit != null);
  return PAPER_START + settled.reduce((sum, row) => sum + (row.profit ?? 0), 0);
}

export function bookOpen(rows: PaperBet[], strategy: PaperStrategy): number {
  return rows.filter((row) => row.strategy === strategy && row.result == null).reduce((sum, row) => sum + row.stake, 0);
}

export function settlePaper(row: PaperBet, away: number, home: number): PaperBet {
  if (row.result || !Number.isFinite(away) || !Number.isFinite(home)) return row;
  const result = gradeNfl(row, away, home);
  if (!result) return row;
  const profit = result === "push" ? 0 : result === "hit" ? row.stake * (toDecimal(row.american) - 1) : -row.stake;
  return { ...row, result, profit: Math.round(profit * 100) / 100 };
}
