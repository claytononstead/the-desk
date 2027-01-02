CREATE TABLE IF NOT EXISTS prediction_price_snapshots (
  id BIGSERIAL PRIMARY KEY,
  prediction_id TEXT NOT NULL REFERENCES prediction_history(id) ON DELETE CASCADE,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  bid DOUBLE PRECISION NOT NULL,
  ask DOUBLE PRECISION NOT NULL,
  CHECK (bid >= 0 AND ask > bid AND ask < 1)
);

CREATE UNIQUE INDEX IF NOT EXISTS prediction_price_snapshot_minute_idx
  ON prediction_price_snapshots (prediction_id, date_trunc('minute', observed_at AT TIME ZONE 'UTC'));

CREATE INDEX IF NOT EXISTS prediction_price_snapshot_lookup_idx
  ON prediction_price_snapshots (prediction_id, observed_at DESC);
