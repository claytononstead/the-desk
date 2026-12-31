import { bankrollOf, markJob, readBook } from "@/lib/worker/store";

export async function runHealth(): Promise<string> {
  const book = await readBook();
  const now = Date.now();
  const age = (name: "scan" | "settle") => {
    const at = book.jobs[name]?.at;
    if (!at) return Number.POSITIVE_INFINITY;
    return now - new Date(at).getTime();
  };
  const scanAge = age("scan");
  const settleAge = age("settle");
  const fresh = (ms: number) => ms < 3 * 60 * 1000;
  const open = book.tickets.filter((ticket) => ticket.result == null).length;
  const scan = fresh(scanAge) ? "Scan is running." : "Scan has not reported.";
  const settle = fresh(settleAge) ? "Settlement is running." : "Settlement has not reported.";
  const note = `${scan} ${settle} ${open} open. Bankroll $${bankrollOf(book.tickets)}.`;
  await markJob("health", note);
  return note;
}
