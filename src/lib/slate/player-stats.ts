export const NBA_PLAYER_STATS_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export function expectedNbaSeason(now = Date.now()): string {
  const date = new Date(now);
  const year = date.getUTCFullYear();
  const startYear = date.getUTCMonth() >= 6 ? year : year - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

export function isNbaPlayerStatsSnapshotFresh(
  value: unknown,
  now = Date.now(),
  maxAgeMs = NBA_PLAYER_STATS_MAX_AGE_MS,
): boolean {
  if (!value || typeof value !== "object" || !Number.isFinite(now)) return false;
  const snapshot = value as Record<string, unknown>;
  if (
    snapshot.sport !== "nba" ||
    snapshot.season !== expectedNbaSeason(now) ||
    typeof snapshot.refreshedAt !== "string" ||
    !Number.isInteger(snapshot.totalPlayers) ||
    (snapshot.totalPlayers as number) < 250 ||
    !Array.isArray(snapshot.players) ||
    snapshot.players.length !== snapshot.totalPlayers
  ) return false;
  const refreshedAt = Date.parse(snapshot.refreshedAt);
  const age = now - refreshedAt;
  return Number.isFinite(refreshedAt) && age >= 0 && age <= maxAgeMs;
}
