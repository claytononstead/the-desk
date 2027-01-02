import assert from "node:assert/strict";
import { test } from "node:test";
import { windowStats, type JobRun } from "./uptime.ts";

const HOUR = 60 * 60 * 1000;
const INTERVAL = 2 * HOUR;

function run(id: number, finishedAt: number): JobRun {
  return {
    id,
    name: "scan",
    startedAt: new Date(finishedAt - 1000).toISOString(),
    finishedAt: new Date(finishedAt).toISOString(),
    ok: true,
    note: "ok",
    error: null,
  };
}

test("uptime does not count time before the first recorded run as missed", () => {
  const now = Date.UTC(2027, 0, 2, 6);
  const runs = Array.from({ length: 22 }, (_, index) =>
    run(index + 1, now - (21 - index) * INTERVAL),
  );

  const weekly = windowStats(runs, 7 * 24 * HOUR, INTERVAL, now);
  assert.equal(weekly.runs, 22);
  assert.equal(weekly.expected, 22);
  assert.equal(weekly.missed, 0);
});

test("uptime still counts a full window when the worker predates it", () => {
  const now = Date.UTC(2027, 0, 2, 6);
  const runs = Array.from({ length: 85 }, (_, index) =>
    run(index + 1, now - index * INTERVAL),
  );

  const weekly = windowStats(runs, 7 * 24 * HOUR, INTERVAL, now);
  assert.equal(weekly.expected, 85);
  assert.equal(weekly.missed, 0);
});

test("uptime reports no expected runs when no run has ever been recorded", () => {
  const now = Date.UTC(2027, 0, 2, 6);
  const weekly = windowStats([], 7 * 24 * HOUR, INTERVAL, now);
  assert.equal(weekly.expected, 0);
  assert.equal(weekly.missed, 0);
});
