# Triage: external review of 2026-12-30 (architect)

The review is `external-2026-12-30.md`, by an outside reviewer at `a3d7bd2`. I checked each finding against that commit. All nine hold as described. The priorities below are mine.

| # | Verdict | Priority | Ruling |
|---|---|---|---|
| 1 | Confirmed (`store-session.ts`: an `internal` reply settles as `expired`, then `pump` takes `++seq`; `decideOp` then answers `gap` for ever) | **High** | An `internal` reply is ambiguous: treat it like no answer. Retry the same `ns`, `seq` and payload; `decideOp` already answers a recorded operation the same way, so a retry can't apply twice. Bounded: 3 tries with back-off. Past that, or on any `gap`, the session suspends, renews its claim (a fresh namespace through the existing resume path), reads the Store and tells the player. `invalid` stays final. No schema change. |
| 5 | Confirmed (`dispose` clears the timer and releases idlers, but not the operation in flight or the waiting ones) | Medium, with 1 | `dispose` settles every pending caller once, as `cancelled`. In flight: commit unknown; waiting: never sent. `idle()` after dispose resolves `cancelled`, and link travel stops on it. Nothing sends after teardown; repeated disposal is safe. |
| 4 | Confirmed (`pageshow` sets `sharesStats` but never `menu.setConsent`; the menu sends both switches) | **High** (rule 11) | On resume, the menu takes the worker's consent. A switch sends only its own field, and the worker merges it. A failed write re-reads the consent and shows it. Must land before any endpoint is set. |
| 2 | Confirmed (the toolbar probe's `endGame(tabId)` checks the tab only) | Medium (narrow race) | One cleanup helper: end or withdraw only when tab, document *and* namespace match what the step started from. Global reset stays separate. |
| 3 | Confirmed (rollback matches the document and `starting`, both shared by a second claim) | Medium (narrow race) | The queued claim returns its namespace; rollback uses the same helper. Rapid repeat clicks on one document coalesce into one summon (the product choice, tested). |
| 6 | Confirmed (`linkUsed` writes the spawn, then the hand) | Low | Write the hand first: it is true whether or not travel happens. Then the spawn, and travel only if both succeed. |
| 7 | Confirmed (`acc % FIXED_DT` in floating point leaves almost a whole step: 10/60 s gives 5 steps, then 1 more with no time) | Low–medium | Count the uncapped steps once; take the remainder from that count, clamped to [0, `FIXED_DT`); cap only the steps run. Sweep n/60 for n = 1…600, ±1e-12, and normal frame rates. Assert steps, remainder and alpha. |
| 8 | Confirmed (`endGameNow` and the summon await `telemetry.flush()` inside the queue; the fetch has no deadline) | Medium, **before any endpoint** | Delivery leaves the queue: the queued task stores the batch, and a separate sender delivers it with a 5 s `AbortSignal` deadline and bounded retry. It re-checks consent before each send, and keeps unsent samples. |
| 9 | Confirmed as bookkeeping (`sourceEls` keeps dead ids until looked up) | Low | No measurement needed: prune dead refs at each full scan, and reset both maps at teardown. |

**Follow-up from the reviewer (12-30):** finding 1 was reproduced in an isolated Node test, not in Chrome. R1 therefore adds a browser regression test, which must fail on the current code before the fix:
- the real extension;
- one inventory write forced to fail through a test-only fault hook, compiled only into e2e builds and checked absent from release `game.js` and the worker, like the preview markers;
- a later valid operation succeeds without a reload;
- after a reload, the Store holds exactly what was confirmed.

The reviewer's next pass is an adversarial physics audit; its brief is in the PR thread.

**Accepted from the improvement plan:** a README with setup, entry points, the test commands, and how to trace a summon. Also the ordering tests: deferred promises, no sleeps, and a passing control for each failure.

**Not now:** splitting `game.ts` and `play.ts`. The reviewer agrees that file length alone is weak evidence. Lifecycle and consent code may move out of `game.ts` only as part of fixes 4 and 5, where tests cover it.

**Order:** R1 (1 and 5), R2 (2, 3 and 6), R3 (4 and 8), R4 (7 and 9, and the README). Each PR is small and stands on its own. They run before any new work on saved items or travel, and alongside P2's exit, which is waiting on the owner.
