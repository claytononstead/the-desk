import { createFileRoute } from "@tanstack/react-router";
import { mirrorBook } from "@/lib/worker/mirror";
import { runSettlement } from "@/lib/worker/settle";

export const Route = createFileRoute("/api/jobs/settle")({
  server: {
    handlers: {
      GET: async () => {
        const note = await runSettlement();
        await mirrorBook();
        return Response.json({ job: "settle", note });
      },
    },
  },
});
