import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMenItfResults } from "./itf-history.ts";

test("men's ITF history accepts ATP-tagged ITF singles with usable dates and surfaces", () => {
  const rows = parseMenItfResults({
    items: [
      { tour: "ATP", match_date: "2026-12-20", surface: "Hard", winner: { name: "Player One" }, loser: { name: "Player Two" } },
      { tour: "WTA", match_date: "2026-12-20", surface: "Hard", winner: { name: "Player Three" }, loser: { name: "Player Four" } },
      { tour: "ATP", match_date: "2026-12-20", surface: "Unknown", winner: { name: "Player Five" }, loser: { name: "Player Six" } },
    ],
  }, Date.parse("2026-11-15T00:00:00Z"));
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.winner, "Player One");
  assert.equal(rows[0]?.surface, "Hard");
});

test("men's ITF history excludes results older than the requested form window", () => {
  const rows = parseMenItfResults({
    items: [
      { tour: "ATP", match_date: "2026-11-14", surface: "Clay", winner: { name: "Player One" }, loser: { name: "Player Two" } },
      { tour: "ATP", match_date: "2026-11-15", surface: "Clay", winner: { name: "Player Three" }, loser: { name: "Player Four" } },
    ],
  }, Date.parse("2026-11-15T00:00:00Z"));
  assert.deepEqual(rows.map((row) => row.winner), ["Player Three"]);
});
