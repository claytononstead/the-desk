import { readFileSync } from "node:fs";
import { runAutoBet } from "../src/lib/worker/auto.ts";
import { runHealth } from "../src/lib/worker/health.ts";
import { pgClose, pgImportBook } from "../src/lib/worker/store-pg.ts";
import { runSettlement } from "../src/lib/worker/settle.ts";
import type { BookFile } from "../src/lib/worker/store.ts";
import { recordJobRun } from "../src/lib/worker/uptime.ts";

const job = process.argv[2];

async function importBook() {
  const path = process.env.DESK_BOOK || "data/desk-book.json";
  const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<BookFile>;
  const book: BookFile = {
    tickets: Array.isArray(parsed.tickets) ? parsed.tickets : [],
    checked: Array.isArray(parsed.checked) ? parsed.checked : [],
    jobs: parsed.jobs ?? {},
  };
  const imported = await pgImportBook(book);
  console.log(JSON.stringify({ job: "import", path, ...imported, ticketsInFile: book.tickets.length }));
}

async function main() {
  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error("DATABASE_URL is required. The independent jobs do not use the preview file store.");
  }
  if (job === "scan" || job === "settle" || job === "health") {
    const startedAt = new Date();
    try {
      if (job === "scan") {
        const row = await runAutoBet();
        await recordJobRun({ name: "scan", startedAt, ok: true, note: row.note });
        console.log(JSON.stringify({ job: "scan", ...row }));
        return;
      }
      if (job === "settle") {
        const note = await runSettlement();
        await recordJobRun({ name: "settle", startedAt, ok: true, note });
        console.log(JSON.stringify({ job: "settle", note }));
        return;
      }
      const note = await runHealth();
      await recordJobRun({ name: "health", startedAt, ok: true, note });
      console.log(JSON.stringify({ job: "health", note }));
      return;
    } catch (err) {
      const message = err instanceof Error ? err.message : "failed";
      await recordJobRun({ name: job, startedAt, ok: false, note: message, error: message });
      throw err;
    }
  }
  if (job === "import") {
    await importBook();
    return;
  }
  throw new Error("usage: tsx scripts/run-job.ts scan|settle|health|import");
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pgClose();
  });
