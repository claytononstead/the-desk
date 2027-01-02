import { loadFeedSnapshot } from "@/lib/worker/feed-store";
import { createServerFn } from "@tanstack/react-start";
import { buildForm, buildProps, buildSlate, type SlateSport } from "./build";
import { buildTennis } from "./tennis";
import { buildCollege } from "./ncaab";
import { boxLines, recentLog } from "./player-log";
import { recentNflLog } from "@/lib/desk/nfl-prop-rank";
import { gradeTennisCalls } from "./tennis-grade";
import { nhlEdges } from "@/lib/desk/nhl-rank";
import { saveFeedSnapshot } from "@/lib/worker/feed-store";
import { isNbaPlayerStatsSnapshotFresh } from "./player-stats";

export const loadLogs = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const ids = (data as { ids?: unknown[] } | null)?.ids ?? [];
    return { ids: [...new Set(ids.map(String).filter(Boolean))].slice(0, 100) };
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
export const loadNflLogs = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const ids = (data as { ids?: unknown[] } | null)?.ids ?? [];
    return { ids: [...new Set(ids.map(String).filter(Boolean))].slice(0, 60) };
  })
  .handler(async ({ data }) => {
    const logs: Record<string, Awaited<ReturnType<typeof recentNflLog>>> = {};
    const queue = [...data.ids];
    const workers = Array.from({ length: Math.min(5, queue.length) }, async () => {
      while (queue.length) {
        const id = queue.shift();
        if (!id) continue;
        logs[id] = await recentNflLog(id);
      }
    });
    await Promise.all(workers);
    await saveFeedSnapshot("nfl-player-logs", logs);
    return logs;
  });

export const loadSlate = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const sport = (data as { sport?: unknown } | null)?.sport;
    if (sport !== "nba" && sport !== "nfl" && sport !== "nhl") {
      throw new Error("Missing sport");
    }
    return { sport: sport as SlateSport };
  })
  .handler(async ({ data }) => {
    const slate = await buildSlate(data.sport);
  await saveFeedSnapshot("slate", slate);
  return slate;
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




export const loadBoxes = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const ids = (data as { ids?: unknown[] } | null)?.ids ?? [];
    return { ids: ids.map(String).filter(Boolean).slice(0, 100) };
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

type NbaPlayerStatsSnapshot = {
  sport: "nba";
  source: string;
  season: string;
  refreshedAt: string;
  totalPlayers: number;
  players: {
    id: string;
    name: string;
    team: string;
    position: string;
    games: number;
    ppg: number;
    rpg: number;
    apg: number;
    spg: number;
    bpg: number;
  }[];
};

export const loadNbaPlayerStats = createServerFn({ method: "POST" })
  .handler(async () => {
    const snapshot = await loadFeedSnapshot<NbaPlayerStatsSnapshot>("nba-player-stats");
    return isNbaPlayerStatsSnapshotFresh(snapshot) ? snapshot : null;
  });
