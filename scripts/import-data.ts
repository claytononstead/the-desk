import { readFileSync, writeFileSync } from "node:fs";
import { exportBundle, importBundle, verifyBundle, type DeskBundle } from "../src/lib/worker/bundle.ts";
import { pgImportBook } from "../src/lib/worker/store-pg.ts";
import type { BookFile } from "../src/lib/worker/store.ts";

const path = process.argv[2] || "data/desk-book.json";
const parsed = JSON.parse(readFileSync(path, "utf8")) as DeskBundle | BookFile;

function isBundle(value: DeskBundle | BookFile): value is DeskBundle {
  return "version" in value && "tables" in value;
}

const before = await exportBundle("before-import");
if (isBundle(parsed)) {
  await importBundle(parsed);
} else {
  await pgImportBook({
    tickets: Array.isArray(parsed.tickets) ? parsed.tickets : [],
    checked: Array.isArray(parsed.checked) ? parsed.checked : [],
    jobs: parsed.jobs ?? {},
  });
}
const after = await exportBundle("after-import");
const verdict = isBundle(parsed) ? await verifyBundle(parsed, after) : { ok: true, lines: after.checksums.map((row) => `${row.name}: ${row.rows} ${row.checksum}`) };
writeFileSync("data/desk-import-verify.json", JSON.stringify({ before: before.checksums, after: after.checksums, verdict }, null, 2));
console.log(JSON.stringify({ path, verdict }, null, 2));
if (!verdict.ok) process.exitCode = 1;
