# Seconds history (local implementation; not deployed)

MOEX 1s / 5s / 10s / 15s / 30s use real trades. The one-hour `SecondBook`
limit is now only the hot RAM window, not archive retention. No old archive
days are deleted. `SECONDS_ARCHIVE_DIR` can point to a persistent volume;
default: `.data/seconds` below the application working directory.

`server/moex-trades.ts` saves completed seconds every five seconds, after
snapshot loading and on release. The last 20 seconds are revisited for late
trades. Cumulative OHLCV replaces old rows, so volume is not counted twice.
Unfilled disconnect gaps are not certified as complete. A failed write is
retried and leaves coverage missing rather than inventing bars.

The archive has one sparse binary file per exact contract/board and Moscow
calendar day (40 bytes per second; at most 3,456,000 bytes logical length),
and a coverage sidecar. Reads process one day at a time; historical years
are not kept in server RAM. Every N-second bar must have full source
coverage, including known empty seconds. No-trade seconds generate no bar.

`/api/seconds-history?ticker=PLD1!&interval=5s&limit=600&to=...` returns
chart timestamps (UTC + Moscow offset), OHLCV, and separate history state.
The same data is accessible through `/api/klines?source=moex&interval=5s`.
Access follows the signed-in MOEX seconds policy and responses are private.
Exact contracts stay separate on disk; continuous charts select the correct
expired contract per historical day and apply the existing B-ADJ roll deltas
only in the response.

The browser loads the archive independently of the live snapshot, merges
both arrival orders, and requests older pages on scroll. A source error or
pending backfill does not mark the chart's left edge as final.

## Upstream limitation still unresolved

Read-only probes on 2026-11-30 established:

* The public current-session trade route supports the entire available
  current session using ascending RECNO (FORTS) / TRADENO (shares),
  `next_trade=1`, `limit=5000`. The current session is backfilled on demand.
* `/iss/history/engines/futures/markets/forts/trades.json?date=...` returned
  only the first 5000 all-market trades. Instrument filters and tested page
  cursors were ignored. The authenticated gateway exhibited the same result.
  This implementation detects a repeated page and commits NONE of that
  incomplete historical day.
* `previous_session=1` also returned an incomplete prior session in the live
  probe, so it is not used to certify a whole previous day.

Therefore unrestricted multi-year seconds history is NOT yet delivered.
Previously recorded archive days remain accessible without an hour limit,
but a complete historical tape source is still required for missing older
days. Do not describe this work as full historical coverage, and do not use
minute-candle interpolation to conceal the missing trades.

## Validation

* `npx tsx scripts/check-seconds-archive.ts`: restart persistence, all five
  intervals, exact OHLCV against live aggregation, reverse pagination,
  duplicate writes, coverage gaps, concurrent writers, exact int64 IDs,
  source date/cursor rejection, client error and empty-day pagination.
* `npx tsx scripts/check-trades-seconds.ts`: existing pure trade / seconds core.
* `npx tsx scripts/check-moex-trades-service.ts`: mocked real WebSocket lifecycle,
  snapshot persistence, reconnect/gap fill, deduplication, quotas and release.
* `python scripts/check-seconds-chart.py`: real local chart page; archive loads
  before any live snapshot, scrolling requests older pages, no browser errors.
* Real PDZ6 session sample: 1468 source trades, 585 populated seconds;
  reaggregation matched 259 closed ISS minute candles on all OHLCV fields.

No server files, services or builds were changed during these checks.
