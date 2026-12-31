import { NBA_BY_ID, NFL_BY_ID } from "./data.ts";
import { simulateNba } from "./nba.ts";
import { simulateNfl } from "./nfl.ts";
import type { PlayerInput, SideInput } from "./types.ts";

function nbaSide(id: string): SideInput {
  const t = NBA_BY_ID.get(id);
  if (!t) throw new Error(id);
  const players: PlayerInput[] = t.players.map((p) => ({
    name: p.name,
    pos: p.pos,
    availability: "in",
    ppg: p.ppg,
    rpg: p.rpg,
    apg: p.apg,
    off: p.off,
    def: p.def,
    passYds: 0,
    rushYds: 0,
    recYds: 0,
    receptions: 0,
    passTd: 0,
    rushTd: 0,
    recTd: 0,
  }));
  return { id, label: t.name, ortg: t.ortg, drtg: t.drtg, pace: t.pace, offEpa: 0, defEpa: 0, players };
}

function nflSide(id: string): SideInput {
  const t = NFL_BY_ID.get(id);
  if (!t) throw new Error(id);
  const players: PlayerInput[] = t.players.map((p) => ({
    name: p.name,
    pos: p.pos,
    availability: "in",
    ppg: 0,
    rpg: 0,
    apg: 0,
    off: p.off,
    def: 0,
    passYds: p.passYds,
    rushYds: p.rushYds,
    recYds: p.recYds,
    receptions: p.receptions,
    passTd: p.passTd,
    rushTd: p.rushTd,
    recTd: p.recTd,
  }));
  return { id, label: t.name, ortg: 0, drtg: 0, pace: 0, offEpa: t.offEpa, defEpa: t.defEpa, players };
}

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

const mirror = simulateNba({
  home: nbaSide("BOS"),
  away: { ...nbaSide("BOS"), label: "Celtics road", players: nbaSide("BOS").players.map((p) => ({ ...p })) },
  n: 1500,
  seed: 7,
  homeField: true,
  spread: null,
  totalLine: null,
});
const mirrorWin = mirror.homeWins / mirror.n;
console.log("mirror home win", mirrorWin.toFixed(3), "mean", mirror.meanHome.toFixed(1), mirror.meanAway.toFixed(1), "sd", mirror.marginSd.toFixed(1), "ms", mirror.ms);

const mismatch = simulateNba({
  home: nbaSide("SAS"),
  away: nbaSide("SAC"),
  n: 600,
  seed: 11,
  homeField: true,
  spread: -12.5,
  totalLine: 224.5,
});
console.log(
  "SAS-SAC",
  (mismatch.homeWins / mismatch.n).toFixed(3),
  mismatch.meanHome.toFixed(1),
  mismatch.meanAway.toFixed(1),
  "cover",
  (mismatch.homeCover / mismatch.n).toFixed(3),
  "over",
  (mismatch.over / mismatch.n).toFixed(3),
  "sd",
  mismatch.marginSd.toFixed(1),
  "wemby",
  mismatch.homePlayers[0]?.stats.map((s) => `${s.label} ${s.mean.toFixed(1)}`).join(" "),
);

const nfl = simulateNfl({
  home: nflSide("SF"),
  away: nflSide("ARI"),
  n: 500,
  seed: 3,
  homeField: true,
  spread: -7.5,
  totalLine: 47.5,
});
console.log(
  "SF-ARI",
  (nfl.homeWins / nfl.n).toFixed(3),
  nfl.meanHome.toFixed(1),
  nfl.meanAway.toFixed(1),
  "ties",
  nfl.ties,
  "sd",
  nfl.marginSd.toFixed(1),
  "ms",
  nfl.ms,
  "qb",
  nfl.homePlayers[0]?.stats.map((s) => `${s.label} ${s.mean.toFixed(1)}`).join(" "),
);

assert(mirrorWin > 0.54 && mirrorWin < 0.7, `home edge out of range ${mirrorWin}`);
assert(mirror.marginSd > 8 && mirror.marginSd < 18, `nba sd ${mirror.marginSd}`);
assert(mismatch.homeWins / mismatch.n > 0.75, "spurs should dominate kings");
assert(mismatch.awayWins > 5, "kings never upset");
assert(nfl.homeWins / nfl.n > 0.68, "49ers should beat cardinals");
assert(nfl.awayWins > 5, "cardinals never upset");
assert(nfl.marginSd > 8 && nfl.marginSd < 18, `nfl sd ${nfl.marginSd}`);
const luka = simulateNba({
  home: nbaSide("LAL"),
  away: nbaSide("BOS"),
  n: 300,
  seed: 2,
  homeField: true,
  spread: null,
  totalLine: null,
});
const lukaMean = luka.homePlayers.find((p) => p.name.startsWith("Luka"))?.stats[0]?.mean ?? 0;
console.log("Luka mean", lukaMean.toFixed(1), "game", luka.meanHome.toFixed(1), luka.meanAway.toFixed(1));
assert(lukaMean > 24 && lukaMean < 48, `luka pts ${lukaMean}`);
console.log("ok");
