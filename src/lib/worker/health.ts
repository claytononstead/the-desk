import { bankrollOf, markJob, readBook } from "@/lib/worker/store";
import { loadUptimeReport, uptimeNote } from "@/lib/worker/uptime";

export function jobStaleMs(): number {
  const raw = Number(process.env.JOB_STALE_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 3 * 60 * 1000;
}

export async function runHealth(): Promise<string> {
  const book = await readBook();
  const now = Date.now();
  const staleMs = jobStaleMs();
  const age = (name: "scan" | "settle") => {
    const at = book.jobs[name]?.at;
    if (!at) return Number.POSITIVE_INFINITY;
    return now - new Date(at).getTime();
  };
  const scanAge = age("scan");
  const settleAge = age("settle");
  const fresh = (ms: number) => ms < staleMs;
  const open = book.tickets.filter((ticket) => ticket.result == null).length;
  const scan = fresh(scanAge) ? "Scan is running." : "Scan has not reported.";
  const settle = fresh(settleAge) ? "Settlement is running." : "Settlement has not reported.";
  const report = await loadUptimeReport();
  const note = `${scan} ${settle} ${open} open. Bankroll $${bankrollOf(book.tickets)}. ${uptimeNote(report)}`;
  await markJob("health", note);
  return note;
}
