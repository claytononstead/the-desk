import assert from "node:assert/strict";
import { test } from "node:test";
import { createConcurrencyLimiter, snapshotTimestamp, withSingleRetry } from "./feed-utils.ts";

test("ESPN request limiter never exceeds three concurrent requests", async () => {
  const limit = createConcurrencyLimiter(3);
  let active = 0;
  let maximum = 0;
  await Promise.all(Array.from({ length: 12 }, () => limit(async () => {
    active += 1;
    maximum = Math.max(maximum, active);
    await new Promise((resolve) => setTimeout(resolve, 2));
    active -= 1;
  })));
  assert.equal(maximum, 3);
});

test("feed request retry makes only one bounded retry", async () => {
  let attempts = 0;
  const value = await withSingleRetry(async () => {
    attempts += 1;
    if (attempts === 1) throw new Error("temporary failure");
    return "ok";
  }, 0, async () => {});
  assert.equal(value, "ok");
  assert.equal(attempts, 2);
  attempts = 0;
  await assert.rejects(withSingleRetry(async () => {
    attempts += 1;
    throw new Error("still failing");
  }, 0, async () => {}), /still failing/);
  assert.equal(attempts, 2);
});

test("failed or future snapshot timestamps are not reported as last-good", () => {
  const recent = new Date(Date.now() - 60_000).toISOString();
  assert.equal(snapshotTimestamp({ refreshedAt: recent }), recent);
  assert.equal(snapshotTimestamp({ refreshedAt: "not-a-date" }), null);
  assert.equal(snapshotTimestamp({ refreshedAt: "2099-01-01T00:00:00.000Z" }), null);
  assert.equal(snapshotTimestamp(null), null);
});
