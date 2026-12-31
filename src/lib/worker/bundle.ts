import { existsSync, readFileSync } from "node:fs";
import pg from "pg";
import { DATA_AS_OF, NBA_TEAMS, NFL_TEAMS } from "@/lib/sim/data";
import { DESK_BROWSER_KEYS, DESK_FILE_STORES } from "@/lib/desk/persist-keys";
import { checksumRows, sha256, type StoreChecksum } from "@/lib/worker/checksum";
import type { BookFile } from "@/lib/worker/store";
import { pgImportBook } from "@/lib/worker/store-pg";

export type DeskBundle = {
  version: 1;
  exportedAt: string;
  source: string;
  files: Record<string, unknown>;
  tables: Record<string, unknown[]>;
  browser: Record<string, string>;
  checksums: StoreChecksum[];
};

const DATA_TABLES = [
  "paper_tickets",
  "paper_checked",
  "job_beats",
  "job_runs",
  "desk_kv",
  "desk_snapshots",
  "user",
  "session",
  "account",
  "verification",
] as const;

function databaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error("DATABASE_URL is required to export or import the full desk bundle.");
  return url;
}

async function withPool<T>(fn: (pool: pg.Pool) => Promise<T>): Promise<T> {
  const pool = new pg.Pool({ connectionString: databaseUrl(), max: 1 });
  try {
    return await fn(pool);
  } finally {
    await pool.end();
  }
}

async function tableExists(pool: pg.Pool, name: string): Promise<boolean> {
  const result = await pool.query<{ exists: boolean }>(
    "select exists(select 1 from information_schema.tables where table_schema = 'public' and table_name = $1) as exists",
    [name],
  );
  return Boolean(result.rows[0]?.exists);
}

async function readTable(pool: pg.Pool, name: string): Promise<unknown[]> {
  if (!(await tableExists(pool, name))) return [];
  const order =
    name === "paper_tickets"
      ? "id"
      : name === "paper_checked"
        ? "game_id"
        : name === "job_beats" || name === "desk_kv"
          ? name === "job_beats"
            ? "name"
            : "key"
          : name === "desk_snapshots"
            ? "id"
            : "id";
  const quoted = name === "user" || name === "session" || name === "account" || name === "verification" ? `"${name}"` : name;
  const result = await pool.query(`select * from ${quoted} order by ${order} asc`);
  return result.rows;
}

function readJsonFile(path: string): unknown | null {
  try {
    if (!existsSync(path)) return null;
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

export async function exportBundle(source = "local"): Promise<DeskBundle> {
  return withPool(async (pool) => {
    const files: Record<string, unknown> = {};
    for (const store of DESK_FILE_STORES) {
      const value = readJsonFile(store.path) ?? (store.path.startsWith("data/") ? readJsonFile(`/workspace/${store.path}`) : null);
      if (value != null) files[store.path] = value;
    }
    const tables: Record<string, unknown[]> = {};
    for (const name of DATA_TABLES) tables[name] = await readTable(pool, name);
    const browser: Record<string, string> = {};
    for (const row of tables.desk_kv as { key: string; value: string }[]) {
      if (DESK_BROWSER_KEYS.includes(row.key as (typeof DESK_BROWSER_KEYS)[number])) browser[row.key] = row.value;
    }
    files["ratings-snapshot"] = { asOf: DATA_AS_OF, nba: NBA_TEAMS, nfl: NFL_TEAMS };
    const checksums: StoreChecksum[] = [
      ...Object.entries(files).map(([name, value]) => checksumRows(`file:${name}`, Array.isArray(value) ? value : [value])),
      ...Object.entries(tables).map(([name, rows]) => checksumRows(`table:${name}`, rows)),
      ...Object.entries(browser).map(([name, value]) => checksumRows(`browser:${name}`, [value])),
    ];
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      source,
      files,
      tables,
      browser,
      checksums,
    };
  });
}

async function upsertKv(pool: pg.Pool, key: string, value: string) {
  await pool.query(
    `insert into desk_kv (key, value, updated_at) values ($1, $2, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [key, value],
  );
}

export async function importBundle(bundle: DeskBundle): Promise<DeskBundle> {
  const book = (bundle.files["data/desk-book.json"] ?? bundle.files["/workspace/data/desk-book.json"]) as BookFile | undefined;
  if (book?.tickets) await pgImportBook({ tickets: book.tickets ?? [], checked: book.checked ?? [], jobs: book.jobs ?? {} });

  const legacy = bundle.files["/tmp/desk-paper.json"] as { bets?: BookFile["tickets"] } | undefined;
  if (legacy?.bets?.length) {
    await pgImportBook({ tickets: legacy.bets, checked: [], jobs: {} });
  }

  await withPool(async (pool) => {
    for (const row of (bundle.tables.paper_tickets ?? []) as Record<string, unknown>[]) {
      await pool.query(
        `insert into paper_tickets (
           id, strategy, game_id, key, title, sport, model, american, stake, market, line, side, result, profit, settled_at, created_at
         ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15, coalesce($16, now()))
         on conflict (id) do update set
           result = coalesce(paper_tickets.result, excluded.result),
           profit = coalesce(paper_tickets.profit, excluded.profit),
           settled_at = coalesce(paper_tickets.settled_at, excluded.settled_at)`,
        [
          row.id,
          row.strategy,
          row.game_id ?? row.gameId,
          row.key,
          row.title,
          row.sport,
          row.model,
          row.american,
          row.stake,
          row.market,
          row.line,
          row.side,
          row.result,
          row.profit,
          row.settled_at ?? null,
          row.created_at ?? null,
        ],
      );
    }
    for (const row of (bundle.tables.paper_checked ?? []) as { game_id?: string; gameId?: string }[]) {
      const gameId = row.game_id ?? row.gameId;
      if (gameId) await pool.query("insert into paper_checked (game_id) values ($1) on conflict do nothing", [gameId]);
    }
    for (const row of (bundle.tables.job_runs ?? []) as {
      name: string;
      started_at?: string;
      startedAt?: string;
      finished_at?: string;
      finishedAt?: string;
      ok: boolean;
      note: string;
      error?: string | null;
    }[]) {
      await pool.query(
        `insert into job_runs (name, started_at, finished_at, ok, note, error)
         values ($1, $2, $3, $4, $5, $6)`,
        [row.name, row.started_at ?? row.startedAt, row.finished_at ?? row.finishedAt, row.ok, row.note, row.error ?? null],
      );
    }
    for (const row of (bundle.tables.job_beats ?? []) as { name: string; beat_at?: string; beatAt?: string; note: string }[]) {
      await pool.query(
        `insert into job_beats (name, beat_at, note) values ($1, $2, $3)
         on conflict (name) do update set beat_at = excluded.beat_at, note = excluded.note`,
        [row.name, row.beat_at ?? row.beatAt, row.note],
      );
    }
    for (const [key, value] of Object.entries(bundle.browser ?? {})) {
      await upsertKv(pool, key, value);
    }
    for (const row of (bundle.tables.desk_kv ?? []) as { key: string; value: string }[]) {
      await upsertKv(pool, row.key, row.value);
    }
    const worker = bundle.files["/tmp/desk-worker.json"];
    if (worker) await upsertKv(pool, "legacy-desk-worker", JSON.stringify(worker));
    const checksum = sha256(bundle);
    await pool.query(
      `insert into desk_snapshots (id, source, payload, checksum) values ($1, $2, $3::jsonb, $4)
       on conflict (id) do update set taken_at = now(), source = excluded.source, payload = excluded.payload, checksum = excluded.checksum`,
      [`import-${bundle.exportedAt}`, bundle.source, JSON.stringify(bundle), checksum],
    );
  });

  return exportBundle("after-import");
}

export async function verifyBundle(before: DeskBundle, after: DeskBundle): Promise<{ ok: boolean; lines: string[] }> {
  const lines: string[] = [];
  let ok = true;
  const beforeMap = new Map(before.checksums.map((row) => [row.name, row]));
  for (const row of after.checksums) {
    const prior = beforeMap.get(row.name);
    if (!prior) {
      lines.push(`${row.name}: after ${row.rows} rows ${row.checksum} (new store)`);
      continue;
    }
    const match = prior.rows === row.rows && prior.checksum === row.checksum;
    if (!match && row.name.startsWith("table:") && row.rows >= prior.rows) {
      lines.push(`${row.name}: before ${prior.rows}/${prior.checksum} after ${row.rows}/${row.checksum} (kept or added)`);
      continue;
    }
    if (!match) ok = false;
    lines.push(
      `${row.name}: before ${prior.rows}/${prior.checksum} after ${row.rows}/${row.checksum} ${match ? "MATCH" : "DIFF"}`,
    );
  }
  for (const key of DESK_BROWSER_KEYS) {
    const had = before.browser[key];
    const now = after.browser[key];
    if (had && had !== now) {
      ok = false;
      lines.push(`browser:${key}: DIFF`);
    } else if (had) {
      lines.push(`browser:${key}: MATCH`);
    }
  }
  return { ok, lines };
}
