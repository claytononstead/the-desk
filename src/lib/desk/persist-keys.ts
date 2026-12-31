/** Every browser key The Desk writes. Used by backup, restore, and checksums. */
export const DESK_BROWSER_KEYS = [
  "desk-bankroll",
  "desk-price-watch-v1",
  "desk-ledger-v1",
  "desk-misses-v1",
  "desk-graded-v1",
  "desk-prop-calls-v1",
  "desk-prop-graded-v1",
  "desk-prop-watch-v1",
  "desk-parlay-v1",
  "desk-parlay-graded-v1",
  "the-desk-price-v1",
  "desk-calls-v1",
  "desk-nfl-track-v1",
  "desk-call-log-v1",
  "desk-paper-v1",
  "desk-tennis-v1",
] as const;

export type DeskBrowserKey = (typeof DESK_BROWSER_KEYS)[number];

export const DESK_FILE_STORES = [
  { id: "desk-book", path: "data/desk-book.json", note: "Server paper book, checked games, and job heartbeats from the preview." },
  { id: "desk-paper-legacy", path: "/tmp/desk-paper.json", note: "Older preview paper file, if the sandbox still has it." },
  { id: "desk-worker-legacy", path: "/tmp/desk-worker.json", note: "Older scan-only worker heartbeat, if present." },
] as const;
