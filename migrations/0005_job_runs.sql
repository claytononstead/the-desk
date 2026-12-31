create table if not exists job_runs (
  id bigserial primary key,
  name text not null,
  started_at timestamptz not null,
  finished_at timestamptz not null default now(),
  ok boolean not null,
  note text not null default '',
  error text
);

create index if not exists job_runs_name_finished_idx on job_runs (name, finished_at desc);
