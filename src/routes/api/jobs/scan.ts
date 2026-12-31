import { createFileRoute } from "@tanstack/react-router";
import { runAutoBet } from "@/lib/worker/auto";
import { mirrorBook } from "@/lib/worker/mirror";

export const Route = createFileRoute("/api/jobs/scan")({
  server: {
    handlers: {
      GET: async () => {
        const row = await runAutoBet();
        await mirrorBook();
        return Response.json({ job: "scan", ...row });
      },
    },
  },
});
