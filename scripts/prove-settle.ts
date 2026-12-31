process.env.DESK_BOOK = "/tmp/desk-proof.json";

const { readBook, bankrollOf } = await import("../src/lib/worker/store.ts");
const { runSettlement } = await import("../src/lib/worker/settle.ts");

const ticket = {
  id: "proof:401910220:ml-home",
  strategy: "best-value" as const,
  gameId: "401910220",
  key: "ml-home",
  title: "DET moneyline · NO @ DET",
  sport: "nba",
  model: 0.8,
  american: -448,
  stake: 20,
  market: "moneyline" as const,
  line: null,
  side: "home" as const,
  result: null,
  profit: null,
};

const { writeFileSync } = await import("node:fs");
writeFileSync(
  "/tmp/desk-proof.json",
  JSON.stringify({ tickets: [ticket], checked: [], jobs: {} }),
);

const first = await runSettlement();
const once = await readBook();
const second = await runSettlement();
const twice = await readBook();
const row = twice.tickets[0];
console.log(
  JSON.stringify({
    first,
    second,
    result: row?.result,
    profit: row?.profit,
    bankroll: bankrollOf(twice.tickets),
    sameProfit: once.tickets[0]?.profit === twice.tickets[0]?.profit,
  }),
);
