create table if not exists paper_tickets (
  id text primary key,
  strategy text not null,
  game_id text not null,
  key text not null,
  title text not null,
  sport text not null,
  model double precision not null,
  american integer not null,
  stake double precision not null,
  market text not null,
  line double precision,
  side text not null,
  result text,
  profit double precision,
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (game_id, key)
);

create table if not exists job_beats (
  name text primary key,
  beat_at timestamptz not null,
  note text not null default ''
);
