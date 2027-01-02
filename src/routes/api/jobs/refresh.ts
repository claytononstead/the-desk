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

          const failed = result.sources.filter((source) => !source.ok);
          const note = result.sources
            .map((source) => `${source.source}: ${source.ok ? `ok (${source.count})` : `failed (${source.error})`} · last good ${source.lastGoodAt ?? "none"}`)
            .join("; ");

          await recordJobRun({
            name: "refresh",
            startedAt,
            ok: result.ok,
            note,
            error: failed.length ? failed.map((source) => `${source.source}: ${source.error}`).join("; ") : null,
          });

          return Response.json(
            { ...result, note },
            { status: result.ok ? 200 : 503 },
          );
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
