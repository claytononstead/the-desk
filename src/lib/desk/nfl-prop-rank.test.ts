import test from "node:test";
import assert from "node:assert/strict";
import { nflMarketStat, parseNflGameLog } from "./nfl-prop-rank.ts";

function gameLog(labels: string[], stats: unknown[]) {
  return {
    labels,
    seasonTypes: [{ displayName: "Regular Season", categories: [{ events: [{ eventId: "g1", stats }] }] }],
    events: { g1: { gameDate: "2026-12-28", opponent: { abbreviation: "DAL" } } },
  };
}

test("NFL gamelog maps quarterback columns without treating other positions as pass stats", () => {
  const rows = parseNflGameLog(gameLog(["CMP", "ATT", "YDS", "CMP%", "TD", "INT"], [24, 36, 281, 66.7, 2, 1]), "QB");
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.completions, 24);
  assert.equal(rows[0]?.passAttempts, 36);
  assert.equal(rows[0]?.passYds, 281);
  assert.equal(rows[0]?.passTds, 2);
  assert.equal(rows[0]?.interceptions, 1);
  assert.equal(rows[0]?.rushYds, null);
});

test("NFL gamelog disambiguates running back rushing and receiving yards", () => {
  const rows = parseNflGameLog(
    gameLog(["CAR", "YDS", "AVG", "LNG", "TD", "REC", "TGT", "YDS", "AVG", "LNG", "TD"], [18, 94, 5.2, 22, 1, 4, 5, 31, 7.8, 14, 0]),
    "RB",
  );
  assert.equal(rows[0]?.rushAttempts, 18);
  assert.equal(rows[0]?.rushYds, 94);
  assert.equal(rows[0]?.rushTds, 1);
  assert.equal(rows[0]?.receptions, 4);
  assert.equal(rows[0]?.targets, 5);
  assert.equal(rows[0]?.recYds, 31);
  assert.equal(rows[0]?.recTds, 0);
});

test("NFL receiving markets map to their exact statistic and touchdowns are flagged as volatile", () => {
  assert.deepEqual(nflMarketStat("Receiving Yards"), { key: "recYds", touchdown: false });
  assert.deepEqual(nflMarketStat("Passing Touchdowns"), { key: "passTds", touchdown: true });
  assert.deepEqual(nflMarketStat("Rushing Attempts"), { key: "rushAttempts", touchdown: false });
  assert.equal(nflMarketStat("Longest Reception"), null);
});
