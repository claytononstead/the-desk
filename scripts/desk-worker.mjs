import { writeFileSync } from "node:fs";

const FILE = "/tmp/desk-worker.json";
const startedAt = new Date().toISOString();
let beats = 0;
let scans = 0;
let skipped = 0;
let simsRun = 0;
const seen = new Set();
const opportunities = [];

async function scan() {
  scans += 1;
  try {
    const response = await fetch("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard", {
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return { ok: false, waiting: 0, names: [] };
    const data = await response.json();
    const names = [];
    for (const event of data.events ?? []) {
      const game = event.competitions?.[0];
      const state = game?.status?.type?.state;
      const odds = game?.odds?.[0];
      const priced = odds && (odds.spread != null || odds.overUnder != null || odds.moneyline != null);
      if (state === "pre" && priced) names.push(String(event.shortName || event.name || "Game"));
    }
    return { ok: true, waiting: names.length, names: names.slice(0, 4) };
  } catch {
    return { ok: false, waiting: 0, names: [] };
  }
}

async function beat() {
  beats += 1;
  const result = await scan();
  let held = false;
  if (!result.ok || result.waiting === 0) {
    skipped += 1;
  } else {
    const fresh = result.names.filter((name) => !seen.has(name));
    for (const name of fresh) {
      seen.add(name);
      opportunities.push(name);
    }
    held = fresh.length > 0;
    skipped += 1;
  }
  writeFileSync(
    FILE,
    JSON.stringify({
      startedAt,
      beatAt: new Date().toISOString(),
      beats,
      scans,
      simsRun,
      simsSkipped: skipped,
      waiting: result.waiting,
      opportunities: opportunities.slice(-4),
      scanOk: result.ok,
      simulated: false,
      note: held
        ? "A priced game is waiting. The simulation stays off on this loop. The betting rules were not changed."
        : "Scan only. No simulation. The betting rules were not changed.",
    }),
  );
}

await beat();
setInterval(() => {
  void beat();
}, 15000);
