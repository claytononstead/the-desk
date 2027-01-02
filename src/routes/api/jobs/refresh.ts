// Sports feed refresh endpoint
import { createFileRoute } from "@tanstack/react-router";
import { refreshSportsFeeds } from "@/lib/worker/sports-feed";
import { recordJobRun } from "@/lib/worker/uptime";
import { jobDenied, jobRequestAllowed } from "@/lib/worker/job-auth";

export const Route = createFileRoute("/api/jobs/refresh")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!jobRequestAllowed(request)) return jobDenied();

        const startedAt = new Date();

        try {
          const result = await refreshSportsFeeds();

          await recordJobRun({
            name: "refresh",
            startedAt,
            ok: true,
            note: `NBA teams: ${result.nbaTeams}; NFL teams: ${result.nflTeams}`,
          });

          return Response.json({
            ok: true,
            ...result,
          });
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "Unknown refresh error";

          await recordJobRun({
            name: "refresh",
            startedAt,
            ok: false,
            note: "Sports feed refresh failed",
            error: message,
          }).catch(() => {});

          return Response.json(
            { ok: false, error: message },
            { status: 500 },
          );
        }
      },
    },
  },
});
