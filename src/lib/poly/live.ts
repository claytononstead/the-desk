export type LiveState = {
  eventStatus: string;
  scoreUpdatedAt: string;
  quoteUpdatedAt: string;
  bid: number;
  ask: number;
  receivedAt: string;
};

export type LiveGate = { eligible: boolean; reasons: string[]; quoteMid: number | null };

export function evaluateLiveGate(state: LiveState, now = Date.now(), maxStateAgeMs = 15_000, maxQuoteAgeMs = 5_000): LiveGate {
  const reasons: string[] = [];
  const status = state.eventStatus.toLowerCase();
  if (!["in progress", "live", "1", "2", "3", "4", "half", "period 1", "period 2", "period 3"].includes(status)) {
    reasons.push("Event status is not a recognized live state.");
  }
  const scoreAge = now - Date.parse(state.scoreUpdatedAt);
  const quoteAge = now - Date.parse(state.quoteUpdatedAt);
  const receivedAge = now - Date.parse(state.receivedAt);
  if (!Number.isFinite(scoreAge) || scoreAge < 0 || scoreAge > maxStateAgeMs) reasons.push("Live score/state is stale or has an invalid timestamp.");
  if (!Number.isFinite(quoteAge) || quoteAge < 0 || quoteAge > maxQuoteAgeMs) reasons.push("Order-book quote is stale or has an invalid timestamp.");
  if (!Number.isFinite(receivedAge) || receivedAge < 0 || receivedAge > maxQuoteAgeMs) reasons.push("Live update receipt is stale.");
  if (!Number.isFinite(state.bid) || !Number.isFinite(state.ask) || state.bid <= 0 || state.ask <= state.bid || state.ask >= 1) {
    reasons.push("Live order book is missing a valid two-sided quote.");
  }
  if (state.ask - state.bid > 0.05) reasons.push("Live spread exceeds the five-cent safety limit.");
  return {
    eligible: reasons.length === 0,
    reasons,
    quoteMid: reasons.some((reason) => reason.includes("order book")) ? null : (state.bid + state.ask) / 2,
  };
}
