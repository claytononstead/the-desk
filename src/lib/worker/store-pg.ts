import { walkForwardBacktest, type BacktestCall, type WalkForwardRow } from "@/lib/desk/backtest";
export type { WalkForwardRow } from "@/lib/desk/backtest";
import pg from "pg";
import type { PaperBet } from "@/lib/desk/paper";
import type { BookFile, JobName } from "@/lib/worker/store";

type TicketRow = {
  id: string;
  strategy: PaperBet["strategy"];
  game_id: string;
  key: string;
  title: string;
  sport: string;
  model: number | string;
  american: number | string;
  stake: number | string;
  market: PaperBet["market"];
  line: number | string | null;
  side: PaperBet["side"];
  result: PaperBet["result"];
  profit: number | string | null;
};

const globalRef = globalThis as typeof globalThis & { __deskPool__?: pg.Pool };

function pool(): pg.Pool {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error("DATABASE_URL is required for the Postgres paper book.");
  globalRef.__deskPool__ ??= new pg.Pool({ connectionString: url, max: 4 });
  return globalRef.__deskPool__;
}

function num(value: number | string | null | undefined): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function ticketFromRow(row: TicketRow): PaperBet {
  return {
    id: row.id,
    strategy: row.strategy,
    gameId: row.game_id,
    key: row.key,
    title: row.title,
    sport: row.sport,
    model: num(row.model) ?? 0,
    american: num(row.american) ?? 0,
    stake: num(row.stake) ?? 0,
    market: row.market,
    line: num(row.line),
    side: row.side,
    result: row.result,
    profit: num(row.profit),
  };
}

export async function pgReadBook(): Promise<BookFile> {
  const db = pool();
  const tickets = await db.query<TicketRow>(
    `select id, strategy, game_id, key, title, sport, model, american, stake, market, line, side, result, profit
     from paper_tickets order by created_at asc, id asc`,
  );
  const checked = await db.query<{ game_id: string }>("select game_id from paper_checked order by checked_at asc");
  const jobs = await db.query<{ name: JobName; beat_at: Date | string; note: string }>(
    "select name, beat_at, note from job_beats",
  );
  const book: BookFile = { tickets: tickets.rows.map(ticketFromRow), checked: checked.rows.map((row) => row.game_id), jobs: {} };
  for (const row of jobs.rows) {
    const at = row.beat_at instanceof Date ? row.beat_at.toISOString() : new Date(row.beat_at).toISOString();
    book.jobs[row.name] = { at, note: row.note };
  }
  return book;
}

export async function pgAddTicket(ticket: PaperBet): Promise<"added" | "duplicate"> {
  const db = pool();
  try {
    const inserted = await db.query(
      `insert into paper_tickets (
         id, strategy, game_id, key, title, sport, model, american, stake, market, line, side, result, profit
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       on conflict do nothing
       returning id`,
      [
        ticket.id,
        ticket.strategy,
        ticket.gameId,
        ticket.key,
        ticket.title,
        ticket.sport,
        ticket.model,
        ticket.american,
        ticket.stake,
        ticket.market,
        ticket.line,
        ticket.side,
        ticket.result,
        ticket.profit,
      ],
    );
    return inserted.rowCount ? "added" : "duplicate";
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "23505") return "duplicate";
    throw err;
  }
}

export async function pgSettleTicket(
  id: string,
  result: "hit" | "miss" | "push",
  profit: number,
): Promise<"settled" | "already"> {
  const db = pool();
  const updated = await db.query(
    `update paper_tickets
     set result = $2, profit = $3, settled_at = now()
     where id = $1 and result is null
     returning id`,
    [id, result, profit],
  );
  return updated.rowCount ? "settled" : "already";
}

export async function pgRememberChecked(gameId: string): Promise<void> {
  await pool().query("insert into paper_checked (game_id) values ($1) on conflict (game_id) do nothing", [gameId]);
}

export async function pgMarkJob(name: JobName, note: string): Promise<void> {
  await pool().query(
    `insert into job_beats (name, beat_at, note) values ($1, now(), $2)
     on conflict (name) do update set beat_at = excluded.beat_at, note = excluded.note`,
    [name, note],
  );
}

export async function pgImportBook(book: BookFile): Promise<{ tickets: number; checked: number; jobs: number }> {
  const db = pool();
  const client = await db.connect();
  try {
    await client.query("begin");
    let tickets = 0;
    for (const ticket of book.tickets) {
      const result = await client.query(
        `insert into paper_tickets (
           id, strategy, game_id, key, title, sport, model, american, stake, market, line, side, result, profit, settled_at
         ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         on conflict (id) do update set
           result = coalesce(paper_tickets.result, excluded.result),
           profit = coalesce(paper_tickets.profit, excluded.profit),
           settled_at = coalesce(paper_tickets.settled_at, excluded.settled_at)`,
        [
          ticket.id,
          ticket.strategy,
          ticket.gameId,
          ticket.key,
          ticket.title,
          ticket.sport,
          ticket.model,
          ticket.american,
          ticket.stake,
          ticket.market,
          ticket.line,
          ticket.side,
          ticket.result,
          ticket.profit,
          ticket.result ? new Date().toISOString() : null,
        ],
      );
      tickets += result.rowCount ?? 0;
    }
    let checked = 0;
    for (const gameId of book.checked) {
      const result = await client.query(
        "insert into paper_checked (game_id) values ($1) on conflict (game_id) do nothing",
        [gameId],
      );
      checked += result.rowCount ?? 0;
    }
    let jobs = 0;
    for (const [name, beat] of Object.entries(book.jobs)) {
      if (!beat) continue;
      await client.query(
        `insert into job_beats (name, beat_at, note) values ($1, $2, $3)
         on conflict (name) do update set beat_at = excluded.beat_at, note = excluded.note`,
        [name, beat.at, beat.note],
      );
      jobs += 1;
    }
    await client.query("commit");
    return { tickets, checked, jobs };
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}
export type PredictionRecord = {
  id: string;
  eventId: string;
  sport: string;
  game: string;
  market: string;
  side: string;
  line: number | null;
  title: string;
  modelProbability: number;
  rawModelProbability?: number;
  marketPrice: number;
  marketBid?: number;
  recommended: boolean;
  eventStart: string;
  awayTeam: string;
  homeTeam: string;
};

export async function pgSavePrediction(
  row: PredictionRecord,
): Promise<"saved" | "settled"> {
  if (!row.id || !row.eventId || !row.sport || !row.market || !row.side) {
    throw new Error("Prediction history requires an id, event, sport, market, and side.");
  }
  if (!Number.isFinite(row.modelProbability) || row.modelProbability < 0 || row.modelProbability > 1) {
    throw new Error("Prediction model probability must be between 0 and 1.");
  }
  const rawProbability = row.rawModelProbability ?? row.modelProbability;
  if (!Number.isFinite(rawProbability) || rawProbability < 0 || rawProbability > 1) {
    throw new Error("Raw prediction probability must be between 0 and 1.");
  }
  if (!Number.isFinite(row.marketPrice) || row.marketPrice <= 0 || row.marketPrice >= 1) {
    throw new Error("Prediction market ask must be strictly between 0 and 1.");
  }
  if (row.marketBid != null && (!Number.isFinite(row.marketBid) || row.marketBid < 0 || row.marketBid >= row.marketPrice)) {
    throw new Error("Prediction market bid must be nonnegative and below its ask.");
  }
  if (!Number.isFinite(Date.parse(row.eventStart))) {
    throw new Error("Prediction event start must be a valid date.");
  }

  const db = pool();

  // A prediction is an immutable point-in-time record. Re-scans must not
  // rewrite the original market price or model probability after the fact.
  const result = await db.query(
    `INSERT INTO prediction_history (
      id, event_id, sport, game, market, side, line, title,
      model_probability, raw_model_probability, market_price, recommended,
      event_start, away_team, home_team
    )
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
    ON CONFLICT DO NOTHING
    RETURNING id`,
    [
      row.id,
      row.eventId,
      row.sport,
      row.game,
      row.market,
      row.side,
      row.line,
      row.title,
      row.modelProbability,
      rawProbability,
      row.marketPrice,
      row.recommended,
      row.eventStart,
      row.awayTeam,
      row.homeTeam,
    ],
  );

  // Capture a pregame quote snapshot on each scan. A minute-level unique
  // index prevents repeated page refreshes from flooding the table.
  if (row.marketBid != null && Date.parse(row.eventStart) > Date.now()) {
    await db.query(
      `INSERT INTO prediction_price_snapshots (prediction_id, bid, ask)
       SELECT id, $2, $3 FROM prediction_history
       WHERE id = $1 AND result IS NULL
       ON CONFLICT DO NOTHING`,
      [row.id, row.marketBid, row.marketPrice],
    );
  }

  if (result.rowCount) return "saved";
  return "settled";
}

export async function pgReadOpenPredictions(): Promise<PredictionRecord[]> {
  const result = await pool().query(
    `SELECT id, event_id, sport, game, market, side, line, title,
      model_probability, market_price, recommended,
      event_start, away_team, home_team
     FROM prediction_history
     WHERE result IS NULL
     ORDER BY event_start ASC`,
  );

  return result.rows.map((row) => ({
    id: row.id,
    eventId: row.event_id,
    sport: row.sport,
    game: row.game,
    market: row.market,
    side: row.side,
    line: num(row.line),
    title: row.title,
    modelProbability: num(row.model_probability) ?? 0,
    marketPrice: num(row.market_price) ?? 0,
    recommended: row.recommended,
    eventStart: row.event_start instanceof Date
      ? row.event_start.toISOString()
      : new Date(row.event_start).toISOString(),
    awayTeam: row.away_team,
    homeTeam: row.home_team,
  }));
}

export async function pgSettlePrediction(
  id: string,
  result: "hit" | "miss" | "push",
): Promise<"settled" | "already"> {
  const updated = await pool().query(
    `UPDATE prediction_history
     SET result = $2, settled_at = now()
     WHERE id = $1 AND result IS NULL
     RETURNING id`,
    [id, result],
  );

  return updated.rowCount ? "settled" : "already";
}
export async function pgClose(): Promise<void> {
  const existing = globalRef.__deskPool__;
  if (!existing) return;
  globalRef.__deskPool__ = undefined;
  await existing.end();
}


export type SettledCalibrationRow = { sport: string; market: string; model: number; hit: boolean };

export async function pgReadSettledCalibration(): Promise<SettledCalibrationRow[]> {
  const result = await pool().query(
    `SELECT sport, market, COALESCE(raw_model_probability, model_probability) AS model_probability, (result = 'hit') AS hit
     FROM prediction_history
     WHERE result IN ('hit', 'miss')
     ORDER BY settled_at ASC`,
  );
  return result.rows.map((row) => ({
    sport: String(row.sport),
    market: String(row.market),
    model: num(row.model_probability) ?? 0,
    hit: Boolean(row.hit),
  }));
}


export type MarketMovement = {
  id: string;
  sport: string;
  title: string;
  previousAsk: number;
  currentAsk: number;
  moveCents: number;
  edgeNowCents: number;
  edgeGone: boolean;
  observedAt: string;
};

export async function pgReadMarketMovements(): Promise<MarketMovement[]> {
  const result = await pool().query(
    `WITH recent AS (
       SELECT s.prediction_id, s.observed_at, s.ask,
         LAG(s.ask) OVER (PARTITION BY s.prediction_id ORDER BY s.observed_at) AS previous_ask,
         ROW_NUMBER() OVER (PARTITION BY s.prediction_id ORDER BY s.observed_at DESC) AS newest
       FROM prediction_price_snapshots s
       JOIN prediction_history p ON p.id = s.prediction_id
       WHERE p.result IS NULL
         AND p.event_start > now()
         AND s.observed_at > now() - interval '48 hours'
     )
     SELECT p.id, p.sport, p.title, p.model_probability, r.previous_ask, r.ask, r.observed_at
     FROM recent r
     JOIN prediction_history p ON p.id = r.prediction_id
     WHERE r.newest = 1
       AND r.previous_ask IS NOT NULL
       AND ABS(r.ask - r.previous_ask) >= 0.02
     ORDER BY ABS(r.ask - r.previous_ask) DESC
     LIMIT 30`,
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    sport: String(row.sport),
    title: String(row.title),
    previousAsk: num(row.previous_ask) ?? 0,
    currentAsk: num(row.ask) ?? 0,
    moveCents: Math.round(((num(row.ask) ?? 0) - (num(row.previous_ask) ?? 0)) * 100),
    edgeNowCents: Math.round(((num(row.model_probability) ?? 0) - (num(row.ask) ?? 0)) * 100),
    edgeGone: (num(row.model_probability) ?? 0) - (num(row.ask) ?? 0) < 0.05,
    observedAt: row.observed_at instanceof Date
      ? row.observed_at.toISOString()
      : new Date(row.observed_at).toISOString(),
  }));
}

export type PredictionPerformance = {
  sport: string;
  market: string;
  recommended: boolean;
  settled: number;
  hits: number;
  misses: number;
  pushes: number;
  hitRate: number | null;
  averageModelProbability: number | null;
  brierScore: number | null;
  averageClvCents: number | null;
  clvSamples: number;
  averagePolyReturn: number | null;
  polyReturnSamples: number;
};

export async function pgReadPredictionPerformance(): Promise<PredictionPerformance[]> {
  const result = await pool().query(
    `SELECT
       sport,
       market,
       recommended,
       COUNT(*) FILTER (WHERE result IN ('hit', 'miss', 'push'))::int AS settled,
       COUNT(*) FILTER (WHERE result = 'hit')::int AS hits,
       COUNT(*) FILTER (WHERE result = 'miss')::int AS misses,
       COUNT(*) FILTER (WHERE result = 'push')::int AS pushes,
       AVG(model_probability) FILTER (WHERE result IN ('hit', 'miss')) AS average_model_probability,
       AVG(CASE WHEN result = 'hit' THEN 1.0 ELSE 0.0 END)
         FILTER (WHERE result IN ('hit', 'miss')) AS hit_rate,
       AVG(POWER(ph.model_probability - CASE WHEN ph.result = 'hit' THEN 1.0 ELSE 0.0 END, 2))
         FILTER (WHERE ph.result IN ('hit', 'miss')) AS brier_score,
       AVG((closing.mid - entry.mid) * 100)
         FILTER (WHERE ph.result IN ('hit', 'miss') AND closing.mid IS NOT NULL AND entry.mid IS NOT NULL) AS average_clv_cents,
       COUNT(*) FILTER (WHERE ph.result IN ('hit', 'miss') AND closing.mid IS NOT NULL AND entry.mid IS NOT NULL)::int AS clv_samples,
       AVG(
         CASE WHEN ph.result = 'hit'
           THEN (1.0 - ph.market_price) / ph.market_price
           ELSE -1.0
         END
       ) FILTER (
         WHERE ph.result IN ('hit', 'miss')
           AND ph.recommended = TRUE
           AND ph.id LIKE 'poly:%'
           AND ph.market_price > 0
       ) AS average_poly_return,
       COUNT(*) FILTER (
         WHERE ph.result IN ('hit', 'miss')
           AND ph.recommended = TRUE
           AND ph.id LIKE 'poly:%'
           AND ph.market_price > 0
       )::int AS poly_return_samples
     FROM prediction_history ph
     LEFT JOIN LATERAL (
       SELECT (s.bid + s.ask) / 2.0 AS mid
       FROM prediction_price_snapshots s
       WHERE s.prediction_id = ph.id
         AND s.observed_at >= ph.created_at - interval '1 minute'
         AND s.observed_at <= ph.created_at + interval '2 minutes'
       ORDER BY ABS(EXTRACT(EPOCH FROM (s.observed_at - ph.created_at)))
       LIMIT 1
     ) entry ON TRUE
     LEFT JOIN LATERAL (
       SELECT (s.bid + s.ask) / 2.0 AS mid
       FROM prediction_price_snapshots s
       WHERE s.prediction_id = ph.id
         AND s.observed_at < ph.event_start
       ORDER BY s.observed_at DESC
       LIMIT 1
     ) closing ON TRUE
     GROUP BY ph.sport, ph.market, ph.recommended
     ORDER BY sport, market, recommended DESC`,
  );

  return result.rows.map((row) => ({
    sport: String(row.sport),
    market: String(row.market),
    recommended: Boolean(row.recommended),
    settled: Number(row.settled ?? 0),
    hits: Number(row.hits ?? 0),
    misses: Number(row.misses ?? 0),
    pushes: Number(row.pushes ?? 0),
    hitRate: num(row.hit_rate),
    averageModelProbability: num(row.average_model_probability),
    brierScore: num(row.brier_score),
    averageClvCents: num(row.average_clv_cents),
    clvSamples: Number(row.clv_samples ?? 0),
    averagePolyReturn: num(row.average_poly_return),
    polyReturnSamples: Number(row.poly_return_samples ?? 0),
  }));
}

export async function pgReadWalkForwardBacktest(): Promise<WalkForwardRow[]> {
  const result = await pool().query(
    `SELECT p.id, p.sport, p.market, p.event_start, p.created_at, p.settled_at, p.raw_model_probability,
       p.market_price, p.result, p.recommended, entry.mid AS market_mid, closing.mid AS closing_mid
     FROM prediction_history p
     LEFT JOIN LATERAL (
       SELECT (s.bid + s.ask) / 2.0 AS mid
       FROM prediction_price_snapshots s
       WHERE s.prediction_id = p.id
         AND s.observed_at >= p.created_at - interval '1 minute'
         AND s.observed_at <= p.created_at + interval '2 minutes'
       ORDER BY ABS(EXTRACT(EPOCH FROM (s.observed_at - p.created_at))) LIMIT 1
     ) entry ON TRUE
     LEFT JOIN LATERAL (
       SELECT (s.bid + s.ask) / 2.0 AS mid
       FROM prediction_price_snapshots s
       WHERE s.prediction_id = p.id AND s.observed_at < p.event_start
       ORDER BY s.observed_at DESC LIMIT 1
     ) closing ON TRUE
     WHERE p.raw_model_probability IS NOT NULL
     ORDER BY p.event_start ASC, p.id ASC`,
  );
  const calls: BacktestCall[] = result.rows.map((row) => ({
    id: String(row.id),
    sport: String(row.sport),
    market: String(row.market),
    eventStart: row.event_start instanceof Date ? row.event_start.toISOString() : new Date(row.event_start).toISOString(),
    predictionAt: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString(),
    settledAt: row.settled_at ? (row.settled_at instanceof Date ? row.settled_at.toISOString() : new Date(row.settled_at).toISOString()) : null,
    rawModelProbability: num(row.raw_model_probability) ?? Number.NaN,
    marketPrice: num(row.market_price) ?? Number.NaN,
    marketMid: num(row.market_mid),
    result: row.result === 'hit' || row.result === 'miss' || row.result === 'push' ? row.result : null,
    recommended: Boolean(row.recommended),
    closingMid: num(row.closing_mid),
  }));
  return walkForwardBacktest(calls);
}
