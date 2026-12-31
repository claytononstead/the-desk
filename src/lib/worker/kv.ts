import { createServerFn } from "@tanstack/react-start";
import pg from "pg";
import { DESK_BROWSER_KEYS } from "@/lib/desk/persist-keys";

function pool() {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;
  return new pg.Pool({ connectionString: url, max: 1 });
}

export const loadDeskKv = createServerFn({ method: "POST" }).handler(async (): Promise<Record<string, string>> => {
  const db = pool();
  if (!db) return {};
  try {
    const result = await db.query<{ key: string; value: string }>("select key, value from desk_kv");
    return Object.fromEntries(result.rows.map((row) => [row.key, row.value]));
  } finally {
    await db.end();
  }
});

export const saveDeskKv = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const row = data as { key?: string; value?: string } | null;
    const key = String(row?.key ?? "");
    if (!DESK_BROWSER_KEYS.includes(key as (typeof DESK_BROWSER_KEYS)[number]) && key !== "legacy-desk-worker") {
      throw new Error("Unknown desk key");
    }
    return { key, value: String(row?.value ?? "") };
  })
  .handler(async ({ data }) => {
    const db = pool();
    if (!db) return { saved: false };
    try {
      await db.query(
        `insert into desk_kv (key, value, updated_at) values ($1, $2, now())
         on conflict (key) do update set value = excluded.value, updated_at = now()`,
        [data.key, data.value],
      );
      return { saved: true };
    } finally {
      await db.end();
    }
  });
