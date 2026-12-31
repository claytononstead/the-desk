create table if not exists paper_checked (
  game_id text primary key,
  checked_at timestamptz not null default now()
);
