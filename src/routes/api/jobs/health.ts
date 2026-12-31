import { createFileRoute } from "@tanstack/react-router";
import { jobDenied, jobRequestAllowed } from "@/lib/worker/job-auth";
import { runHealth } from "@/lib/worker/health";
import { recordJobRun } from "@/lib/worker/uptime";

export const Route = createFileRoute("/api/jobs/health")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!jobRequestAllowed(request)) return jobDenied();
        const startedAt = new Date();
        try {
          const note = await runHealth();
          await recordJobRun({ name: "health", startedAt, ok: true, note });
          return Response.json({ job: "health", note });
        } catch (err) {
          const message = err instanceof Error ? err.message : "failed";
          await recordJobRun({ name: "health", startedAt, ok: false, note: message, error: message });
          throw err;
        }
      },
    },
  },
});
