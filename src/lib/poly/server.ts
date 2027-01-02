import { createServerFn } from "@tanstack/react-start";
import { saveFeedSnapshot } from "@/lib/worker/feed-store";
import { buildEdgeBoard } from "./scan";

export const loadEdgeBoard = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({ fresh: Boolean((data as { fresh?: boolean } | null)?.fresh) }))
  .handler(async ({ data }) => {
    const board = await buildEdgeBoard(data.fresh);
    await saveFeedSnapshot("edge-board", board);
    return board;
  });

import { discoverPolymarketSports } from "./sports";

export const loadSportDiscovery = createServerFn({ method: "POST" }).handler(async () => {
  return discoverPolymarketSports();
});
