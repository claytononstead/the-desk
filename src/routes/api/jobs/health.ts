import { createFileRoute } from "@tanstack/react-router";
import { runHealth } from "@/lib/worker/health";
import { mirrorBook } from "@/lib/worker/mirror";

export const Route = createFileRoute("/api/jobs/health")({
  server: {
    handlers: {
      GET: async () => {
        const note = await runHealth();
        await mirrorBook();
        return Response.json({ job: "health", note });
      },
    },
  },
});
