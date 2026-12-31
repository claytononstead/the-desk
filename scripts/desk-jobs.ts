import { runAutoBet } from "../src/lib/worker/auto.ts";
import { runHealth } from "../src/lib/worker/health.ts";
import { runSettlement } from "../src/lib/worker/settle.ts";

async function forever(label: string, fn: () => Promise<string>) {
  for (;;) {
    const started = Date.now();
    try {
      console.log(new Date().toISOString(), label, await fn());
    } catch (err) {
      console.log(new Date().toISOString(), label, err instanceof Error ? err.message : "failed");
    }
    const left = 60_000 - (Date.now() - started);
    await new Promise((resolve) => setTimeout(resolve, Math.max(1000, left)));
  }
}

void forever("settle", runSettlement);
void forever("scan", () => runAutoBet().then((row) => row.note));
void forever("health", runHealth);
