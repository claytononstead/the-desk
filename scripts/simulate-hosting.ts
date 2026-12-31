/**
 * Local stand-in for the independent host:
 * Postgres paper book, three job processes, dashboard with no Grok credentials.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL?.trim() || "postgres://desk:desk@127.0.0.1:5432/desk";
process.env.DATABASE_URL = databaseUrl;
process.env.JOB_STALE_MS = process.env.JOB_STALE_MS || "8000";
process.env.VITE_AUTH_ENABLED = "false";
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

function run(command: string, args: string[], extraEnv: NodeJS.ProcessEnv = {}) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    env: { ...process.env, ...extraEnv },
  });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed`);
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

async function waitFor(url: string, tries = 40) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (response.ok || response.status === 401) return;
    } catch {
      // still booting
    }
    await delay(500);
  }
  throw new Error(`dashboard did not start: ${url}`);
}

function loop(job: "scan" | "settle" | "health"): ChildProcess {
  return spawn(
    "npx",
    [
      "tsx",
      "--input-type=module",
      "-e",
      `
        const job = ${JSON.stringify(job)};
        const run = async () => {
          const { runAutoBet } = await import("./src/lib/worker/auto.ts");
          const { runSettlement } = await import("./src/lib/worker/settle.ts");
          const { runHealth } = await import("./src/lib/worker/health.ts");
          if (job === "scan") console.log(job, (await runAutoBet()).note);
          if (job === "settle") console.log(job, await runSettlement());
          if (job === "health") console.log(job, await runHealth());
        };
        for (;;) {
          try { await run(); } catch (err) { console.error(job, err); }
          await new Promise((r) => setTimeout(r, 2000));
        }
      `,
    ],
    { stdio: "inherit", env: process.env, cwd: process.cwd(), detached: true },
  );
}

function stop(child: ChildProcess) {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    child.kill("SIGTERM");
  }
}

async function main() {
  console.log("simulate: migrating", databaseUrl.replace(/:[^:@]+@/, ":***@"));
  run("node", ["scripts/migrate.mjs"]);

  const db = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  await db.query("delete from paper_tickets");
  await db.query("delete from paper_checked");
  await db.query("delete from job_beats");
  await db.end();

  run("npx", ["tsx", "scripts/import-data.ts", "data/desk-book.json"]);
  run("npx", ["tsx", "scripts/export-data.ts", "/tmp/desk-export-before.json"]);

  const { addTicket, bankrollOf, readBook, settleTicket } = await import("../src/lib/worker/store.ts");
  const imported = await readBook();
  if (imported.tickets.length < 1) throw new Error("import lost the paper book");
  console.log("simulate: imported", imported.tickets.length, "tickets");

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
  const added = await addTicket(proof);
  const duplicate = await addTicket({ ...proof, title: "duplicate proof" });
  if (duplicate !== "duplicate") throw new Error("duplicate ticket was not blocked");

  run("npx", ["tsx", "scripts/run-job.ts", "settle"]);
  const afterFirst = await readBook();
  const settled = afterFirst.tickets.find((row) => row.id === proof.id);
  if (added === "added" && !settled?.result) {
    console.log("simulate: proof game not final yet; settling through the store instead");
    await settleTicket(proof.id, "hit", 4.46);
  }
  const once = await readBook();
  const bankOnce = bankrollOf(once.tickets);
  run("npx", ["tsx", "scripts/run-job.ts", "settle"]);
  const twice = await readBook();
  if (bankrollOf(twice.tickets) !== bankOnce) throw new Error("bankroll changed on the second settlement");
  const again = twice.tickets.find((row) => row.id === proof.id);
  if (again?.result && once.tickets.find((row) => row.id === proof.id)?.profit !== again.profit) {
    throw new Error("settlement was not exactly once");
  }

  const scan = loop("scan");
  const settle = loop("settle");
  const health = loop("health");
  await delay(5000);

  const port = await freePort();
  const dash = spawn("npx", ["vite", "dev", "--host", "127.0.0.1", "--port", String(port), "--strictPort", "--bypass-lock"], {
    stdio: "inherit",
    env: { ...process.env, VITE_AUTH_ENABLED: "false" },
  });

  try {
    await waitFor(`http://127.0.0.1:${port}/`);
    const home = await fetch(`http://127.0.0.1:${port}/`);
    const html = await home.text();
    if (!html.includes("Sports desk") && !html.includes("The Desk")) {
      throw new Error("dashboard HTML did not look like The Desk");
    }

    const healthy = await readBook();
    const healthNote = healthy.jobs.health?.note || "";
    if (!/Scan is running/.test(healthNote) || !/Settlement is running/.test(healthNote)) {
      throw new Error(`health was not green: ${healthNote}`);
    }

    stop(scan);
    await delay(Number(process.env.JOB_STALE_MS) + 2500);
    run("npx", ["tsx", "scripts/run-job.ts", "health"]);
    const flagged = await readBook();
    if (!/Scan has not reported/.test(flagged.jobs.health?.note || "")) {
      throw new Error(`stopped scan was not flagged: ${flagged.jobs.health?.note}`);
    }
    if (!/Settlement is running/.test(flagged.jobs.health?.note || "")) {
      throw new Error(`settlement should still be running: ${flagged.jobs.health?.note}`);
    }

    const beforeRestart = await readBook();
    dash.kill("SIGTERM");
    await delay(1000);
    const dash2 = spawn("npx", ["vite", "dev", "--host", "127.0.0.1", "--port", String(port), "--strictPort", "--bypass-lock"], {
      stdio: "inherit",
      env: { ...process.env, VITE_AUTH_ENABLED: "false" },
    });
    try {
      await waitFor(`http://127.0.0.1:${port}/`);
      const afterRestart = await readBook();
      if (afterRestart.tickets.length !== beforeRestart.tickets.length) {
        throw new Error("paper book did not survive dashboard restart");
      }
      console.log(
        JSON.stringify({
          ok: true,
          tickets: afterRestart.tickets.length,
          bankroll: bankrollOf(afterRestart.tickets),
          health: flagged.jobs.health?.note,
          grokSecrets: "none",
        }),
      );
    } finally {
      dash2.kill("SIGTERM");
    }
  } finally {
    stop(scan);
    stop(settle);
    stop(health);
    dash.kill("SIGTERM");
    const { pgClose } = await import("../src/lib/worker/store-pg.ts");
    await pgClose();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack || err.message : err);
  process.exit(1);
});
