import { createFileRoute } from "@tanstack/react-router";
import { runAutoBet } from "@/lib/worker/auto";
import { jobDenied, jobRequestAllowed } from "@/lib/worker/job-auth";
import { recordJobRun } from "@/lib/worker/uptime";

export const Route = createFileRoute("/api/jobs/scan")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!jobRequestAllowed(request)) return jobDenied();
        const startedAt = new Date();
        try {
          const row = await runAutoBet();
          await recordJobRun({ name: "scan", startedAt, ok: true, note: row.note });
          return Response.json({ job: "scan", ...row });
        } catch (err) {
          const message = err instanceof Error ? err.message : "failed";
          await recordJobRun({ name: "scan", startedAt, ok: false, note: message, error: message });
          throw err;
        }
      },
    },
  },
});
