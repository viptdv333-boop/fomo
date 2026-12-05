# Selected indicator additions — 5 December 2026

Shared registry additions for fomo.spot and terminal.fomo.spot. Existing indicator IDs, saved parameters and user data are retained. New IDs are opt-in; none are added to users' charts automatically.

## Reference and compatibility

The official help articles, their settings screenshots, and the publicly accessible built-in Pine sources were inspected. The sources were obtained via the public `pine-facade` standard-script catalogue and only `open_no_auth` scripts were read. No protected source or account was accessed. This is an independently implemented TypeScript/Canvas version, not an embedded TradingView chart.

These14 definitions now use a dedicated reference settings dialog, with the official screenshot layout: neutral light/dark colors,24px title, Inputs/Style/Visibility tabs,34px fields, black checkboxes, compact color/stroke controls, natural dialog height, Defaults/Cancel/Ok footer. Input order follows the public built-in source; Auto Pitchfork retains its specialized inline inputs. The former Auto Key Levels entry was replaced with the user-requested price-only Support and resistance indicator, described below. Other FOMO indicators keep their existing settings UI.

Every presented control edits the saved indicator instance: plot color/width/line style/type (including breaks/cross/step diamonds), level values, backgrounds, both colors of each SMI gradient, Moon/strategy marker shape/location/size, precision, scale labels, status values, input values in the status line, and per-unit visibility ranges. Menus/palettes are viewport-anchored above the dialog; Cancel restores the initial params and styles. Defaults includes reset and save-as-default (local browser/device; applied on Add only, never substituted while restoring existing layouts). Support and resistance uses stable side/price style keys. BB %b outer backgrounds follow edited level values. Higher timeframe calculations use native gaps and joined source samples rather than held staircase values; confirmed values never appear before the source close.

This does **not** certify pixel-for-pixel identity with every version of the TradingView application or output parity on differing feeds. The official screenshot set and the current public Pine versions themselves differ in some labels. A live authenticated application comparison is not completed. Native strategy Properties/backtesting controls are not implemented; MovingAvg Cross exposes its actual inputs and the local virtual-order marker controls. Source versions below are the inspected versions, not a promise to track future TradingView changes.

- `adl`: Accumulation/Distribution, STD Accumulation_Distribution 30.0. Running money-flow volume; flat H=L contributes zero. Default #999915. No-volume data produces an error, not an invented line.
- `adr`: Average Day Range9.0. SMA(H-L), length14, default chart timeframe. This is not ATR, and intraday charts are not silently converted to daily.
- `bb_percent`: Bollinger Bands B, default20/close/2; population standard deviation, ratio rather than percent multiplication. Upper1/middle0.5/lower0 and backgrounds.
- `chaikin`: Chaikin_Oscillator. First-sample-seeded EMA3(ADL)-EMA10(ADL), default #EC407A and dashed zero.
- `movingavg_cross`: MovingAvg Cross Strategy31.0. SMA9, ConfirmBars1, consecutive close conditions, one position at a time. Market-order markers appear at the next available bar open. This is the **strategy**, not the two-SMA MA Cross indicator. No real orders or broker operations are submitted. The strategy does not plot the SMA in the inspected source.
- `smi`: SMI. K10/D3/EMA3, partial-window highest/lowest, double EMA of relative close and range, ×200, blue/orange lines, ±40/0, background and overbought/oversold gradients.
- `tema`: TEMA. Length9, close, 3EMA1-3EMA2+EMA3, blue. Not a three-times-smoothed EMA alone.
- `tsi`: True Strength Indicator31.0. Long25/short13/signal13, double EMA of signed and absolute close change, ×100; blue/pink and zero.
- `alligator`: Williams_Alligator. HL2 SMMA lengths13/8/5, forward plot offsets8/5/3, blue/pink/green. Offsets do not change the calculation inputs.
- `moon_phases`: Moon Phases5.0. Uses the published1900-epoch lunar equations, exchange-calendar dates and bar closing times. Blue new-moon circles above bars, white full-moon circles below, alpha0.5; phase background alpha0.05. Monthly charts are unsupported, matching the reference. No new astronomy dependency is included.
- `auto_pitchfork`: Auto Pitchfork13.0, ZigZag7 algorithm conventions. Depth10, preceding confirmed swing triplet; Original/Schiff/Modified Schiff/Inside. Median-coordinate rounding corrections, connecting segments, paired ratio levels and fills. Ratios0.25/0.382/0.5/0.618/0.75/1/1.5/1.75/2, only0.5/1 enabled, transparency85, extend-left off. Each ratio has visibility/value/color/width/style controls in a compact Inputs row.
- `auto_trendlines`: independent implementation of the published5000-bar/5-25 pivot/ATR14 rules, touch filtering, consecutive-close breakout3, overlap ranking and extension limits. Small/Large/Both and Show Pivots. The complete native TradingView implementation is not an inspected open script; **exact line-selection parity is unverified**. It must not be described as certified identical.
- `auto_key_levels`: **user-requested replacement on 5 December** named **Поддержки и сопротивления / Support and resistance / 支撑与阻力**. Price-only horizontal support/resistance **zones**, not TradingView's volume-profile Auto Key Levels. Revised after the user's rejected singleton-line result: a pronounced confirmed pivot seeds an area, but displaying it requires at least two independent returns followed by significant reactions. Adjacent candles of one pause are not separate tests (minimum separation and price departure required). Width defaults to 0.75 ATR14, minimum reaction 1 ATR; every overlapping bounded price window is considered, avoiding arbitrary grouping boundaries. Areas are ranked by repeated reactions, reaction magnitude, recency and distance; overlapping/nearby duplicates are suppressed and areas beyond 12 current ATR are excluded. Two closes beyond the far edge plus a 0.15 ATR buffer invalidate prior tests; changing roles requires two new tests from the new side. A forming candle never confirms a reaction. Default lookback 500, sensitivity 5, two tests minimum, three areas per side. Shaded areas and concise non-overlapping price/test-count labels start at the first actual test. Zones do not alter the candle autoscale. Uses only chart candles, including zero-volume instruments; no extra feed/profile/POC/VAL/VAH/OHLC. Legacy one-turn settings clamp to two; obsolete percentage grouping is dropped and volatility grouping receives the new default; same ID preserves saved instances, colors and timeframe visibility. Current areas and representative prices update as confirmed history changes; historical extension to the first test is a representation of the current area, not an assertion it was known at its first test and not a historical no-repainting claim.
- `cvi`: original formula cum(advancing-market-volume − declining-market-volume). Connected to completed **MOEX TQBR daily** history, current ordinary/preferred share and depositary-receipt universe, funds excluded. Uses previous traded close, not candle direction. Fixed35-calendar-day input window, cumulative baseline at the beginning of that window. The reference uses NYSE/NASDAQ/AMEX/ARCX/US Total/DJ UPVOL/DNVOL feeds: **those feeds are not connected**, and selecting them reports unavailable. The MOEX universe, daily sampling, available history and baseline are material differences from the default TradingView CVI.

Native higher-timeframe calculations reuse the per-chart lazy data lifecycle. Waiting for timeframe close maps values only after the source bar closes. Lower calculation intervals are rejected rather than silently emulated. Native candles are retained during refresh; only a200-bar tail is refreshed, entries and history are capped, symbol changes abort old requests. No polling starts merely because the catalogue contains an indicator.

## Official references

- https://www.tradingview.com/support/solutions/43000501770-accumulation-distribution-adl/
- https://www.tradingview.com/support/solutions/43000783958-auto-key-levels/
- https://www.tradingview.com/support/solutions/43000657911-auto-pitchfork/
- https://www.tradingview.com/support/solutions/43000741165-auto-trendlines/
- https://www.tradingview.com/support/solutions/43000695003-average-daily-range-adr-indicator/
- https://www.tradingview.com/support/solutions/43000501971-bollinger-bands-b-b/
- https://www.tradingview.com/support/solutions/43000501979-chaikin-oscillator/
- https://www.tradingview.com/support/solutions/43000589126-cumulative-volume-index-cvi/
- https://www.tradingview.com/support/solutions/43000599884-moon-phases/
- https://www.tradingview.com/support/solutions/43000599885-movingavg-cross/
- https://www.tradingview.com/support/solutions/43000707882-stochastic-momentum-index-smi/
- https://www.tradingview.com/support/solutions/43000591346-triple-ema/
- https://www.tradingview.com/support/solutions/43000592290-true-strength-index/
- https://www.tradingview.com/support/solutions/43000592305-williams-alligator/
- https://www.tradingview.com/support/solutions/43000502040-volume-profile-indicators-basic-concepts/
- https://www.tradingview.com/support/solutions/43000703071-periodic-volume-profile/

Embedded official video links were located, but the available web tool could not open the embeds; the subtitle request was rate-limited by YouTube (HTTP429). The videos were **not** successfully watched and must not be represented as reviewed.

## Checks

- `npx tsx scripts/check-support-resistance.ts`: exact horizontal prices, side/touch filters, zero-volume equivalence, no extra feed, confirmed/open-bar boundaries, legacy layout migration, unchanged candle scale, actual Canvas strokes/labels/empty feedback and 5000-bar performance. The actual settings/ChartEngine browser fixture additionally checks full Russian labels, live counts, hidden/filtered explanations, Cancel and saved-instance reopening.

- `npx tsx scripts/check-selected-indicators.ts`: independent numeric comparisons, defaults/registration/translations, missing volume, CVI breadth/no-ticker-volume fallback, no future HTF data, strategy fill timing, forward Alligator offsets, four fork geometries, lunar append stability and5000-bar trend performance.
- `npx tsx scripts/check-selected-appearance.ts`: all14 reference schemas/translations, precision/status/visibility, style round-trip, stable dynamic level keys, actual Canvas gradient endpoints/colors, marker geometry/visibility, connected and broken plots, cross/step diamonds/area drawing.
- `npx tsx scripts/check-selected-feeds.ts`: lazy fetching, stable buckets, retained pages/incremental tail, bounds, breadth cache and symbol/dispose lifecycle.
- `npx tsx scripts/check-classic-additions.ts`: previous LSMA/VWAP/Pivot HL/OI regression.
- `npx tsx scripts/check-pivot-points.ts`: existing formula/calendar/feed/drawing regression.
- `npx tsc --noEmit --incremental false`.
- `scripts/selected-indicators-browser-fixture.tsx`: actual ChartEngine/controller/settings, isolated Chromium; all14 dialogs and charts, all3 tabs at375/768/1440 widths, real plot/gradient/status/visibility controls, topmost palette/menu hit-testing, Cancel rollback, marker persistence, EN/CN dark settings, no JavaScript errors. The API adapter supplies QA candles only; it is not a production source or proof of live provider coverage.

The broad existing `check-site-mode.ts` suite has two unrelated baseline failures (terminal settings-tab expectation and old demo-copy expectation). The targeted new market-breadth allowlist assertion passes; unrelated navigation/legal copy was not changed.

The revised zone logic was inspected in the actual ChartEngine/settings against read-only captured production candle responses (NG1! and GL1! 4h, SBER and BTCUSDT 1h, 1500/1000 bars). No synthetic expected zone locations were substituted. Tests cover singleton rejection, independent reactions, broken-zone removal, fresh role-reversal retests, nearby merging, price-unit invariance, shaded/line-only modes, label spacing, legacy minimum migration and unchanged candle scale. Source snapshots are disposable local QA files, not bundled market data.
