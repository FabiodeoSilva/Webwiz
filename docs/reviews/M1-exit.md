# M1 exit review

**Date:** 2026-12-10 · **Against:** extension doc, Section 16 (M1 row: delivers and exit criteria) · **Plan:** `docs/plans/M1.md`, step K (group 5)

**Three of the five exit criteria are met in code and tests. Two wait on people: S12's verdict needs testers, and "all CI gates green" needs the group 5 checkpoint run (GitHub Actions is offline, so the checkpoint runs every lane locally, as groups 3 and 4 did).** Among the deliverables, S1's preset is the provisional one from round 1 (A). No final values have been reported since, so it stays open until the owner reports.

CI evidence: none new. Actions has been offline since group 3 (billing), and the stack `main` ← #59 ← #76 ← #84 ← #92 is unmerged until it is back. The checkpoint figures for `m1/g5` are recorded in the group 5 report.

| Exit criterion | State |
|---|---|
| 1. Playable on any English article | **Met** (P5 widened it to every `action-view` page in every edition) |
| 2. Every element responds (S10's coverage gate) | **Met** |
| 3. All CI gates green | **Open:** the group 5 checkpoint |
| 4. Stats and crash reports reach the test sink only after consent | **Met** |
| 5. S12's verdict: replays at other widths look plausible to testers | **Open:** testers |

| Deliverable | State |
|---|---|
| Tier 1 for every element; the four MVP materials | Built (C, E) |
| Affordance hints and targeting | Built (D), then replaced by one outline and the reach ring (ADR-024, decision 1) |
| Inspect | Built (D). Fallback line per material until the writers room's 30 lines arrive |
| Default shortcut | Built (B) |
| Pause menu, full restore | Built (F) |
| Link travel, basic, with one held item in `activeGame` | Built (G, H; P3 keeps it through clicks and Back) |
| Consent, stats, crash reports to a test sink | Built (I) |
| Spike S12, ghost runs | Built (J); verdict open |
| S1's preset as the default | Provisional: A since group 2; final values open |

## 1. Playable on any English article (met)

Eligibility is any `action-view` page in every namespace and edition (P5, ADR-024 decision 7). The only exception is special pages, which have page ID 0 and stay ineligible pending a ruling. *As built (K2, ADR-024 amendment 1): special pages now play with no page identity, except the account and settings pages on the deny list.* Evidence:
- `e2e/play.spec.ts`, `layout-scan.spec.ts` and `startup.spec.ts` run on every full-page fixture.
- `e2e/editions.spec.ts` covers he, ja, de, `Talk:Kettle` and `Category:Kitchenware`.
- `e2e/whole-page.spec.ts` grabs things outside the article (P4).

## 2. Every element responds (met)

S10's coverage gate (`e2e/classifier.spec.ts` with `support/coverage-probe.ts`) classifies every element inside the article content on every full-page fixture. It requires 0 errors and at most 0.2 ms per element at p95. Unknown elements become crates. Responses:
- hit reactions (`e2e/reactions.spec.ts`, E);
- inspect (`e2e/inspect.spec.ts`, D);
- grab, with holes and tangible props (`grab`, `holes`, `prop-text`, `image-grab`; E2 to P4).

## 3. All CI gates green (open: checkpoint)

`pnpm check` was green on every step of group 5 (#93 to #96 and this PR). `game.js` is 94.7 KB gzipped against the 400 KB budget. The full set is the checkpoint's job: `pnpm verify`, `test:e2e`, `test:startup`, `test:tunneling`, `test:matrix`, `test:latency` and `test:timing`, all with `PW_VERBOSE=1`. This criterion turns met when the checkpoint passes and the stack reaches `main` with CI back.

## 4. Consent before stats and crash reports (met)

`e2e/consent.spec.ts` checks this against a local sink:
- nothing arrives before consent;
- after consent, only closed-list metrics and scrubbed crash reports arrive, with no URLs, titles, IDs or text.

The gate "Telemetry endpoint empty" (`tools/gates/run.ts`) fails a production build with an endpoint. Flushing is event-driven, so no `alarms` permission was added. Required permissions are unchanged.

## 5. S12 verdict (open: testers)

Runs are recorded at 10 Hz against their own block table, stored as the last 3 per page for 10 pages, each at most 64 KB. A run replays as "Your echo" through the remote-wizard renderer, 200 ms behind. `e2e/ghost.spec.ts` records one run at 1280 px and replays it at 768, 1280 and 1920 px. Each replay is checked for:
- every frame placed;
- the prop resting on a line of the block it was thrown onto.

The screenshots and videos go to the `s12-replays` artifact.

**For the testers:** ground positions and props follow the text. Positions over the rest of the page (the contents sidebar) hang on the nearest article line, so they drift between widths: at 1920 px the echo ends far down the page. The verdict goes in the group 5 report when testers have watched the replays.

## Open for the owner

1. **S1's final values:** the preset that feels best after rounds 2 and 3, and the tuning panel's "Copy values" if sliders changed. They go into `packages/content/src/tuning.ts` in a follow-up PR. Until then preset A with round 1's movement values is the default.
2. **The writers room's 30 inspect lines** (not an exit criterion; the per-material fallbacks ship).
3. **Special pages:** keep them ineligible (recommended), or rule otherwise.
