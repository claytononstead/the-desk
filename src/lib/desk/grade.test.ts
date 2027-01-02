import assert from "node:assert/strict";
import { test } from "node:test";
import { calibration, gradeContract, type OpenBet } from "./grade.ts";

const moneyline = (side: "home" | "away"): OpenBet => ({
  id: `${side}-ml`,
  game: "Away @ Home",
  kind: "ml",
  line: null,
  side,
  contract: 0.55,
  title: `${side} moneyline`,
});

test("tied home and away moneylines grade as pushes", () => {
  assert.equal(gradeContract(moneyline("home"), 3, 3), "push");
  assert.equal(gradeContract(moneyline("away"), 3, 3), "push");
  assert.equal(gradeContract(moneyline("home"), 2, 3), true);
  assert.equal(gradeContract(moneyline("away"), 2, 3), false);
  assert.equal(gradeContract({ ...moneyline("home"), kind: "spread", line: 0 }, 3, 3), null);
});

test("calibration excludes pushes while preserving older graded records", () => {
  const rows = [
    { id: "hit", game: "A @ B", title: "Home ML", contract: 0.55, hit: true },
    { id: "miss", game: "C @ D", title: "Away ML", contract: 0.56, hit: false },
    { id: "push", game: "E @ F", title: "Home ML", contract: 0.57, hit: false, result: "push" as const },
  ];
  const band = calibration(rows).find((row) => row.label === "50–59%");
  assert.ok(band);
  assert.equal(band.n, 2);
  assert.equal(band.actual, 0.5);
  assert.ok(Math.abs(band.predicted - 0.555) < 1e-12);
});
