import { createFileRoute } from "@tanstack/react-router";
import { loadUptimeReport } from "@/lib/worker/uptime";

export const Route = createFileRoute("/api/jobs/uptime")({
  server: {
    handlers: {
      GET: async () => Response.json(await loadUptimeReport()),
    },
  },
});
