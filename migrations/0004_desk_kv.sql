create table if not exists desk_kv (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create table if not exists desk_snapshots (
  id text primary key,
  taken_at timestamptz not null default now(),
  source text not null,
  payload jsonb not null,
  checksum text not null
);
