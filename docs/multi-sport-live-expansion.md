# Multi-sport and live-market expansion

## Current rollout rules

The Polymarket Gamma `/sports` feed is discovery metadata, not model evidence. The Desk maps discovered sports to `src/lib/poly/sports.ts` and displays readiness. Unknown or newly discovered leagues remain research-only. A league is not allowed to create a pick merely because it has a market.

| Sport | Current state | Gate before broader recommendations |
|---|---|---|
| NBA | Pregame team model active | Fresh ratings/injuries, two-sided quote, prospective calibration; player props still require their own grading |
| NFL | Pregame team model active | Fresh roster/injuries, two-sided quote, prospective calibration; NFL props are screening-only |
| NHL | Limited separate model | Confirmed goalie, fresh team rates, and settled validation |
| College basketball | Research-only | Independent efficiency ratings, roster availability, walk-forward validation |
| Tennis | Limited surface serve/return model | Adequate point-level charting; no ranking-only forecasts |
| MLB | Discovery-only | Pitcher, lineup, park/weather, bullpen and player data plus backtest |
| Soccer | Discovery-only | League-specific ratings, xG/shot data, lineups, injuries and suspensions |
| UFC/MMA | Discovery-only | Fighter stats, matchup features, camp/weight-cut status and validation |
| Esports | Discovery-only | Game-specific data, roster/patch/map context and liquid markets |

## Live-market architecture

Live state and live prices are separate feeds. A sports score/status stream is not a tradable quote. Before any live pick can be considered, a persistent worker must join:
1. event state / score / period updates;
2. CLOB bid/ask and book-depth updates;
3. local receipt timestamps and source timestamps;
4. a sport-specific in-game model;
5. a live-specific risk and settlement process.

`src/lib/poly/live.ts` provides a fail-closed gate: recognized live status, score age no more than 15 seconds, quote/receipt age no more than 5 seconds, valid two-sided book, and spread no more than 5 cents. These are initial safety limits, not evidence of a profitable live strategy.

The current Vercel cron is not a persistent WebSocket worker and must not be represented as live monitoring. Keep live recommendations disabled until a separately hosted, monitored worker can maintain both streams, reconnect safely, persist updates, and pass replay tests. If score data is delayed, missing, or inconsistent with the event clock, pass.

## Validation required before enabling a new sport

- Capture every eligible market and every pass with timestamped bid/ask, event state, model version, data freshness, and reason codes.
- Grade from an independent result source, not market resolution alone where an independent feed is available.
- Use chronological walk-forward evaluation; never calibrate a prediction using results that settled after its timestamp.
- Report Brier/log loss, ROI after fees and spread, CLV, sample size, drawdown, and confidence intervals by sport, league, market type, and price band.
- Keep new sports paper-only until there is a meaningful prospective sample and positive out-of-sample evidence. A large simulation count does not replace real settled observations.

## Important implementation boundary

The discovery panel and live gate are infrastructure only. MLB, soccer, UFC and esports do not yet have production-grade models, and live recommendations are not enabled. Do not remove those gates based on market availability or attractive backtest results alone.
