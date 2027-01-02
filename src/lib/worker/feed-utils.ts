export function createConcurrencyLimiter(limit: number) {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error("Concurrency limit must be a positive integer");
  }
  let active = 0;
  const waiting: (() => void)[] = [];

  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active >= limit) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else {
      active += 1;
    }
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  };
}

export async function withSingleRetry<T>(
  task: () => Promise<T>,
  delayMs = 500,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  try {
    return await task();
  } catch {
    await sleep(delayMs);
    return task();
  }
}

export function snapshotTimestamp(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const refreshedAt = (value as Record<string, unknown>).refreshedAt;
  if (typeof refreshedAt !== "string") return null;
  const timestamp = Date.parse(refreshedAt);
  return Number.isFinite(timestamp) && timestamp <= Date.now() ? refreshedAt : null;
}
