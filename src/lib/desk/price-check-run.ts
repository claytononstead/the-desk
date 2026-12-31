import { devigPair, profitOn100, shop, toDecimal, type PriceSide } from "./price.ts";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

const pair = devigPair(-110, -110);
assert(Math.abs(pair.fairA - 0.5) < 1e-9, "fair");
assert(Math.abs(pair.vig - (220 / 210 - 1)) < 1e-9, "vig");
assert(Math.abs(0.5 * toDecimal(108) - 1 - 0.04) < 1e-9, "ev");
assert(Math.abs(profitOn100(-105) - 95.238095) < 0.001, "105");
assert(Math.abs(profitOn100(-120) - 83.333333) < 0.001, "120");

const base: PriceSide = {
  bet: "Player over 24.5",
  status: "playing",
  myBooks: "Book A, Book B, Book C",
  side: [],
  other: [],
  openOdds: "-120",
  openBook: "Book A",
  roleNote: "32 minutes",
  matchupNote: "",
  hit5: "",
  hit10: "",
  hit20: "",
  hitSeason: "",
  sameGameParlay: false,
  quotedParlay: "",
  weakestLeg: "",
  minEv: 0.03,
};

const none = shop(base);
assert(none.verdict === "PASS" && none.firstLine.startsWith("No bet"), none.firstLine);

const out = shop({ ...base, status: "out", side: [{ id: "1", book: "Book A", odds: "-110", checkedAt: "now" }] });
assert(out.firstLine.includes("out"), out.firstLine);

const priced = shop({
  ...base,
  side: [
    { id: "1", book: "Book A", odds: "+108", checkedAt: "1m" },
    { id: "2", book: "Book B", odds: "-110", checkedAt: "1m" },
    { id: "3", book: "Book C", odds: "-120", checkedAt: "1m" },
  ],
  other: [
    { id: "4", book: "Book B", odds: "-110", checkedAt: "1m" },
    { id: "5", book: "Book C", odds: "-110", checkedAt: "1m" },
    { id: "6", book: "Book D", odds: "-110", checkedAt: "1m" },
  ],
});
assert(priced.verdict === "BET", priced.firstLine);
assert(priced.usable?.book === "Book A", "best usable");
assert(priced.ev != null && priced.ev > 0.03, String(priced.ev));
assert(Math.abs((priced.gapOn100 ?? 0) - (profitOn100(108) - profitOn100(-120))) < 0.01, "gap");

const thin = shop({
  ...base,
  side: [{ id: "1", book: "Book A", odds: "+108", checkedAt: "1m" }],
  other: [{ id: "2", book: "Book A", odds: "-110", checkedAt: "1m" }],
});
assert(thin.verdict === "PASS" && thin.firstLine.startsWith("Pass"), thin.firstLine);

console.log("price ok", priced.firstLine);
