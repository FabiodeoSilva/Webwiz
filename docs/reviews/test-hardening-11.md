# Test hardening 11 — long-session diagnostics and trustworthy performance gates

Base: `2310c6643f64377631711da2c2f49d1b73e74e67`. Independent draft. Round 03 (PR #166) already adds actual solver census, repeated teardown and destruction soak; this round deliberately does not repeat those scenarios.

## Runtime finding: grab history grows for the whole visit

`props.ts` held every attempted authority grab forever for status diagnostics. No gameplay decision used this array. Under repeated pickup/throw cycles it grew without a limit, and status polling copied the entire thing. A fixed-capacity 1,024-record ring now keeps the newest diagnostics, in chronological order, with cumulative `grabTotal` and `grabsDropped`. The capacity follows the existing 1,024-command log scale. Late callbacks retain their own record and cannot corrupt a later occupant of the slot; status snapshots remain detached. Authority, Store, ownership, rendering and gameplay are unchanged. No extra telemetry is sent.

This is an actual bound on one diagnostic collection, not a browser heap or an overall game-memory guarantee. In particular the local room's home-object tombstones are still retained to enforce monotone ownership under ADR-002. Retiring never-reused local IDs would require a carefully fenced policy and a separate architect decision (remote rooms need tombstones or epochs). Do not silently delete those entries to make a leak test pass.

## Measurement findings

- The forced-layout gate retained every Chrome trace event in an array, then used only a mark, GC counts and layout attribution. It could report zero if the stack category or script URL stopped working. It now streams event chunks into counts and at most 4,096 attributed layout candidates (8 stack frames per candidate), handles out-of-order chunks, fails closed on missing/inverted markers, invalid timestamps, candidate overflow or reported trace data loss. The exact extension game.js URL avoids confusing a website's own game.js with ours.
- The e2e-only hook measures an extension-owned hidden 7px element, changes it to 17px and immediately measures again; the real Chromium trace must see at least one attributed layout between the two control markers. The normal play marker is after the control and warm-up, so the real zero-forced-layout gate stays intact. The hook removes its own element in finally and is excluded from shipping modes. The original 1,000-frame sample is required even before tracing; require actual sim steps and draws as well as their existing upper limits. 50 fps, p95 5 ms, p99 8 ms, five-step cap, one-draw cap and zero layouts are unchanged.
- Startup traces count MinorGC/MajorGC without retaining irrelevant events. Both trace sessions end and detach in finally. Five startup summons per fixture, the optional sixth traced diagnostic, all timing/work limits and the nightly/PR lane schedules are unchanged.

## Test work reduction (structural, not yet benchmarked)

The layout geometry tests previously launched a fresh persistent Chromium profile 4 times per captured fixture: 4 A scans plus 3 B scans, with 25 manifest fixtures. Those four observational cases now share one untouched capture and one actual A/B scan each, with four named test.step sections. All 29 expect calls and geometry assertions per fixture survive, including native DOM and normalized text comparisons; the B solid count is measured before summoning. On a successful pass this reduces the geometry suite from 100 to 25 launches and from 175 to 50 requested density scans per lane (75%/71% theoretical reductions; launch time and actual total CI saving not measured). One earlier failure now prevents later sections on that fixture, a tradeoff for the shared setup; named steps preserve failure location. Geometry, timing and startup gates still run on the original fixtures and lanes.

Group platforms by append rather than copying an ever-growing block array; reuse the same grouping for checks. The longest-fixture selection decompresses each legacy capture once and caches just its name, preserving stable manifest tie order. Scan-budget sampling no longer transfers giant level arrays when only completeness is needed. Explicitly wait for the expected resize request/restart, not an arbitrary 400ms delay that could observe the previous scan's complete flag.

## Tests and validation

- Five new unit cases against the actual grab-history ring: wrap and order, late reply fencing, detached snapshots, 100,000 attempts, invalid capacity.
- Five new unit cases against the actual trace summarizer: ordered/mixed chunks and marker boundary; deep/alternate stack attribution; missing markers and planted detection; invalid timestamp and overflow; 100,000 unrelated events.
- Existing layout, frame and startup tests strengthened; real-browser forced-layout positive control added to existing gate, no extra independent browser launch.
- Isolated Node 24 execution of both actual modules and test assertions (small node:test shim): 10/10 passed. All ten changed/new TypeScript files syntax-transformed. Direct Git checkout still fails TLS verification; dependencies and executable Chromium are unavailable here, so TypeScript typecheck, native Vitest, Playwright positive control, all CI gates and measured performance improvement remain unverified. Do not merge until verified. No playtest or merge; reconcile overlapping changes with earlier drafts.

## Remaining scope

Round 08 (camera/scroll), 09 (persistence), 10 (navigation/safety) remain separate unless already completed elsewhere. This is not integration of the ten previous rounds. Finish the planned audits or explicitly defer them, then consolidate the independent draft branches and run the actual complete gate suite with the architect.
