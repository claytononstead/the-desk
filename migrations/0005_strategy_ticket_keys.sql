ALTER TABLE paper_tickets
DROP CONSTRAINT IF EXISTS paper_tickets_game_id_key_key;

ALTER TABLE paper_tickets
ADD CONSTRAINT paper_tickets_strategy_game_key_unique
UNIQUE (strategy, game_id, key);
