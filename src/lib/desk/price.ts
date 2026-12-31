export type BookQuote = {
  id: string;
  book: string;
  odds: string;
  checkedAt: string;
};

export type PriceSide = {
  bet: string;
  status: "" | "playing" | "probable" | "questionable" | "doubtful" | "out" | "unknown";
  myBooks: string;
  side: BookQuote[];
  other: BookQuote[];
  openOdds: string;
  openBook: string;
  roleNote: string;
  matchupNote: string;
  hit5: string;
  hit10: string;
  hit20: string;
  hitSeason: string;
  sameGameParlay: boolean;
  quotedParlay: string;
  weakestLeg: string;
  minEv: number;
};

export type ShopResult = {
  firstLine: string;
  verdict: "BET" | "WAIT" | "PASS";
  stoppedAt: string;
  best: { book: string; odds: number; checkedAt: string } | null;
  worst: { book: string; odds: number; checkedAt: string } | null;
  usable: { book: string; odds: number; checkedAt: string } | null;
  bestElsewhere: boolean;
  gapOn100: number | null;
  noVig: number | null;
  noVigBook: string;
  vig: number | null;
  ev: number | null;
  breakEven: number | null;
  decimal: number | null;
  against: string;
  why: string;
  confidence: "high" | "medium" | "low";
  flip: string;
  arbSum: number | null;
  arbNote: string;
  hits: { label: string; made: number; of: number; rate: number }[];
  fact: string;
};

export function emptyQuote(): BookQuote {
  return { id: Math.random().toString(36).slice(2, 10), book: "", odds: "", checkedAt: "" };
}

export function parseAmerican(raw: string): number | null {
  const t = raw.trim().replace(/^\+/, "");
  if (!/^-?\d+$/.test(t)) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || Math.abs(n) < 100) return null;
  return n;
}

export function formatAmerican(odds: number): string {
  return odds > 0 ? `+${odds}` : String(odds);
}

export function impliedAmerican(odds: number): number {
  if (odds < 0) return Math.abs(odds) / (Math.abs(odds) + 100);
  return 100 / (odds + 100);
}

export function isHeavyFavorite(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const n = parseAmerican(raw);
  return n != null && n <= -200;
}

export function toDecimal(odds: number): number {
  if (odds < 0) return 1 + 100 / Math.abs(odds);
  return 1 + odds / 100;
}

export function profitOn100(odds: number): number {
  if (odds < 0) return (10000 / Math.abs(odds));
  return odds;
}

export function devigPair(a: number, b: number): { vig: number; fairA: number } {
  const ia = impliedAmerican(a);
  const ib = impliedAmerican(b);
  const sum = ia + ib;
  return { vig: sum - 1, fairA: ia / sum };
}

function mineList(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function bookIsMine(book: string, mine: string[]): boolean {
  if (mine.length === 0) return true;
  const b = book.trim().toLowerCase();
  return mine.some((m) => b.includes(m) || m.includes(b));
}

function quotes(rows: BookQuote[]): { book: string; odds: number; checkedAt: string }[] {
  return rows
    .map((row) => {
      const odds = parseAmerican(row.odds);
      if (odds == null || !row.book.trim()) return null;
      return { book: row.book.trim(), odds, checkedAt: row.checkedAt.trim() };
    })
    .filter((row): row is { book: string; odds: number; checkedAt: string } => row != null);
}

function betterPrice(a: number, b: number): number {
  return toDecimal(a) >= toDecimal(b) ? a : b;
}

function parseHit(raw: string): { made: number; of: number; rate: number } | null {
  const m = raw.trim().match(/^(\d+)\s*(?:\/|of)\s*(\d+)$/i);
  if (!m) return null;
  const made = Number(m[1]);
  const of = Number(m[2]);
  if (!(of > 0) || made > of) return null;
  return { made, of, rate: made / of };
}

export function shop(input: PriceSide): ShopResult {
  const side = quotes(input.side);
  const other = quotes(input.other);
  const mine = mineList(input.myBooks);
  const ranked = [...side].sort((a, b) => toDecimal(b.odds) - toDecimal(a.odds));
  const best = ranked[0] ?? null;
  const worst = ranked.length > 1 ? ranked[ranked.length - 1]! : best;
  const usable = ranked.find((row) => bookIsMine(row.book, mine)) ?? null;
  const bestElsewhere = Boolean(best && usable && best.book.toLowerCase() !== usable.book.toLowerCase());
  const taken = usable ?? null;
  const gapOn100 = best && worst && ranked.length > 1 ? profitOn100(best.odds) - profitOn100(worst.odds) : null;

  let noVig: number | null = null;
  let vig: number | null = null;
  let noVigBook = "";
  for (const row of side) {
    const opp = other.find((o) => o.book.toLowerCase() === row.book.toLowerCase());
    if (!opp) continue;
    const pair = devigPair(row.odds, opp.odds);
    if (vig == null || pair.vig < vig) {
      vig = pair.vig;
      noVig = pair.fairA;
      noVigBook = row.book;
    }
  }

  const ev = noVig != null && taken ? noVig * toDecimal(taken.odds) - 1 : null;
  const breakEven = taken ? impliedAmerican(taken.odds) : null;
  const decimal = taken ? toDecimal(taken.odds) : null;

  const hits = [
    ["Last 5", input.hit5],
    ["Last 10", input.hit10],
    ["Last 20", input.hit20],
    ["Season", input.hitSeason],
  ]
    .map(([label, raw]) => {
      const hit = parseHit(raw ?? "");
      return hit ? { label: label ?? "", ...hit } : null;
    })
    .filter((hit): hit is ShopResult["hits"][number] => hit != null);

  const bestOpp = [...other].sort((a, b) => toDecimal(b.odds) - toDecimal(a.odds))[0];
  const arbSum = best && bestOpp ? 1 / toDecimal(best.odds) + 1 / toDecimal(bestOpp.odds) : null;
  const arbNote =
    arbSum == null
      ? ""
      : arbSum < 1
        ? `Both sides sum to ${arbSum.toFixed(3)}. That is a ${(100 * (1 - arbSum)).toFixed(1)}% gap before anything goes wrong. A price can move, a book can limit the stake, or one side can be voided.`
        : `Both sides sum to ${arbSum.toFixed(3)}. No gap. That is not EV.`;

  let verdict: ShopResult["verdict"] = "PASS";
  let stoppedAt = "Best price";
  let firstLine = "No bet. I don't have a price from a book.";
  let against = "No number was pasted, so there is nothing to judge.";
  let why = "Looked up nothing. This desk cannot see a live book.";
  const missingTime = side.some((row) => !row.checkedAt);

  if (input.status === "out" || input.status === "doubtful" || input.status === "unknown") {
    stoppedAt = "Is he playing?";
    firstLine = `No bet. Status is ${input.status}. I will not guess him into the lineup.`;
    against = "A missing or bad status stops the check.";
    why = `Status entered as ${input.status}.`;
  } else if (input.status === "questionable") {
    stoppedAt = "Is he playing?";
    verdict = "WAIT";
    firstLine = "Wait. He is listed questionable. I can't confirm he plays.";
    against = "Check again closer to the start. Don't treat a guess as a status.";
    why = "Status entered as questionable.";
  } else if (input.sameGameParlay && parseAmerican(input.quotedParlay) == null) {
    stoppedAt = "Quoted parlay price";
    firstLine = "No bet. Paste the price the book actually quotes. I will not multiply legs from the same game.";
    against = "A homemade parlay price hides the extra cut.";
    why = "Same-game ticket, no quoted price.";
  } else if (!taken) {
    stoppedAt = "Best price";
    firstLine = mine.length
      ? "No bet. None of the pasted prices are at a book you said you use."
      : "No bet. Paste the book and the American odds. I will not estimate them.";
    against = "A price with no book is useless.";
  } else if (noVig == null || ev == null) {
    stoppedAt = "Fair price";
    firstLine = `Pass. Best you can get is ${formatAmerican(taken.odds)} at ${taken.book}. I can't take the vig out until you paste the other side at that same book.`;
    against = "The raw implied chance still has the book's cut in it. That is not a fair chance.";
    why = `${side.length} price${side.length === 1 ? "" : "s"} pasted. No matched pair.`;
  } else if (side.length < 3) {
    stoppedAt = "Shop the price";
    verdict = "PASS";
    firstLine = `Pass. Only ${side.length} book${side.length === 1 ? "" : "s"} on this line. Best you can get is ${formatAmerican(taken.odds)} at ${taken.book}.`;
    against = "One or two books is not a shopped price.";
    why = `No-vig ${pct(noVig)} at ${noVigBook}. EV on your price would be ${signed(ev)}, and that still is not enough to skip the shop.`;
  } else if (ev < input.minEv) {
    stoppedAt = "EV";
    firstLine = `No bet. ${formatAmerican(taken.odds)} at ${taken.book} is ${signed(ev)} EV, under your ${(input.minEv * 100).toFixed(1)}% floor.`;
    against = "The bet can be fine and the price still isn't.";
    why = `No-vig ${pct(noVig)} from ${noVigBook}. Break-even at your price is ${pct(breakEven)}.`;
  } else if (hits.some((hit) => hit.of < 8 && hit.label !== "Season")) {
    stoppedAt = "Hit rate";
    verdict = "WAIT";
    firstLine = `Wait. ${formatAmerican(taken.odds)} at ${taken.book} is ${signed(ev)} EV, but a window is only a handful of games.`;
    against = "A short hit rate is a reason to look, not a reason to bet. Compare it to the break-even, not to 50%.";
    why = `No-vig ${pct(noVig)} at ${noVigBook}.`;
  } else {
    stoppedAt = "Verdict";
    verdict = "BET";
    firstLine = `Bet, if you still want it: ${formatAmerican(taken.odds)} at ${taken.book}. EV ${signed(ev)}. You choose the amount.`;
    against = input.weakestLeg.trim()
      ? `Weakest piece: ${input.weakestLeg.trim()}.`
      : "Re-check the price at the book before you stake. It may have moved.";
    why = `No-vig ${pct(noVig)} from ${noVigBook}, vig ${pct(vig)} at that book. Break-even ${pct(breakEven)}.`;
  }

  if (bestElsewhere && usable && best) {
    firstLine += ` A better ${formatAmerican(best.odds)} is at ${best.book}, which is not a book you use.`;
  }
  if (missingTime && taken) {
    against = `${against} One or more prices have no time on them.`.trim();
  }

  const quoted = parseAmerican(input.quotedParlay);
  if (input.sameGameParlay && quoted != null) {
    why += ` The book quotes the ticket at ${formatAmerican(quoted)}. That is the price, not a product of the legs.`;
  }

  const confidence: ShopResult["confidence"] =
    verdict === "BET" && !missingTime && !bestElsewhere ? "high" : verdict === "BET" ? "medium" : verdict === "WAIT" ? "medium" : "low";

  return {
    firstLine,
    verdict,
    stoppedAt,
    best,
    worst: ranked.length > 1 ? worst : null,
    usable: taken,
    bestElsewhere,
    gapOn100,
    noVig,
    noVigBook,
    vig,
    ev,
    breakEven,
    decimal,
    against,
    why,
    confidence,
    flip: "the price moves, the other side was wrong, or the status changes",
    arbSum,
    arbNote,
    hits,
    fact: input.roleNote.trim() || input.matchupNote.trim()
      ? [input.roleNote.trim(), input.matchupNote.trim()].filter(Boolean).join(" ")
      : "No role or matchup note was entered.",
  };
}

function pct(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${(n * 100).toFixed(1)}%`;
}

function signed(n: number): string {
  return `${n >= 0 ? "+" : ""}${(n * 100).toFixed(1)}%`;
}
