/** Shared secret for the optional HTTP job routes. CLI jobs do not use this. */
export function jobRequestAllowed(request: Request): boolean {
  const secret = (process.env.JOB_SECRET ?? process.env.CRON_SECRET)?.trim();
  if (!secret) {
    // Local simulation and the old preview loop can call the routes.
    // A public host must set JOB_SECRET so strangers cannot trigger jobs.
    return process.env.NODE_ENV !== "production";
  }
  const header = request.headers.get("authorization") ?? "";
  const bearer = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  const query = new URL(request.url).searchParams.get("secret") ?? "";
  return bearer === secret || query === secret;
}

export function jobDenied(): Response {
  return Response.json({ error: "Job secret required." }, { status: 401 });
}
