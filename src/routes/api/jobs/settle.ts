import { createFileRoute } from "@tanstack/react-router";
import { jobDenied, jobRequestAllowed } from "@/lib/worker/job-auth";
import { runSettlement } from "@/lib/worker/settle";
import { recordJobRun } from "@/lib/worker/uptime";

export const Route = createFileRoute("/api/jobs/settle")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!jobRequestAllowed(request)) return jobDenied();
        const startedAt = new Date();
        try {
          const note = await runSettlement();
          await recordJobRun({ name: "settle", startedAt, ok: true, note });
          return Response.json({ job: "settle", note });
        } catch (err) {
          const message = err instanceof Error ? err.message : "failed";
          await recordJobRun({ name: "settle", startedAt, ok: false, note: message, error: message });
          throw err;
        }
      },
    },
  },
});
