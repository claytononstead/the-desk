# Host The Desk for free, outside Grok Build

This guide is written so you can do it from a phone. The Desk stays **paper money only**. Nothing here places a real-money bet.

The live preview at `https://star-lunar-cloud-civic.grok.me` stops when the Grok Build trial ends. After these steps, the scanner, settlement, health monitor, paper book, and dashboard keep running on free accounts you own.

## What you are setting up

| Piece | Free host | Why |
| --- | --- | --- |
| Paper book, job heartbeats, and a server copy of phone history | [Neon](https://neon.tech) Postgres | The preview stored the auto book in a sandbox file. Phone history lived only in the browser. Postgres keeps both across restarts. |
| Market scanner, settlement, health | GitHub Actions on this repository | Three separate scheduled jobs. They run even when nobody has the dashboard open, and they do not need the dashboard to be up. |
| Dashboard | [Vercel](https://vercel.com) Hobby | The same screens as today. Opening the site is optional; jobs do not depend on it. |

You do **not** need a paid plan, or any Grok Build / preview password.

### Free-tier limits to expect

- **Neon Free:** 1 GB storage (this book is tiny), 100 compute-hours per project per month, database sleeps after 5 minutes idle. The first dashboard load or job after a sleep can take a few seconds (cold start). Jobs every 2 hours leave plenty of compute budget.
- **GitHub Actions on a private repo:** scheduled jobs can start a few minutes late. GitHub Free includes about 2,000 Linux minutes per month. The three jobs run every 2 hours so they stay inside that allowance. Each run is billed at least 1 minute. If you make the repository public, Actions minutes are unlimited.
- **Vercel Hobby:** the dashboard may cold-start if nobody has opened it. That does not stop settlement. Hobby cron is once a day, which is why the jobs live on GitHub Actions instead of Vercel.

## Secrets this setup needs

Set only these. Do not paste secret values into chat, screenshots, or the repository.

| Name | Where it comes from | Where you paste it |
| --- | --- | --- |
| `DATABASE_URL` | Neon → your project → **Connect** → copy the connection string (pooled is fine) | GitHub repository secret **and** Vercel environment variable |
| `VITE_AUTH_ENABLED` | Type the word `false` | Vercel environment variable |
| `JOB_STALE_MS` | Type `18000000` (5 hours). Health uses this window because jobs run every 2 hours and GitHub can delay a start. | Vercel environment variable. GitHub workflows already default to this. |
| `JOB_INTERVAL_MS` | Type `7200000` (2 hours). Uptime uses this to count missed schedules. | Vercel environment variable. GitHub workflows already default to this. |

Not needed anymore:

- `BETTER_AUTH_SECRET` — dashboard sign-in is off, same as the preview
- `GROK_AUTH_CLIENT_ID` / `GROK_AUTH_CLIENT_SECRET` — Grok sign-in broker
- `GROK_CONNECTOR_ACCESS_TOKEN` — Grok connectors
- `PREVIEW_CLIENT_ID` / `PREVIEW_CLIENT_SECRET` — Grok preview login

The dashboard did not require sign-in in the preview. It stays open on the new host.

## Every place The Desk stores data

| Store | What it holds | How it moves |
| --- | --- | --- |
| `data/desk-book.json` | Auto paper tickets, settlements, checked games, scan/settle/health notes | GitHub Action **Import paper book** writes it into Neon tables `paper_tickets`, `paper_checked`, `job_beats` |
| `/tmp/desk-paper.json` | Older preview paper file, if the sandbox still has it | Included in **Export all desk data** when the file exists. This sandbox copy is not reachable from GitHub. If you can still open the preview machine, export before the trial ends. |
| `/tmp/desk-worker.json` | Older scan-only heartbeat | Same as above. Imported into `desk_kv` as `legacy-desk-worker` when present. |
| Neon / preview Postgres | Grok Build may have created a database (`deploy.database: true`). Tables: `paper_tickets`, `job_beats`, and later `paper_checked`, `desk_kv` | If you can copy that preview `DATABASE_URL`, run **Export all desk data** against it, then import the bundle into the new Neon project. This agent cannot read Grok’s hosted database. |
| Preview PGLite | In-memory fallback when no `DATABASE_URL` is set. Wiped on restart. | Nothing durable to migrate. |
| Browser `localStorage` on the phone that opened the preview | See the key list below | **Cannot move automatically.** Open `/backup` on the preview, download the file, then restore it on the new Vercel `/backup` page. |
| `sessionStorage` auth token | Preview sign-in only. Auth is off. | Nothing to migrate. |
| In-memory caches | Polymarket board (60s), tennis slate (10 min), college slate (3 min) | Ephemeral. They refill from public APIs. |
| Model inputs in `src/lib/sim/data.ts` | Team ratings and player priors | These ship with the code. No separate export. |
| Auth tables `user`, `session`, `account`, `verification` | Unused while sign-in is off | Export includes them if they exist. They are usually empty. |
| Bankroll history | Not a separate table. It is the settled ticket profits on the $1,000 paper start. | Moves with `paper_tickets` and with browser `desk-paper-v1`. |

### Browser keys that must be backed up from the phone

- `desk-bankroll` — stake-cap setting on Analytics
- `desk-paper-v1` — dashboard paper books (Most likely / Best Value / Best overall)
- `desk-ledger-v1` — logged picks
- `desk-graded-v1` — graded picks
- `desk-calls-v1` — locked model calls (inputs/outputs)
- `desk-call-log-v1` — picks history
- `desk-misses-v1` — miss notes
- `desk-nfl-track-v1` — NFL track record
- `desk-prop-calls-v1` / `desk-prop-graded-v1` / `desk-prop-watch-v1` — props
- `desk-parlay-v1` / `desk-parlay-graded-v1` — parlays
- `desk-tennis-v1` — tennis calls
- `desk-price-watch-v1` — price watch
- `the-desk-price-v1` — price-check form

A different website address cannot read the preview’s browser storage. That is why `/backup` exists.

## Step 1 — Save the phone history while the preview still opens

1. On the same phone and browser you used for the preview, open `https://star-lunar-cloud-civic.grok.me/backup`
2. If that preview page is not updated yet, open the preview, then use the browser’s site data only if you know how. The reliable path is the `/backup` page after this change is on the preview, or after you deploy Vercel and still have the preview open in the same browser... the preview origin is what holds the old keys. Use the preview `/backup` page.
3. Tap **Download backup**. Keep `the-desk-browser-backup.json`.

If the preview is already gone, that browser may still hold the keys until the site data is cleared. Try the preview URL once more before giving up.

## Step 2 — Create a Neon database

1. Open [https://neon.tech](https://neon.tech) and sign up with GitHub or email.
2. Create a project named `the-desk`.
3. Open **Connect** and copy the connection string. It starts with `postgresql://`. This is `DATABASE_URL`.

## Step 3 — Put the database secret on GitHub

1. Open `https://github.com/claytononstead/the-desk`
2. **Settings** → **Secrets and variables** → **Actions**
3. **New repository secret**: name `DATABASE_URL`, value = the Neon string
4. Enable Actions if GitHub asks. Workflows run from `main` after this change is merged.

## Step 4 — Import the server paper book and verify counts

1. **Actions** → **Import paper book** → **Run workflow**
2. Open the green run. The import log prints a checksum line for each table.
3. Then run **Export all desk data**. Download the `desk-export` artifact.
4. Compare **before vs after**:

| Table | What to check |
| --- | --- |
| `paper_tickets` | Row count equals the tickets in `data/desk-book.json` (plus any preview DB tickets you imported). Settled `result` and `profit` values match. |
| `paper_checked` | Count equals the `checked` list in the book file. |
| `job_beats` | `scan`, `settle`, and `health` rows exist after the jobs have run. |
| `job_runs` | One row per live scan, settlement, and health run. This is the uptime history. |
| `desk_kv` | After you restore `/backup`, each browser key appears here. |
| `desk_snapshots` | One row per import. |

The export file’s `checksums` array is the verification record: `rows` is the count, `checksum` is the SHA-256 of that store. After a clean import of `data/desk-book.json`, ticket count must be at least the file’s ticket count, and no ticket id from the file may be missing.

## Step 5 — Run the three jobs once by hand

On **Actions**, run **Desk settlement**, **Desk scan**, then **Desk health**.

The health log should include `Scan is running` and `Settlement is running`.

Timers (UTC):

- Scan at minute 17 of every 2nd hour
- Settlement at minute 22 of every 2nd hour
- Health at minute 27 of every 2nd hour

## Step 6 — Put the dashboard on Vercel

1. [https://vercel.com](https://vercel.com) → sign up with GitHub
2. Import `the-desk`
3. Environment variables:
   - `DATABASE_URL` = the Neon string
   - `VITE_AUTH_ENABLED` = `false`
   - `JOB_STALE_MS` = `18000000`
4. Deploy and open the `*.vercel.app` link. You should see **Sports desk**.

## Step 7 — Restore the phone backup onto the new site

1. Open `https://YOUR-PROJECT.vercel.app/backup`
2. Choose the `the-desk-browser-backup.json` file
3. Open the desk, then Performance, and confirm picks, parlays, and paper books are back
4. Run **Export all desk data** again and confirm `desk_kv` now has those keys

## Before/after parity check

The live preview is the checklist. After Vercel is up, open both sites on the same phone and confirm each tab. Prices can move between the two loads. The sections, labels, and stored history must match.

Live preview pulse currently says `Pulse not checked yet` because the preview job URLs fail. On the new host, after the health job runs, the pulse line should show scan and settlement status.

| Screen | Must still be there |
| --- | --- |
| Header | `SPORTS DESK`, league dropdown (NBA, NFL, NHL, College basketball, Tennis), tabs Picks / Analytics / Parlays / Performance |
| Picks | Best of the Day (price, ticket %, edge, per $100, projected score, risk line); NBA top 3; Price Watch (8¢ flag text); Best Props table (proj vs line), 600-draw histograms, last-12 logs, season avg, mean of draws, matchup/defense, minutes, dead past; Buy, Refresh prices, `Checked N · M waiting on injury tags`; 500-sim note that the number is not pulled toward 50% |
| Analytics | Stake-cap bankroll, DraftKings via ESPN board, Most likely / Best Value / Best overall paper books, 65% ticket text |
| Parlays | 2–5 leg tickets, joint %, payout, `The bet` / `Logged. Not the bet.` |
| Performance | Two scores, calibration, parlay check, score misses, stored prop-projection count |

Live feeds used by those screens, with no Grok credentials: ESPN scoreboards, injuries, gamelogs, summaries, and Polymarket Gamma. They returned HTTP 200 from this environment.

Stored data behind those screens:

- Ratings snapshot: `src/lib/sim/data.ts`, also written into the export as `ratings-snapshot`
- Sim results, edge board, injury-tag waits, player logs: computed live, then saved to `desk_kv` as `feed:*` once the new dashboard has been opened
- Price-watch, best-of-day ledger, parlays, analytics paper books, performance history: browser keys, moved with `/backup`
- Tickets, settlements, bankroll: `paper_tickets` plus browser `desk-paper-v1`

If a tab is blank on the new host, check Vercel function logs and confirm ESPN/Polymarket are reachable. Do not change model thresholds to force the same prices.

## Step 8 — Confirm it keeps running with the dashboard closed

1. Close the dashboard
2. Run **Desk health** again, or wait for the timer
3. The log should still say scan and settlement are running
4. Re-open the Vercel link. Tickets and bankroll should match

## What cannot be migrated automatically

- Phone `localStorage`, unless you download `/backup` from the preview origin
- Preview `/tmp` files and Grok-hosted Postgres, unless you can still reach that environment or its `DATABASE_URL`
- In-memory caches
- Anything written in the preview after `data/desk-book.json` was last saved, unless it is in a reachable database or you export again before the trial ends

## If a free limit is hit

- Neon compute hours exhausted: jobs and the dashboard cannot reach the book until the next monthly window. Data is not deleted.
- GitHub Actions minutes exhausted on a private repo: scheduled jobs pause until the next month.
- Vercel Hobby bandwidth: the dashboard may pause; GitHub jobs keep running.

## End-to-end acceptance test

The job is done only when this test passes on the live independent host, with Grok Build closed, at zero cost, and with no strategy changes.

Do this from a phone after Steps 1–8. Use the Vercel URL and the GitHub Actions tab. Do not open the old `grok.me` preview.

### A. Prove Grok Build is not required

1. Close every Grok / preview tab.
2. Confirm GitHub secrets contain only `DATABASE_URL`.
3. Confirm Vercel env contains `DATABASE_URL`, `VITE_AUTH_ENABLED=false`, and `JOB_STALE_MS=18000000`.
4. There must be no `GROK_*` or `PREVIEW_*` values.

### B. Scan and record

1. GitHub → **Actions** → **Desk scan** → **Run workflow**.
2. Open the green run. The log must show `"job":"scan"` and a `note`.
3. Pass if the note starts with `Recorded` **or** if it honestly says no price / return not high enough / book at its cap / tickets still open. The scanner rules stay unchanged.
4. If a ticket was recorded, run **Export all desk data** and confirm `paper_tickets` contains that id, stake, and American price.
5. Run **Desk scan** a second time. The same game must not create a second ticket.

A clean independent book with no open tickets recorded `ATL moneyline · MIL @ ATL` at `-438` for `$20` in the local acceptance run. That is the same Best Value rule as the preview.

### C. Settle once

1. Wait until a recorded game is final, or use a ticket whose ESPN game is already final.
2. **Actions** → **Desk settlement** → **Run workflow**.
3. The log must show `Settled` and a bankroll.
4. Run **Desk settlement** again. The bankroll must not change. A settled ticket cannot pay twice.
5. Export again. That ticket must have `result` of `hit`, `miss`, or `push`, and a `profit`.

### D. Health, with the dashboard closed

1. Close the Vercel dashboard.
2. Run **Desk health**.
3. The log must say `Scan is running. Settlement is running.`
4. If you disable the scan workflow and wait past `JOB_STALE_MS`, the next health run must say `Scan has not reported.`
5. Open the Vercel dashboard. The **Worker uptime** block must show last run time, 24h and 7d run counts, success rate, and missed schedules for scan and settlement.
6. Open `https://YOUR-PROJECT.vercel.app/api/jobs/uptime`. The JSON must include `scan.h24`, `scan.d7`, `settle.h24`, `settle.d7`, and `history` from the live host, not from a laptop test.

### E. Restart survival

1. Note the ticket count and bankroll from the export, or from the dashboard pulse line.
2. In Vercel, **Redeploy** the current deployment. That restarts the dashboard host.
3. Open the Vercel URL again. Ticket count, settled results, and bankroll must match step 1.
4. Neon still holds the book if the dashboard is down. Jobs on GitHub keep writing to that same database.

### F. Tabs still match the live desk

Open Picks, Analytics, Parlays, and Performance on the Vercel URL. Use the parity table above. Prices may move. Sections and stored history must still be there. Restore `/backup` first if you saved phone history.

### Pass line

Accept the host only if B–E all pass with Grok Build closed. Code in GitHub alone is not acceptance.

