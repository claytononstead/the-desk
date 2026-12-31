/**
 * End-to-end acceptance: scan, record, settle, restart.
 * Uses DATABASE_URL only. Grok Build / preview credentials are stripped.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) throw new Error("DATABASE_URL is required");

for (const key of [
  "GROK_AUTH_CLIENT_ID",
  "GROK_AUTH_CLIENT_SECRET",
  "GROK_CONNECTOR_ACCESS_TOKEN",
  "PREVIEW_CLIENT_ID",
  "PREVIEW_CLIENT_SECRET",
  "BETTER_AUTH_SECRET",
  "GROK_PROJECT_ID",
]) {
  delete process.env[key];
}
process.env.VITE_AUTH_ENABLED = "false";
process.env.JOB_STALE_MS = process.env.JOB_STALE_MS || "8000";

type Evidence = Record<string, unknown>;
const evidence: Evidence = {
  grokBuildRunning: false,
  grokSecretsPresent: false,
  startedAt: new Date().toISOString(),
};

function run(command: string, args: string[]) {
  const result = spawnSync(command, args, { stdio: "pipe", env: process.env, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed: ${result.stderr || result.stdout}`);
  }
  return (result.stdout || "").trim();
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("no port"));
        return;
      }
      const port = address.port;
      server.close(() => resolve(port));
    });
  });
}

async function waitFor(url: string) {
  for (let i = 0; i < 50; i += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (response.ok) return;
    } catch {
      // booting
    }
    await delay(400);
  }
  throw new Error(`dashboard did not start: ${url}`);
}

function startDash(port: number): ChildProcess {
  return spawn(
    "npx",
    ["vite", "dev", "--host", "127.0.0.1", "--port", String(port), "--strictPort", "--bypass-lock"],
    { stdio: "inherit", env: process.env },
  );
}

async function main() {
  run("node", ["scripts/migrate.mjs"]);
  const db = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  await db.query("delete from paper_tickets");
  await db.query("delete from paper_checked");
  await db.query("delete from job_beats");
  await db.end();

  const scanOut = run("npx", ["tsx", "scripts/run-job.ts", "scan"]);
  evidence.scan = JSON.parse(scanOut);
  const { addTicket, bankrollOf, readBook, settleTicket } = await import("../src/lib/worker/store.ts");
  const afterScan = await readBook();
  evidence.recordedTickets = afterScan.tickets.map((row) => ({
    id: row.id,
    title: row.title,
    stake: row.stake,
    american: row.american,
  }));
  if (afterScan.tickets.length < 1) {
    throw new Error(`scanner did not record a ticket: ${scanOut}`);
  }

  const recorded = afterScan.tickets[0];
  const duplicate = await addTicket({ ...recorded, title: "duplicate acceptance" });
  evidence.duplicateBlocked = duplicate === "duplicate";
  if (duplicate !== "duplicate") throw new Error("duplicate ticket was not blocked");

  const proof = {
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
  await addTicket(proof);
  const settle1 = JSON.parse(run("npx", ["tsx", "scripts/run-job.ts", "settle"]));
  const once = await readBook();
  const settled = once.tickets.find((row) => row.id === proof.id);
  evidence.settleFirst = settle1;
  evidence.settledTicket = settled;
  if (!settled?.result || settled.profit == null) throw new Error("finished game was not settled");
  const bankOnce = bankrollOf(once.tickets);
  const settle2 = JSON.parse(run("npx", ["tsx", "scripts/run-job.ts", "settle"]));
  const twice = await readBook();
  evidence.settleSecond = settle2;
  evidence.bankrollAfterSettle = bankrollOf(twice.tickets);
  evidence.exactlyOnce = bankrollOf(twice.tickets) === bankOnce && twice.tickets.find((row) => row.id === proof.id)?.profit === settled.profit;
  if (!evidence.exactlyOnce) throw new Error("bankroll changed on the second settlement");

  await settleTicket(recorded.id, "push", 0);
  const health1 = JSON.parse(run("npx", ["tsx", "scripts/run-job.ts", "health"]));
  const { loadUptimeReport } = await import("../src/lib/worker/uptime.ts");
  const uptime = await loadUptimeReport();
  evidence.uptime = {
    scanLast: uptime.scan.h24.lastRunAt,
    scan24h: uptime.scan.h24,
    settle24h: uptime.settle.h24,
    history: uptime.history.length,
  };
  if (!uptime.scan.h24.lastRunAt || !uptime.settle.h24.lastRunAt || uptime.history.length < 3) {
    throw new Error("uptime history was not recorded");
  }
  evidence.healthGreen = health1;
  if (!/Scan is running/.test(health1.note) || !/Settlement is running/.test(health1.note)) {
    throw new Error(`health was not green: ${health1.note}`);
  }

  const port = await freePort();
  let dash = startDash(port);
  try {
    await waitFor(`http://127.0.0.1:${port}/`);
    const before = await readBook();
    evidence.beforeRestart = {
      tickets: before.tickets.length,
      bankroll: bankrollOf(before.tickets),
      open: before.tickets.filter((row) => row.result == null).length,
    };
    dash.kill("SIGTERM");
    await delay(1200);
    dash = startDash(port);
    await waitFor(`http://127.0.0.1:${port}/`);
    const html = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    if (!html.includes("The Desk") && !html.includes("Sports desk") && !html.includes("SPORTS DESK")) {
      throw new Error("dashboard did not render after restart");
    }
    const after = await readBook();
    evidence.afterRestart = {
      tickets: after.tickets.length,
      bankroll: bankrollOf(after.tickets),
      settledProfit: after.tickets.find((row) => row.id === proof.id)?.profit ?? null,
    };
    if (after.tickets.length !== before.tickets.length) throw new Error("tickets did not survive restart");
    if (bankrollOf(after.tickets) !== bankrollOf(before.tickets)) throw new Error("bankroll did not survive restart");
    if (after.tickets.find((row) => row.id === proof.id)?.profit !== settled.profit) {
      throw new Error("settlement did not survive restart");
    }
  } finally {
    dash.kill("SIGTERM");
  }

  evidence.finishedAt = new Date().toISOString();
  evidence.ok = true;
  const out = process.env.ACCEPTANCE_OUT || "/tmp/desk-acceptance.json";
  writeFileSync(out, JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence, null, 2));
  const { pgClose } = await import("../src/lib/worker/store-pg.ts");
  await pgClose();
}

main().catch((err) => {
  evidence.ok = false;
  evidence.error = err instanceof Error ? err.message : String(err);
  writeFileSync(process.env.ACCEPTANCE_OUT || "/tmp/desk-acceptance.json", JSON.stringify(evidence, null, 2));
  console.error(err instanceof Error ? err.stack || err.message : err);
  process.exit(1);
});
