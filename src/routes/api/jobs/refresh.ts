
import { refreshSportsFeeds } from "@/lib/worker/sports-feed";
import { recordJobRun } from "@/lib/worker/uptime";
import { jobRequestAllowed } from "@/lib/worker/auth";

export async function GET(request: Request): Promise<Response> {
  const startedAt = new Date();

  if (!jobRequestAllowed(request)) {
    return Response.json(
      { ok: false, error: "Unauthorized" },
      { status: 401 },
    );
  }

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
}
