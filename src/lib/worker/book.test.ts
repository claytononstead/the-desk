import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import pg from "pg";
import { runHealth } from "./health.ts";
import { bankrollOf, addTicket, markJob, readBook, settleTicket } from "./store.ts";
import { pgClose } from "./store-pg.ts";
import type { PaperBet } from "../desk/paper.ts";

const url = process.env.TEST_DATABASE_URL?.trim();

function ticket(id: string, gameId: string, key = "ml-home"): PaperBet {
  return {
    id,
    strategy: "best-value",
    gameId,
    key,
    title: `${id} ticket`,
    sport: "nba",
    model: 0.8,
    american: -110,
    stake: 20,
    market: "moneyline",
    line: null,
    side: "home",
    result: null,
    profit: null,
  };
}

before(async () => {
  if (!url) return;
  const db = new pg.Pool({ connectionString: url, max: 1 });
  await db.query("delete from paper_tickets");
  await db.query("delete from paper_checked");
  await db.query("delete from job_beats");
  await db.end();
});

after(async () => {
  if (url) {
    const db = new pg.Pool({ connectionString: url, max: 1 });
    await db.query("delete from paper_tickets where id like 'best-value:test-%'");
    await db.end();
  }
  await pgClose();
});

test("postgres book survives a new process read, blocks duplicates, and settles once", { skip: !url }, async () => {
  const row = ticket("best-value:test-1:ml-home", "test-1");
  assert.equal(await addTicket(row), "added");
  assert.equal(await addTicket({ ...row, title: "dup id" }), "duplicate");
  assert.equal(await addTicket({ ...row, id: "best-value:test-1:ml-away" }), "duplicate");

  assert.equal(await settleTicket(row.id, "hit", 18.18), "settled");
  const once = await readBook();
  assert.equal(once.tickets[0]?.result, "hit");
  assert.equal(once.tickets[0]?.profit, 18.18);
  const bank = bankrollOf(once.tickets);

  assert.equal(await settleTicket(row.id, "miss", -20), "already");
  const twice = await readBook();
  assert.equal(twice.tickets[0]?.profit, 18.18);
  assert.equal(bankrollOf(twice.tickets), bank);

  await pgClose();
  const restarted = await readBook();
  assert.equal(restarted.tickets.length, 1);
  assert.equal(restarted.tickets[0]?.result, "hit");
  assert.equal(bankrollOf(restarted.tickets), bank);
});

test("health reports both workers and flags a stopped scan", { skip: !url }, async () => {
  process.env.JOB_STALE_MS = "3000";
  await markJob("scan", "scan ok");
  await markJob("settle", "settle ok");
  const fresh = await runHealth();
  assert.match(fresh, /Scan is running/);
  assert.match(fresh, /Settlement is running/);

  const db = new pg.Pool({ connectionString: url, max: 1 });
  await db.query("update job_beats set beat_at = now() - interval '10 seconds' where name = 'scan'");
  await db.end();
  const stale = await runHealth();
  assert.match(stale, /Scan has not reported/);
  assert.match(stale, /Settlement is running/);
});
