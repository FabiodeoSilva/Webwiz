# F0 exit review

**Date:** 2026-12-08 · **Against:** extension doc, Section 16.1 (exit gate) · **Plan:** `docs/plans/M1.md`, step A (group 1)

**All four exit items are met.** S1's first round was played and reported by the owner on 2026-12-08 (item 1). Item 4's ADR statuses were accepted as proposed by the architect on 2026-12-08 and are recorded in both ADR docs.

CI evidence: `main` at bbb7abc, [run 48079579739](https://github.com/FabiodeoSilva/Webwiz/actions/runs/48079579739) (7 of 7 jobs green, full S11 matrix), and `main` at 7250059, [run 48088939056](https://github.com/FabiodeoSilva/Webwiz/actions/runs/48088939056) (green). Answers 3 and 5 were first run in CI on [#52](https://github.com/FabiodeoSilva/Webwiz/pull/52) ([run 48084921003](https://github.com/FabiodeoSilva/Webwiz/actions/runs/48084921003)), and land with step A on `m1/g1`. Since ADR-022 the stable pooling applies to the nightly `timing` project; the PR lane keeps the counted checks.

| Exit item | State |
|---|---|
| 1. S1 round 1 played, recorded, and a provisional default preset picked | **Met** (2026-12-08) |
| 2. Walking skeleton through slice 3 green in CI; latency at a real 250 ms; zero tunneling pass-throughs | **Met** |
| 3. S4, S5 and S11 pass; normalization frozen | **Met** |
| 4. ADR-011–015 accepted or revised; ADR-001, 005 and 007 accepted where their spikes passed | **Met** (2026-12-08) |

## 1. S1 round 1 (met)

The owner played round 1 on the playtest build (`docs/playtest/S1.md`) and reported it on 2026-12-08. The architect's rulings on the results, recorded in `docs/playtest/S1.md`, section 6:

1. **Visible-surface geometry** (amends Section 5.5 and ADR-010): geometry comes from what is drawn, not from tags. Text lines are trimmed to the glyphs; rules and borders become thin solids; replaced elements and boxes with a visible background or border become solids; grouping elements that draw nothing have no geometry. Tags still decide material and abilities.
2. **Camera** (amends ADR-007's camera row): continuous vertical follow on a critically damped spring, the wizard about 40% from the top, a look-ahead when falling, no stepping.
3. **Movement tuning:** a faster fall than rise, a run that builds up from walk, Down alone drops through a one-way platform, and an `airJumps` setting (default 0).
4. **Plan step C** becomes visible-surface geometry plus tier-1 materials and abilities by tag, with S10's coverage gate.
5. **Tag-based geometry stays** as presets B and C, selectable in the tuning panel: a future "semantic mode".

**Provisional default: preset A, built on visible-surface geometry.** B and C keep tag-based geometry and stay in the tuning panel. It lands in group 2 with ruling 1, replacing B in `packages/content/src/tuning.ts`. S1 round 2 compares glyph-trimmed lines with per-word segments.

## 2. Walking skeleton through slice 3 (met)

Grab, carry, throw and heal go through `LocalRoomAuthority`; every gate in Section 11.1 is green. Figures from run 48079579739:

| Check | Result | Limit |
|---|---|---|
| Latency: grab round trip | 250.7 ms in the 250 ms build; 0.2 ms at 0 ms | Nothing lifted before the grant |
| Tunneling at 1,400 px/s | 0 pass-throughs in 56,557 throws onto 5,584 lines (United States, Mount Everest, Hebrew alphabet) | 0 |
| Frame budget, United States | 60.2 fps; game frame p95 0.20 ms, p99 0.30 ms over 1,230 frames; 0 forced layouts | ≥ 50 fps; p95 ≤ 5 ms, p99 ≤ 8 ms |
| Start-up, slowest median | 215 ms (United States, legacy); every fixture within its scan-unit limit | Units hard; ≤ 1,000 ms in CI |
| Bundle | `game.js` 68.0 KB gzipped; `relay.js` 760 B; fixtures 20.5 MB | 400 KB; 1,024 B; 30 MB |
| End-to-end | 178 passed at 0 ms; 122 at 250 ms; start-up 34 | All |

**Week 6, answer 5: scan frames pooled until stable.** In the `timing` project, the test summons United States until it has at least 3,000 play frames and the running play p99 after each of the last 3 summons lies within ±0.1 ms; at most 40 summons. The 4 ms cap is unchanged. Sample sizes:

| Run | Summons | Loading frames | Play frames | Play p95 | Play p99 |
|---|---|---|---|---|---|
| CI, 0 ms build (#52, before ADR-022) | 11 | 186 | 3,093 | 1.50 ms | 3.40 ms |
| CI, 250 ms build (#52, before ADR-022) | 12 | 199 | 3,266 | 1.50 ms | 3.50 ms |
| Local | 9 | 144 | 3,112 | 1.60 ms | 3.20 ms |

**Week 6, answer 3: Planck's clock.** `packages/sim/test/physics.test.ts` runs the seeded five-throw scenario with `Date.now` stubbed to a constant, checks that Planck called it, and requires a trace identical to the unstubbed run. It passes in CI.

**Week 6, answer 2: the time-of-impact miss.** The one-way rule and its post-step sweep stay in our wrapper. The upstream issue is drafted with a plain-Planck 1.5.1 reproduction: a bullet box passes through a static two-sided edge near its end vertex in 65 of 2,000 runs. It is kept in `docs/upstream/planck-edge-tunneling.md`; the owner may file it (architect, 2026-12-08).

Main was red once in week 6 (b8cdfdc: the start-up median on United States, Parsoid, was 542 ms against the old 500 ms CI limit). Answer 8 moved CI's limit to 1,000 ms and the 500 ms check to a reference machine (`pnpm startup:reference`, #51).

## 3. S4, S5 and S11, and the freeze (met)

Normalization v1 is frozen for English at `NORM_VERSION` 5 (2026-12-08; ADR doc, ADR-001's freeze note). Nothing is saved with an anchor before the freeze: saved anchors arrive with plan PR G.

| Spike | Result |
|---|---|
| S4, identity | `identity.test.ts` 29 of 29; verified on live Wikipedia in slice 1, including a redirect |
| S5, cross-engine normalization | 51 of 51 on 7 full pages and 43 content-only pairs; two listed engine differences (Water, Python) |
| S11, text across skins | 13 of 13 (Vector 2022, legacy Vector, mobile) |
| S11, layout matrix | Full on `main`: 360 of 360 layouts, 200 anchors each, pass bar 100% |
| S11, revisions | 50 pairs: right at high on 9,980 of 9,997 anchors anywhere (99.8%) and 429 of 579 on touched blocks (74.1%); 0 wrong at high |

Known gaps by ruling: images in multi-image templates (Season 0, answer 4); duplicate paragraphs get `BlockRef.copies` in plan PR G (answer 10).

## 4. ADR statuses (accepted)

The architect accepted the statuses below as proposed (2026-12-08, M1 group 1 report). The ADR docs' status lines carry them.

| ADR | Before | Accepted | Evidence |
|---|---|---|---|
| ADR-001 | Proposed | **Accepted** | S4, S5 and S11 pass at the frozen `NORM_VERSION` 5 |
| ADR-005 (with ADR-016) | Proposed | **Accepted** | Injection on summon only, idempotent; zero idle cost gate, including no content scripts after a dismiss; relay lifecycle cases. Link travel end to end lands in plan PR H |
| ADR-007 | Proposed | **Accepted** | 60.2 fps, 0 forced layouts; restore gate byte-identical; S11 matrix 360 of 360 |
| ADR-011 | Owner decision accepted; the rest Proposed | **Accepted** | Request → confirm through `LocalRoomAuthority`; latency gate at 250 ms; local IDs `l:p1` (answer 7) |
| ADR-012 | Proposed | **Accepted as direction**; details before multiplayer | Nothing built in F0 |
| ADR-013 | Owner decision accepted; safety design Proposed | **Revised:** the decision stays; the safety design stays Proposed until counsel signs off | Chat isn't in F0 |
| ADR-014 | Proposed | **Accepted** | Required permissions frozen and gated; no Wikimedia marks; tools use the owner-only token |
| ADR-015 | Owner decision accepted; storefront Proposed | **Accepted for the principle**; storefront later | No payments in F0 |

ADR-016 to ADR-021 are already accepted.

**Decide track, not on the exit gate:** the store listing (unlisted), the published privacy policy and counsel's engagement for ADR-013 have no record in the repository; the owner confirms or dates each. The privacy policy gates the tester package's telemetry endpoint (ADR-021, decision 7).
