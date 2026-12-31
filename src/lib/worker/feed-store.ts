import pg from "pg";

/** Keep the last successful live-feed payload so a migration can carry it. */
export async function saveFeedSnapshot(name: string, payload: unknown): Promise<void> {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return;
  const db = new pg.Pool({ connectionString: url, max: 1 });
  try {
    await db.query(
      `insert into desk_kv (key, value, updated_at) values ($1, $2, now())
       on conflict (key) do update set value = excluded.value, updated_at = now()`,
      [`feed:${name}`, JSON.stringify(payload)],
    );
  } catch (err) {
    console.error("[desk] feed snapshot failed", name, err instanceof Error ? err.message : err);
  } finally {
    await db.end();
  }
}
