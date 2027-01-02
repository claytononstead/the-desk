
import pg from "pg";
import { createHash, randomUUID } from "node:crypto";

/** Save the latest successful feed and preserve a historical snapshot. */
export async function saveFeedSnapshot(
  name: string,
  payload: unknown,
): Promise<void> {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error("DATABASE_URL is not configured");

  const json = JSON.stringify(payload);
  const checksum = createHash("sha256").update(json).digest("hex");
  const db = new pg.Pool({ connectionString: url, max: 1 });

  try {
    await db.query("BEGIN");

    await db.query(
      `insert into desk_kv (key, value, updated_at)
       values ($1, $2, now())
       on conflict (key) do update
       set value = excluded.value, updated_at = now()`,
      [`feed:${name}`, json],
    );

    await db.query(
      `insert into desk_snapshots (id, source, payload, checksum)
       values ($1, $2, $3::jsonb, $4)`,
      [randomUUID(), name, json, checksum],
    );

    await db.query("COMMIT");
  } catch (err) {
    await db.query("ROLLBACK").catch(() => {});
    console.error(
      "[desk] feed snapshot failed",
      name,
      err instanceof Error ? err.message : err,
    );
    throw err;
  } finally {
    await db.end();
  }
}

/** Load the latest saved feed from Neon. */
export async function loadFeedSnapshot<T = unknown>(
  name: string,
): Promise<T | null> {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;

  const db = new pg.Pool({ connectionString: url, max: 1 });

  try {
    const result = await db.query<{ value: string }>(
      `select value from desk_kv where key = $1`,
      [`feed:${name}`],
    );

    if (!result.rows.length) return null;

    return JSON.parse(result.rows[0].value) as T;
  } finally {
    await db.end();
  }
}
