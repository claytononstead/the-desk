CREATE TABLE IF NOT EXISTS prediction_history (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  sport TEXT NOT NULL,
  game TEXT NOT NULL,
  market TEXT NOT NULL,
  side TEXT NOT NULL,
  line DOUBLE PRECISION,
  title TEXT NOT NULL,
  model_probability DOUBLE PRECISION NOT NULL,
  market_price DOUBLE PRECISION NOT NULL,
  recommended BOOLEAN NOT NULL DEFAULT FALSE,
  result TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  settled_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS prediction_history_identity_idx
  ON prediction_history (event_id, market, side, COALESCE(line, 0));

CREATE INDEX IF NOT EXISTS prediction_history_settlement_idx
  ON prediction_history (sport, market, result);

CREATE INDEX IF NOT EXISTS prediction_history_created_idx
  ON prediction_history (created_at);
