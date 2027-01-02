ALTER TABLE prediction_history
  ADD COLUMN IF NOT EXISTS raw_model_probability DOUBLE PRECISION;

-- Preserve the original uncalibrated forecast separately from the probability
-- shown to users. Existing rows remain NULL and are handled as legacy records.
