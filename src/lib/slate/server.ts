import { createServerFn } from "@tanstack/react-start";
import { buildForm, buildProps, buildSlate, type SlateSport } from "./build";
import { buildTennis } from "./tennis";
import { buildCollege } from "./ncaab";
import { boxLines, recentLog } from "./player-log";
import { gradeTennisCalls } from "./tennis-grade";
import { nhlEdges } from "@/lib/desk/nhl-rank";
import { saveFeedSnapshot } from "@/lib/worker/feed-store";

export const loadLogs = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const ids = (data as { ids?: unknown[] } | null)?.ids ?? [];
    return { ids: [...new Set(ids.map(String).filter(Boolean))].slice(0, 15) };
  })
  .handler(async ({ data }) => {
    const logs: Record<string, { pts: number; reb: number; ast: number; minutes: number; opp: string }[]> = {};
    const results = await Promise.all(
      data.ids.map(async (id) => [id, await recentLog(id)] as const),
    );
    for (const [id, rows] of results) logs[id] = rows;
    await saveFeedSnapshot("player-logs", logs);
    return logs;
  });

export const loadTennis = createServerFn({ method: "POST" }).handler(async () => {
  const slate = await buildTennis();
  await saveFeedSnapshot("tennis", slate);
  return slate;
});

export const loadCollege = createServerFn({ method: "POST" }).handler(async () => {
  const slate = await buildCollege();
  await saveFeedSnapshot("college", slate);
  return slate;
});

export const loadNhlEdges = createServerFn({ method: "POST" }).handler(async () => {
  const edges = await nhlEdges();
  await saveFeedSnapshot("nhl-edges", edges);
  return edges;
});

export const gradeTennis = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const calls = (data as { calls?: { id?: string; pick?: string }[] } | null)?.calls ?? [];
    return {
      calls: calls
        .map((row) => ({ id: String(row.id ?? ""), pick: String(row.pick ?? "") }))
        .filter((row) => row.id && row.pick)
        .slice(0, 12),
    };
  })
  .handler(async ({ data }) => gradeTennisCalls(data.calls));


  export const loadLogs = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const ids = (data as { ids?: unknown[] } | null)?.ids ?? [];
    return { ids: ids.map(String).filter(Boolean).slice(0, 15) };
  })
  .handler(async ({ data }) => {
    const logs: Record<string, { pts: number; reb: number; ast: number; minutes: number; opp: string }[]> = {};
    for (const id of data.ids) logs[id] = await recentLog(id);
    await saveFeedSnapshot("player-logs", logs);
    return logs;
  });

export const loadBoxes = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const ids = (data as { ids?: unknown[] } | null)?.ids ?? [];
    return { ids: ids.map(String).filter(Boolean).slice(0, 6) };
  })
  .handler(async ({ data }) => {
    const boxes: Record<string, { name: string; pts: number; reb: number; ast: number }[]> = {};
    for (const id of data.ids) boxes[id] = await boxLines(id);
    return boxes;
  });

function readGame(data: unknown) {
  const row = data as {
    sport?: string;
    eventId?: string;
    homeId?: string;
    awayId?: string;
    homeAbbr?: string;
    awayAbbr?: string;
  };
  if (row.sport !== "nba" && row.sport !== "nfl" && row.sport !== "nhl") throw new Error("Missing sport");
  if (!row.eventId) throw new Error("Missing game");
  return {
    sport: row.sport as SlateSport,
    eventId: String(row.eventId),
    homeId: String(row.homeId ?? ""),
    awayId: String(row.awayId ?? ""),
    homeAbbr: String(row.homeAbbr ?? ""),
    awayAbbr: String(row.awayAbbr ?? ""),
  };
}

export const loadForm = createServerFn({ method: "POST" })
  .validator(readGame)
  .handler(async ({ data }) => buildForm(data));

export const loadProps = createServerFn({ method: "POST" })
  .validator(readGame)
  .handler(async ({ data }) => {
    const pack = await buildProps(data);
    await saveFeedSnapshot(`props-${data.eventId}`, pack);
    return pack;
  });

export const loadCard = createServerFn({ method: "POST" })
  .validator(readGame)
  .handler(async ({ data }) => {
    const form = await buildForm(data);
    const pack = await buildProps(data);
    await saveFeedSnapshot(`card-${data.eventId}`, { form, pack });
    return { form, pack };
  });

