import { useEffect, useMemo, useState } from "react";
import { emptyQuote, formatAmerican, shop, type BookQuote, type PriceSide } from "@/lib/desk/price";

const STARTER: PriceSide = {
  bet: "",
  status: "",
  myBooks: "",
  side: [emptyQuote(), emptyQuote(), emptyQuote()],
  other: [emptyQuote()],
  openOdds: "",
  openBook: "",
  roleNote: "",
  matchupNote: "",
  hit5: "",
  hit10: "",
  hit20: "",
  hitSeason: "",
  sameGameParlay: false,
  quotedParlay: "",
  weakestLeg: "",
  minEv: 0.03,
};

export function PriceCheck({ myBooks, minEv }: { myBooks: string; minEv: number }) {
  const [form, setForm] = useState<PriceSide>(STARTER);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("the-desk-price-v1");
      if (raw) {
        const saved = JSON.parse(raw) as PriceSide;
        if (saved && Array.isArray(saved.side)) setForm({ ...STARTER, ...saved });
      }
    } catch {
      /* empty form */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem("the-desk-price-v1", JSON.stringify(form));
  }, [form, ready]);

  const result = useMemo(
    () => shop({ ...form, myBooks: form.myBooks || myBooks, minEv }),
    [form, myBooks, minEv],
  );

  if (!ready) return null;

  function patch(partial: Partial<PriceSide>) {
    setForm((current) => ({ ...current, ...partial }));
  }

  function patchRow(which: "side" | "other", id: string, partial: Partial<BookQuote>) {
    setForm((current) => ({
      ...current,
      [which]: current[which].map((row) => (row.id === id ? { ...row, ...partial } : row)),
    }));
  }

  return (
    <section className="mt-8">
      <p className="text-xs uppercase tracking-widest text-muted">Price check</p>
      <h2 className="font-display text-3xl text-ink">Stop guessing the odds</h2>
      <p className="mt-2 text-sm text-ink">
        This desk cannot see a live book. Paste the price, the book, and when you checked it. If a box is empty, the
        answer is no bet. American odds.
      </p>

      <label className="mt-4 block text-xs uppercase tracking-widest text-muted">
        The bet
        <input
          value={form.bet}
          onChange={(e) => patch({ bet: e.target.value })}
          placeholder="Player, line, side"
          className="mt-1 h-11 w-full rounded-md border border-line bg-bg px-3 text-base text-ink"
        />
      </label>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block text-xs uppercase tracking-widest text-muted">
          Status, if it is a prop
          <select
            value={form.status}
            onChange={(e) => patch({ status: e.target.value as PriceSide["status"] })}
            className="mt-1 h-11 w-full rounded-md border border-line bg-bg px-3 text-base text-ink"
          >
            <option value="">Not a player prop</option>
            <option value="playing">Playing</option>
            <option value="probable">Probable</option>
            <option value="questionable">Questionable</option>
            <option value="doubtful">Doubtful</option>
            <option value="out">Out</option>
            <option value="unknown">Unknown</option>
          </select>
        </label>
        <label className="block text-xs uppercase tracking-widest text-muted">
          Books you use
          <input
            value={form.myBooks}
            onChange={(e) => patch({ myBooks: e.target.value })}
            placeholder={myBooks || "Book A, Book B"}
            className="mt-1 h-11 w-full rounded-md border border-line bg-bg px-3 text-base text-ink"
          />
        </label>
      </div>

      <QuoteList
        title="Your side, every book, same line"
        rows={form.side}
        onChange={(id, partial) => patchRow("side", id, partial)}
        onAdd={() => patch({ side: [...form.side, emptyQuote()] })}
      />
      <QuoteList
        title="The other side, same book when you have it"
        rows={form.other}
        onChange={(id, partial) => patchRow("other", id, partial)}
        onAdd={() => patch({ other: [...form.other, emptyQuote()] })}
      />

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block text-xs uppercase tracking-widest text-muted">
          Opening price
          <input
            value={form.openOdds}
            onChange={(e) => patch({ openOdds: e.target.value })}
            placeholder="-110"
            className="mt-1 h-11 w-full rounded-md border border-line bg-bg px-3 text-base text-ink"
          />
        </label>
        <label className="block text-xs uppercase tracking-widest text-muted">
          Opened at
          <input
            value={form.openBook}
            onChange={(e) => patch({ openBook: e.target.value })}
            placeholder="Book"
            className="mt-1 h-11 w-full rounded-md border border-line bg-bg px-3 text-base text-ink"
          />
        </label>
        <label className="block text-xs uppercase tracking-widest text-muted">
          Role, minutes, usage
          <input
            value={form.roleNote}
            onChange={(e) => patch({ roleNote: e.target.value })}
            className="mt-1 h-11 w-full rounded-md border border-line bg-bg px-3 text-base text-ink"
          />
        </label>
        <label className="block text-xs uppercase tracking-widest text-muted">
          Matchup note
          <input
            value={form.matchupNote}
            onChange={(e) => patch({ matchupNote: e.target.value })}
            className="mt-1 h-11 w-full rounded-md border border-line bg-bg px-3 text-base text-ink"
          />
        </label>
      </div>

      <p className="mt-4 text-xs uppercase tracking-widest text-muted">Hit rate, with the sample. Write 7/10, not 70%.</p>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Hit label="Last 5" value={form.hit5} onChange={(hit5) => patch({ hit5 })} />
        <Hit label="Last 10" value={form.hit10} onChange={(hit10) => patch({ hit10 })} />
        <Hit label="Last 20" value={form.hit20} onChange={(hit20) => patch({ hit20 })} />
        <Hit label="Season" value={form.hitSeason} onChange={(hitSeason) => patch({ hitSeason })} />
      </div>

      <label className="mt-4 flex min-h-11 items-center gap-3 text-sm text-ink">
        <input
          type="checkbox"
          checked={form.sameGameParlay}
          onChange={(e) => patch({ sameGameParlay: e.target.checked })}
          className="h-5 w-5"
        />
        Same-game parlay. I will not multiply the legs.
      </label>
      {form.sameGameParlay ? (
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <label className="block text-xs uppercase tracking-widest text-muted">
            Quoted ticket price
            <input
              value={form.quotedParlay}
              onChange={(e) => patch({ quotedParlay: e.target.value })}
              placeholder="+450"
              className="mt-1 h-11 w-full rounded-md border border-line bg-bg px-3 text-base text-ink"
            />
          </label>
          <label className="block text-xs uppercase tracking-widest text-muted">
            Weakest leg
            <input
              value={form.weakestLeg}
              onChange={(e) => patch({ weakestLeg: e.target.value })}
              className="mt-1 h-11 w-full rounded-md border border-line bg-bg px-3 text-base text-ink"
            />
          </label>
        </div>
      ) : null}

      <article className="mt-5 rounded-lg border border-line bg-surface p-4">
        <p className="text-xs uppercase tracking-widest text-muted">{result.verdict}</p>
        <p className="mt-1 font-display text-2xl text-ink">{result.firstLine}</p>
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <Row k="Bet" v={form.bet.trim() || "—"} />
          <Row
            k="Best price"
            v={
              result.best
                ? `${formatAmerican(result.best.odds)} at ${result.best.book}${result.best.checkedAt ? `, ${result.best.checkedAt}` : ""}`
                : "—"
            }
          />
          <Row
            k="Best you can get"
            v={result.usable ? `${formatAmerican(result.usable.odds)} at ${result.usable.book}` : "—"}
          />
          <Row
            k="Worst pasted"
            v={result.worst ? `${formatAmerican(result.worst.odds)} at ${result.worst.book}` : "—"}
          />
          <Row k="Need to win" v={result.breakEven == null ? "—" : pct(result.breakEven)} />
          <Row
            k="Fair chance"
            v={result.noVig == null ? "—" : `${pct(result.noVig)} no-vig at ${result.noVigBook}`}
          />
          <Row k="EV" v={result.ev == null ? "—" : signed(result.ev)} />
          <Row k="Gap on $100" v={result.gapOn100 == null ? "—" : `$${result.gapOn100.toFixed(2)}`} />
          <Row k="Why" v={result.why} />
          <Row k="Against it" v={result.against} />
          <Row k="Stopped at" v={result.stoppedAt} />
          <Row k="Fact you entered" v={result.fact} />
        </dl>
        {result.hits.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-1 text-sm text-ink">
            {result.hits.map((hit) => (
              <li key={hit.label}>
                {hit.label}: {hit.made} of {hit.of}
                {result.breakEven != null
                  ? `, ${hit.rate >= result.breakEven ? "above" : "under"} the ${pct(result.breakEven)} break-even`
                  : ""}
              </li>
            ))}
          </ul>
        ) : null}
        {form.openOdds.trim() ? (
          <p className="mt-3 text-sm text-ink">
            Opened {form.openOdds} at {form.openBook || "an unnamed book"}. Current best is{" "}
            {result.best ? formatAmerican(result.best.odds) : "not pasted"}. That is where the number went, not why.
          </p>
        ) : null}
        {result.arbNote ? <p className="mt-3 text-sm text-ink">{result.arbNote}</p> : null}
        <p className="mt-3 text-sm text-muted">
          Confidence: {result.confidence}. This changes if {result.flip}. High means the numbers agree. It does not
          mean the bet wins.
        </p>
      </article>
      <p className="mt-3 text-sm text-muted">
        Worked example, not a live price: −110 both sides is about 52.4% + 52.4%. Take out the vig and each side is
        50%. A +108 price is 0.50 × 2.08 − 1 = +4% EV. On $100, −105 pays $95.24 and −120 pays $83.33.
      </p>
    </section>
  );
}

function QuoteList({
  title,
  rows,
  onChange,
  onAdd,
}: {
  title: string;
  rows: BookQuote[];
  onChange: (id: string, partial: Partial<BookQuote>) => void;
  onAdd: () => void;
}) {
  return (
    <div className="mt-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs uppercase tracking-widest text-muted">{title}</p>
        <button type="button" className="h-10 text-sm text-ink underline" onClick={onAdd}>
          Add book
        </button>
      </div>
      <ul className="mt-2 flex flex-col gap-2">
        {rows.map((row) => (
          <li key={row.id} className="grid gap-2 sm:grid-cols-3">
            <input
              value={row.book}
              onChange={(e) => onChange(row.id, { book: e.target.value })}
              placeholder="Book"
              aria-label="Book"
              className="h-11 rounded-md border border-line bg-bg px-3 text-base text-ink"
            />
            <input
              value={row.odds}
              onChange={(e) => onChange(row.id, { odds: e.target.value })}
              placeholder="-110"
              aria-label="American odds"
              className="h-11 rounded-md border border-line bg-bg px-3 text-base text-ink"
            />
            <input
              value={row.checkedAt}
              onChange={(e) => onChange(row.id, { checkedAt: e.target.value })}
              placeholder="Checked when"
              aria-label="Time checked"
              className="h-11 rounded-md border border-line bg-bg px-3 text-base text-ink"
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Hit({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block text-xs uppercase tracking-widest text-muted">
      {label}
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="7/10"
        className="mt-1 h-11 w-full rounded-md border border-line bg-bg px-2 text-base text-ink"
      />
    </label>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-widest text-muted">{k}</dt>
      <dd className="text-sm text-ink">{v}</dd>
    </div>
  );
}

function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

function signed(n: number): string {
  return `${n >= 0 ? "+" : ""}${(n * 100).toFixed(1)}%`;
}
