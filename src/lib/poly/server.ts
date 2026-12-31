import { createServerFn } from "@tanstack/react-start";
import { buildEdgeBoard } from "./scan";

export const loadEdgeBoard = createServerFn({ method: "POST" })
  .validator((data: unknown) => ({ fresh: Boolean((data as { fresh?: boolean } | null)?.fresh) }))
  .handler(async ({ data }) => buildEdgeBoard(data.fresh));
