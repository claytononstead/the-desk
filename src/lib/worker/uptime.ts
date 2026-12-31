import pg from "pg";

export type JobRun = {
  id: number;
  name: string;
  startedAt: string;
  finishedAt: string;
  ok: boolean;
  note: string;
  error: string | null;
};

export type WorkerWindow = {
  runs: number;
  successes: number;
  failures: number;
  successRate: number | null;
  expected: number;
  missed: number;
  gaps: { after: string; before: string; hours: number }[];
  lastRunAt: string | null;
  lastOk: boolean | null;
  lastNote: string | null;
};

export type UptimeReport = {
  generatedAt: string;
  intervalMs: number;
  scan: { h24: WorkerWindow; d7: WorkerWindow };
  settle: { h24: WorkerWindow; d7: WorkerWindow };
  health: { h24: WorkerWindow; d7: WorkerWindow };
  history: JobRun[];
};

export function jobIntervalMs(): number {
  const raw = Number(process.env.JOB_INTERVAL_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 2 * 60 * 60 * 1000;
}

function pool() {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;
  return new pg.Pool({ connectionString: url, max: 1 });
}

export async function recordJobRun(input: {
  name: "scan" | "settle" | "health";
  startedAt: Date;
  ok: boolean;
  note: string;
  error?: string | null;
}): Promise<void> {
  const db = pool();
  if (!db) return;
  try {
    await db.query(
      `insert into job_runs (name, started_at, finished_at, ok, note, error)
       values ($1, $2, now(), $3, $4, $5)`,
      [input.name, input.startedAt.toISOString(), input.ok, input.note, input.error ?? null],
    );
  } finally {
    await db.end();
  }
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function windowStats(runs: JobRun[], windowMs: number, intervalMs: number, now: number): WorkerWindow {
  const start = now - windowMs;
  const rows = runs.filter((row) => new Date(row.finishedAt).getTime() >= start);
  const successes = rows.filter((row) => row.ok).length;
  const failures = rows.length - successes;
  const expected = Math.max(1, Math.floor(windowMs / intervalMs));
  const gaps: WorkerWindow["gaps"] = [];
  const ordered = [...rows].sort((a, b) => new Date(a.finishedAt).getTime() - new Date(b.finishedAt).getTime());
  for (let i = 1; i < ordered.length; i += 1) {
    const prev = new Date(ordered[i - 1].finishedAt).getTime();
    const next = new Date(ordered[i].finishedAt).getTime();
    const delta = next - prev;
    if (delta > intervalMs * 1.5) {
      gaps.push({
        after: ordered[i - 1].finishedAt,
        before: ordered[i].finishedAt,
        hours: Math.round((delta / 3_600_000) * 10) / 10,
      });
    }
  }
  const last = ordered[ordered.length - 1] ?? runs[0] ?? null;
  if (last) {
    const since = now - new Date(last.finishedAt).getTime();
    if (since > intervalMs * 1.5) {
      gaps.push({
        after: last.finishedAt,
        before: new Date(now).toISOString(),
        hours: Math.round((since / 3_600_000) * 10) / 10,
      });
    }
  } else if (windowMs >= intervalMs) {
    gaps.push({
      after: new Date(start).toISOString(),
      before: new Date(now).toISOString(),
      hours: Math.round((windowMs / 3_600_000) * 10) / 10,
    });
  }
  return {
    runs: rows.length,
    successes,
    failures,
    successRate: rows.length ? Math.round((successes / rows.length) * 1000) / 10 : null,
    expected,
    missed: Math.max(0, expected - rows.length),
    gaps,
    lastRunAt: last?.finishedAt ?? null,
    lastOk: last?.ok ?? null,
    lastNote: last?.note ?? null,
  };
}

export async function loadUptimeReport(): Promise<UptimeReport> {
  const now = Date.now();
  const intervalMs = jobIntervalMs();
  const empty: JobRun[] = [];
  const db = pool();
  let history = empty;
  if (db) {
    try {
      const result = await db.query<{
        id: string | number;
        name: string;
        started_at: Date | string;
        finished_at: Date | string;
        ok: boolean;
        note: string;
        error: string | null;
      }>(
        `select id, name, started_at, finished_at, ok, note, error
         from job_runs
         where finished_at >= now() - interval '7 days'
         order by finished_at desc
         limit 400`,
      );
      history = result.rows.map((row) => ({
        id: Number(row.id),
        name: row.name,
        startedAt: iso(row.started_at),
        finishedAt: iso(row.finished_at),
        ok: row.ok,
        note: row.note,
        error: row.error,
      }));
    } finally {
      await db.end();
    }
  }
  const of = (name: string) => history.filter((row) => row.name === name);
  return {
    generatedAt: new Date(now).toISOString(),
    intervalMs,
    scan: {
      h24: windowStats(of("scan"), 24 * 60 * 60 * 1000, intervalMs, now),
      d7: windowStats(of("scan"), 7 * 24 * 60 * 60 * 1000, intervalMs, now),
    },
    settle: {
      h24: windowStats(of("settle"), 24 * 60 * 60 * 1000, intervalMs, now),
      d7: windowStats(of("settle"), 7 * 24 * 60 * 60 * 1000, intervalMs, now),
    },
    health: {
      h24: windowStats(of("health"), 24 * 60 * 60 * 1000, intervalMs, now),
      d7: windowStats(of("health"), 7 * 24 * 60 * 60 * 1000, intervalMs, now),
    },
    history: history.slice(0, 40),
  };
}

export function uptimeNote(report: UptimeReport): string {
  const scan = report.scan.h24;
  const settle = report.settle.h24;
  const scanRate = scan.successRate == null ? "n/a" : `${scan.successRate}%`;
  const settleRate = settle.successRate == null ? "n/a" : `${settle.successRate}%`;
  return `Scan last ${scan.lastRunAt ?? "never"} · 24h ${scan.runs}/${scan.expected} runs · ${scanRate} ok · ${scan.missed} missed. Settlement last ${settle.lastRunAt ?? "never"} · 24h ${settle.runs}/${settle.expected} runs · ${settleRate} ok · ${settle.missed} missed.`;
}
