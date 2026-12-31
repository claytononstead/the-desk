import { getSql } from "@/lib/db";
import { readBook, type BookFile } from "@/lib/worker/store";

/** Copy the durable book into Postgres. The preview jobs do not call this. */
export async function mirrorBook(): Promise<BookFile> {
  const book = await readBook();
  const sql = await getSql();
  for (const ticket of book.tickets) {
    await sql`
      insert into paper_tickets (
        id, strategy, game_id, key, title, sport, model, american, stake, market, line, side, result, profit, settled_at
      ) values (
        ${ticket.id}, ${ticket.strategy}, ${ticket.gameId}, ${ticket.key}, ${ticket.title}, ${ticket.sport},
        ${ticket.model}, ${ticket.american}, ${ticket.stake}, ${ticket.market}, ${ticket.line}, ${ticket.side},
        ${ticket.result}, ${ticket.profit}, ${ticket.result ? new Date().toISOString() : null}
      )
      on conflict (id) do update
      set result = coalesce(paper_tickets.result, excluded.result),
          profit = coalesce(paper_tickets.profit, excluded.profit),
          settled_at = coalesce(paper_tickets.settled_at, excluded.settled_at)
    `;
  }
  for (const [name, beat] of Object.entries(book.jobs)) {
    if (!beat) continue;
    await sql`
      insert into job_beats (name, beat_at, note) values (${name}, ${beat.at}, ${beat.note})
      on conflict (name) do update set beat_at = ${beat.at}, note = ${beat.note}
    `;
  }
  return book;
}
