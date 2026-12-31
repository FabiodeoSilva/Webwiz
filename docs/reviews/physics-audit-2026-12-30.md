# Webwiz — adversarial physics audit
**For the architect and builder · 2026-12-30 · test engineering**
 
**Reviewed version:** [FabiodeoSilva/Webwiz main, a3d7bd2ee8881430a882094a67b3d0f44d47bd14](https://github.com/FabiodeoSilva/Webwiz/commit/a3d7bd2ee8881430a882094a67b3d0f44d47bd14). GitHub resolved main to this SHA at the beginning of the audit. This is a review of that snapshot, not PR #205's old base or a proposed implementation. No repository, branch, issue, CI job, threshold, or committed test was changed.

## 1. Decision summary

**Recommend fixing the cross-plane/dormancy composition before extending physics in P3.** The baseline is green, but its tests isolate the features that fail when combined. The clearest counterexample is a single word that goes through a hole, sleeps in Back, goes dormant, and wakes. Its pocket no longer exists, its rebuilt fixture belongs to Play while its record says Back, and it falls through the location that was its support. There is also an independently reproducible admission hole when a dormant source is claimed again and a dynamic-body cap bypass when waking.

The 12-29 push-chain, heavy-carry/throw, and hanging-dormancy rulings are present in the specification. They are not implemented in this snapshot. I distinguish their missing behavior from failures of existing commitments.

| Priority | Finding | Evidence |
|---|---|---|
| P1 | F1. Back + dormancy loses both pocket and fixture plane | Executed, two independent assertions fail |
| P1 | F2. Back crossing at speed tunnels through pocket floor | Executed, 32/32 seeds |
| P1 | F3. Dormant matter no longer participates in unique-source admission | Executed on sim API |
| P1 | F4. Waking can exceed the dynamic-body cap | Executed on sim API |
| P1 | F5. Jay's pushed row penetrates stone at the fixture edge | Executed, 21/32 seeds at diagnostic 1 px |
| P1 | F6. Release can enter Play inside static matter | Executed on sim API |
| P2 | F7. Capacity-refused sensor strike allows a prop through its target | Executed; requires a contract ruling for sensors |
| P2 | F8. Stall arithmetic manufactures an extra tick | Executed, 53/115 integral-stall cases |
| P2 | F9. Known chain-energy gap remains red at seed 55 | Executed; acknowledged existing gap, not a new regression |
| P2 | F10. Host no-trap, shared-mask, source-current checks survive mutation | Full extension suite executed |
| P2 | F11. Transaction/replay oracles accept explicitly invalid observations | Executed counterexamples |
| Pending | F12. Hanging word does not go dormant | Executed against amended ADR-030, pending construction |

Severity is my engineering judgment: P1 is a model/physics integrity defect or live-cap failure; P2 is a contract/test gap or known risk. This is **not** a release or merge decision. Browser reachability is unverified; the Node probes are real production sim paths, not real Chrome reproductions. I did not reinterpret a green baseline as evidence that the reported counterexamples are safe.

## 2. Scope and evidence standard

Read CLAUDE.md first, then physics.md (L1–L8 and as-built law/invariant notes), P2.md, ADR-029 including amendments 6 and 10, ADR-030 including hanging words, ADR-031, sim world/loop and physics modules, extension props modules, and relevant tests. The numbered invariant definitions are scattered in this snapshot; I used the invariant table in tools/fuzz/README.md plus the physics.md amendments and ADR-031 I12. I did not assume a design document absent from main was authoritative.

Fetched a SHA-pinned GitHub source archive into isolated, disposable local working copies. Used Node 22.24.0 and Vitest 5.1.2, the same pnpm lockfile as the prior workspace. Offline install lacked one tarball, so reused the existing lockfile-matching dependency tree; regenerated/copied WXT-generated configuration for extension tests. First extension attempt failed before tests because .wxt/tsconfig.json was absent; after setup it was green. No results from that setup failure are counted as killed mutants.

Baseline commands from package directories: `pnpm test --reporter=dot`.

| Unmodified package | Result |
|---|---|
| packages/sim | 47 files, 976 tests passed (79.48 s) |
| apps/extension | 68 files, 631 tests passed (18.62 s, Node unit tests, including happy-dom where used) |

Mutation policy: one implementation change at a time in an isolated copy; exercise relevant original tests with --bail=1 (a failed assertion is sufficient to kill a mutant). A focused pass is escalated to the entire unchanged package suite before being called a survivor, where feasible. No seed skipped or threshold loosened to achieve a passing result. Bail is an audit optimization, not a change to a CI gate. Separate red exploratory tests are not included in baseline or mutation-suite counts. These are representative, targeted mutations, not exhaustive mutation coverage of every code branch. The ordinary gate suite and e2e/nightly were not run because this is a report-only audit. The Node sim defaults PREVIEW to true when the build constant is undefined; this is a deliberate test configuration, not verification of the compiled player build. Specific coverage absences are listed below. No mutation was committed or pushed.

### What is meant by a minimal repro

Each finding supplies a small scene or a deterministic seed plus an assertion, suitable for a named regression. Unless noted, the assertion failed with the unmodified code. These are hand-reduced test specifications, not results of a formal minimizer. The appendix preserves the actual local sim probes (including setup and exploratory assertions) so the builder can replay the precise experiments. Use the test names in sections 3–6 for the ordinary suite; do not land a permanently red test in main without its fix.

## 3. Ranked findings — already-built behavior

### F1 — P1: Back dormancy wakes a different physical world (ADR-030 D3, ADR-031 I12)

**Observed, seed 7.** One 10×10 atom loosened at (500,200), placed at (500,360) over a 100 px hole in the line y=400, page 1200×1000. After 180 ticks, it was asleep in Back, centre y=415.52036, pocket [0]. Enable default dormancy, advance 100 ticks. The record still says Back, dormant true, same y; pockets now []. Wake with box (480,380,40,100). After ten steps, centre y=449.13147 and speed 366.66667 px/s (D3 bound 0.32 px/s). A second run checked actual I12 after one step: `["prop 1 is in back but a fixture is in play"]`.

**Cause.** physics/planes.ts `settlePlanes` retains pockets by iterating active props only. Dormancy deletes the prop from that map, so the last pocket is destroyed. physics/dormancy.ts `wakeIsland` builds fixtures before inserting the prop into host.props. `planeOfCompound` defaults to Play when the prop is absent. No pocket reconstruction occurs for a body that is already below the line. Warm contact keys also exclude pocket fixtures (their userData is pocket, not kind/id).

**Named regression:** `D3/PL9 Back island rehydrates its pocket and filters before solving`. Above scene; assert at dormancy/wake that the same source key, pose, plane and pocket relationship persist. Independently inspect fixture category, mask, and I12 after every awake step. Assert first-step displacement under 0.5 px and first ten steps under 0.32 px/s, with the word on its pocket floor. The failing test needs only one word, not a stack.

**Recommendation.** Make pocket references part of island state and make reconstruction atomic: establish pocket and plane before fixtures/contacts; retain or rebuild correctly after epoch change. Warm start by stable pocket edge identity. Add a two-word Back stack and wake order regression after this single-word repro. Do not fix the speed by adding tolerance.

### F2 — P1: at-cap Back entry can start below its pocket floor (L5/I12, PL6)

**Observed, seeds 1–32, 32 failures.** Single line y=400, em=10, pocket bottom y=415. Hole x=450..550. In each seed r=seededRng(seed), let width=height=4+8r(), centre x=500, y=399−3r(); throw down at 1,400 px/s. Over 20 fixed steps every word reported Back, yet every centre crossed the nominal pocket bottom by a large distance. Seed 1: size 9.01659, final/max y=993.99179, almost at the page bottom. This is a centre-crossing failure even without an edge-penetration tolerance dispute. The source code uses a cap min(throwSpeedMax, per-em limit); the experiment uses the stated 1,400 input and shipped tuning, rather than forcing an override.

**Cause.** physics/planes.ts `fallThrough` detects the crossing after Planck has moved the centre, creates the pocket, changes plane, and returns without solving the remaining motion against that pocket. In a shallow pocket, a fast piece can already be below the floor. I12 alone passes a valid label with impossible motion. PL6 tests a gentle fall in a deeper three-line pocket.

**Named regression:** `PL6 one-line pocket catches a capped fall on its entry tick (seed 1)`. Assert Back transition occurs only once, and centre plus rotated half-height never passes the pocket floor (allow only the solver's already-established contact skin). Assert that the piece comes to rest on the pocket, not the page bottom. Add mirrored lateral/oblique entry and the too-wide negative control. Compute time of crossing, transfer at that time, then resolve remainder inside destination plane, including destination clearance.

### F3 — P1: dormant source can acquire a second owner in the sim (L1/I1/I3)

**Observed, seed 7.** Atom a has source span {block:"b",start:0,end:1}, at (500,200), size 10×10. Loosen with horizontal 1,000 px/s mass-10 strike, place at (500,900), turn on default dormancy, step 360 ticks. Original id 1 is dormant. `addCompound([{...a,key:"b"}])` returns id 2 (not null), and matterAt("b") says attached. Two distinct atom keys now claim exactly the same interval. Existing host ledger may stop this sequence via normal extension entry points; I have not reproduced two painted letters in Chrome.

**Cause.** `physics/admission.ts: addCompound, activationPlan, uniqueMatter` build uniqueness checks over host.compounds and ordinary active matter only. Going dormant removes the old compound from host.compounds. bodies.ts addProp uses a similar active-only list. Matter must remain owned while its solver body is absent.

**Named regression:** `I1 dormant atom owns its interval until restored (seed 7)`. After dormancy, try same key, different key/equal span, one-character overlap, non-overlap via addCompound, activateMatter and addProp. Expect only non-overlap accepted. Assert exact active+dormant atom union and no new solver body/events on refusal. Wake the original, verify same key and source span. Run again after deliberate restore: the original span should be claimable then. Only addCompound/equal-span was executed; the other entry points are targeted follow-up assertions.

### F4 — P1: wake bypasses the active-body cap (ADR-030, I7, L8)

**Observed, seed 1.** Construct sim with maxDynamicProps=2 (deliberately small scene parameter, no change to any production threshold). Loosen one word at x=200, y=200, place near floor, allow it to sleep and become dormant over 360 ticks. Add two unrelated ordinary held props at x=700 and 800. Both succeed. Wake the word's island by `wakeIn({x:180,y:950,w:50,h:50})`. propCount returns **3**; dormantAtoms 0. The configured cap is 2.

**Cause.** wakeIsland unconditionally creates every body in the island. Admission and regular splits check active count, but wakeNear/wakeIn/awaken can bypass it. With multiple islands, an approach can force wake of several at once. The body-pressure heuristic is not a reservation.

**Named regression:** `I7 waking island at full body cap is atomic`. Assert count never exceeds configured cap before or after wake; no island partially wakes; record/source ownership unchanged on refusal. Also a 150-cap case at shipped settings. Architect must specify legal resolution when an approaching active body needs collision with a dormant island too large for available capacity: reserve whole-island capacity, reclaim only eligible cohorts (L8), or supply safe sleeping geometry until awakening succeeds. Do not permit invisible support or break the cap in the interim.

### F5 — P1: pushed row penetrates stone with its corners while centres stay outside (ADR-029, L4)

**Observed, seeded 32 scenes, 180 ticks each.** Four upright words (w=8+12r(), h=12+8r(), same per scene), initially side by side at y=500−h/2 against the left side of the wall at x=700, wall 20 px thick from y=0..500, floor line y=500. Jay starts x=520, feet on that line, moves right. Oracle independently computes rightmost rotated box edge. In **21 of 32** scenes, at least one centre remained on the near side but its physical edge entered stone by more than 1 px (diagnostic threshold, not a proposed gate). Seed 5 penetrated 7.15492 px at tick 36, with contacts on 164/180 ticks. Seed 4: 1.56076 px at tick 30. These are actual geometric overlaps, not Planck's AABB padding. I did not prove the entire body crossed the wall in these cases.

**Cause.** jayPreSolve only disables pushes into an individually too-heavy body; meetMatter clamps by touched mass and observed give after contact. keepOutOfStone checks only centre crossing/inside; it ignores corners and complete crossing of a thin solid if both endpoints are outside. The late report can arrest the controller but cannot undo kinematic work already delivered to a chain.

**Named regression:** `T3c four light words against stone, fixture penetration (seed 5)`. At each step assert SAT depth against the static shape (not centre, not AABB alone). For this axis-aligned wall, rotated rightmost corner is sufficient. Assert Jay stops/strains when the grounded push path reaches wall; no repeated acceleration through it. Use existing documented numerical penetration bound; architect should make that bound explicit independently of contact skin. Keep the diagnostic 7.15 px evidence. Also reverse push direction and reverse stable-key insertion order. The December 29 chain ruling directly addresses the mechanism, but post-contact-only changes need the pre-solve safety rule in §6.

### F6 — P1: plane entry inside a wall is considered clear (ADR-031 decision 3, PL2/I6)

**Observed, seed 1.** Wall rectangle x=500..600, y=200..500. Carried 20×20 prop centered (550,300) in Near, `throwProp(id,0,0)`. Immediately prop.plane = Play, x=550 y=300, I12 returns []. The original carried prop may be created or moved in Near through Play matter (the plane contract permits this). This is a sim API reproduction, not a claim that a particular UI input always reaches it.

**Cause.** clearInPlay only compares torso and active Play prop fixtures, skips sensors, and excludes all static level fixtures (and dormant records). PlaceAt clamps to the page edges but not interior stone. A newly released object can be inside a wall when keepOutOfStone's previous-centre condition is already false; eventual solver ejection is not an atomic transition.

**Named regression:** `PL2 release into Play wall waits in Near`. In above minimal scene, release must remain in original plane until a spot is clear of static and dynamic destination geometry; assert no penetration, identity unchanged, no teleport. Repeat with overlapping attached source, one-way line (allowed touching from correct side), and dormant Play prop. Specify how to resolve a zero-velocity release that cannot ever reach a clear position; waiting forever in Near is not a satisfactory unspecified outcome.

### F7 — P2: capacity-refused sensor hit does not act physically solid (L8/L5 vs ADR-029 decision 8)

**Observed, seed 1.** Gravity zero to isolate contact. Attached 12×40 atom at (500,300), ordinary 40×40 crate at (440,300) thrown at +1,400 px/s. For 8 steps, admissible source a, budgets {bodies:0,atoms:0,rects:0}, rectsByAtom a=1. Actual demand **{bodies:1,atoms:1,rects:1}**, atom stayed attached, no loose compound, crate centre advanced to **626.66667**, vx=1400; it passed through the target. A preliminary smaller-crate attempt did not establish capacity demand and is not the evidence.

**Cause.** strikeWithProps sweeps attached sensors; strikeNow reacts to a sensor hit only if loaded.loose !== null. This preserves the earlier no-double-impulse reaction behavior but also has no blocking path when a freestanding attached target refuses for capacity. Extension's direct wizard strike wrapper correctly distinguishes capacity reclamation from incidental contact, so this example is not evidence of wrongful healing.

**Contract clarification needed.** L8 says capacity-refused strike resolves as solid; ADR-029 decision 8 keeps attached words as sensors for props; L8 also explicitly disallows reclaiming for incidental physics. If solid only refers to the wizard landing/direct strike, document that exception. If it includes thrown bodies, this is a defect. The new impact self-break rule requires a physical impulse even when the hit target cannot detach; a refusal of topology must not delete contact physics. Do not add a second impulse when a real blocking fixture already resolved it.

**Named regression:** `L8 denied attached sensor hit retains geometry and resolves closing motion` with the confirmed shortage, no crack/cut/loose events, no source change, no reclamation and no crossing an opaque attached target. Paired control: same shot with sufficient budget does release. For literal solid scanner geometry test a real solid overlapping the sensor as a separate case.

### F8 — P2: a clamped integral stall manufactures a tick (fixed-step contract/I10)

**Observed.** For n=6..120, fixedSteps(0,n×FIXED_DT) then fixedSteps(remainder,0) minted one tick in **53/115** cases. Minimal from scan: n=9, returned steps=5, accumulator=0.016666666666666663, alpha=.999999999; next zero-elapsed call returns steps=1. n=10 and n=11 do the same. JS floating-point % reports almost a whole tick for integral multiples. On ordinary 30, 60, 144 fps and a mixed stall schedule, a 120-tick input trace indexed by tick reached exactly the same wizard state (positive control). Thus equal-tick controller determinism passed, while frame accounting itself failed.

**Cause.** loop.ts uses epsilon-adjusted floor and raw modulo together. They disagree near a tick boundary. Another mutation that drops *every* fractional remainder (M10) passed all 976 sim tests. The named stall test merely asserts remainder < FIXED_DT, which accepts a value infinitesimally below a full tick.

**Named regression:** `fixedSteps integral backlog drops all whole ticks, keeps only phase`: n=9, 10, loop all n=6..120; verify steps=5, remainder≈0 (numerical epsilon), next zero elapsed steps=0. Then n=8.25 verify alpha≈.25 and next elapsed=.75×FIXED_DT yields exactly one tick. For full replay use a command queue by intended simulation tick; check full per-tick state/events, not just terminal position. A stall intentionally drops wall-clock time, so equal wall-clock states are not promised across stalls.

### F9 — P2: shipped energy watcher has an acknowledged failing seed

**Observed, 29 extra fixed seeds** of the exact kickRun/watcher from energy.test.ts: 1,3,4,6–21,24–32,55 (four original regression seeds are already in baseline). Only seed 55 failed: step 676, piece 7 at **333 px/s**, oracle's bound **257 px/s** plus current 60 px/s slack = 317. The code comment explicitly records this gap and the December 29 ruling (WEDGE=3). No new tolerance was invented, no seed skipped, no claim that translational speed proves complete energy conservation.

**Named regression:** `P2 energy seed 55 — pile escape, step 676`. Re-run kickRun(55,677) against the existing watcher; it must return []. This truncation is a proposed prefix reduction, not a separately executed minimized trace. For a more decisive mechanism regression, capture kinetic+rotational energy and contact impulse work of the local group, Jay/boot work, gravity and damping before/after each substep. The current global-fastest/same-step-strike bound allows unrelated fast matter to justify spontaneous velocity in a distant body and omits spin. A local oracle should construct a two-island scene with one fast harmless prop and an independently quiet stack; mutate one quiet body's velocity and assert violation despite fast prop. No retuning WEDGE, slack, or cohesion to hide a failing seed.

### F10 — P2: three untested host restoration guard clauses

**Executed mutation evidence:** Each of the following single changes survived the *entire 68-file, 631-test extension unit suite* (after an unmodified green baseline).

- M08b: destinationBlocked always false in props/retirement.ts reclaimFor. Existing candidate-ranking unit checks can be green even if producer never supplies the blocked flag. **Catching test:** actual createProps host, admissible strike with no capacity, only candidate dormant/resting; place Jay, then separately a held prop, then a resting prop over candidate's original hole (away from its loose body). Assert no source restored, no body removed, no changes to ledger, source mask, or budgets. Unobstruct, strike again and assert restoration of the eligible cohort only.
- M22: remove retained shared mask exclusion from restoreMatter's closing set. **Catching test:** split a masked source into two matter owners that share a single mask; restore one legitimate owner while other remains (including rollback/drop/epoch routes), assert mask stays open until last owner leaves and the surviving atom remains drawn/owned, later close exactly once. If all valid host paths always restore whole cohorts, this is defensive/possibly equivalent for current inputs; prove that invariant through actual host calls instead of inferring safety from an uncovered guard.
- M23: sourceCurrent always true in reclaimFor. **Catching test:** create resting loose source whose underlying text changes after extraction but before reclaim; arrange only this cohort can free the requested space. Assert the capacity refusal does not heal it, no stale text forced onto the page, and subsequent legitimate L7 reconciliation resolves it. Use real source and host witness, not artificial pickAtCap inputs.

**Additional code-side risk, not executed as a host repro.** dormancyAfter directly calls restoreMatter for oldest dormant island over dormant-atom cap, without reclaimFor's eligibility flags. Its comment says it may be unable to retire a held cohort member, but restoreMatter does not check held/occupancy itself. D5/D13 and I6 need a composed test that covers both cap paths, shared masks across islands, and destination occupancy. Do not infer a real-browser trap from this static observation.

### F11 — P2: invariant oracles accept bad records (executed counterexamples)

In happy-dom/Node audit, the real helpers in extension/test/support/tx-invariants.ts returned [] on each of the following:
1. sourceAgreement: publish commit for object a with sources=[] (no source census).
2. epochWitness: witness=1, commit=2, outcome=commit without reason="stale-witness".
3. restoreDecision: via=cap, outcome=commit, restoration spot exactly overlapping Jay, held and resting boxes.
4. grantLifecycle: grant ownership 3 then release outcome=failed, counted as released even though it was not confirmed.
5. In shared campaign.ts, same({vx:NaN},{vx:Infinity}) returned true and same(-0,0) true.

**What these demonstrate.** The assertion is blind to the specified shape; not proof that the production host has emitted each shape. The L7 contract allows a successful remeasurement/revalidation: if old witness can be replaced, the event needs an explicit refreshed witness, not an oracle that assumes any old epoch is safe or unsafe. A failed release can legitimately be terminal only if authority state proves it is no longer owned (e.g. stale is independently checked).

**Named regressions:** `I2a committed source has a non-empty expected source census`; `I8 old witness requires explicit validated remap`; `I6 cap restore rejects occupied spots`; `I5 release failure is not a confirmed release`; `I10 non-finite and signed-zero policy checked explicitly`. Compare expected source intervals and owner set from input model, not only record's own sources. At teardown compare live authority state, not just count of terminal messages. Serialize finite numerical state distinctly, take deep snapshots, and decide explicitly whether signed zero is semantically meaningful. Non-finite state must never be silently equal.

### F12 — Pending amended ADR-030: hanging word never becomes dormant

**Observed against new ruling, seed 1.** Six 10×18 grouped letters centred x=305..355, y=409, line y=400. Strike from right at 700 px/s, mass 1; hinge a0 at (300,409), strength 126.5625 kg·px/s, reference angle 0, limit 2.96705972839 rad (170°). Enable default dormancy; after 1,800 ticks the prop is asleep, angle 1.59700934561 rad, hinge intact and unchanged, dormant array empty.

**Cause:** `dormancy.ts mayRest: if (host.hinges.has(id)) return null;` is a deliberate old exclusion, contradicted by amended ADR-030. Simply removing it is not a fix: mutant M16 passes all 976 existing sim tests and would destroy a joint/body without recording hinge information or recreating it. Pending work, rather than an older built D1–D9 regression.

**Named regressions:** D10 with the actual setup; after sleep+1000 ms body count drops, draw/ledger fixed, joint+anchor resource removed. D11 regenerate same pivot (0.5 px), reference angle/limit (0.5°), remaining strength, and first-ten-step D3 bound. D12 put a rider on the hinged compound and require one island; D13 reclaim safe whole island at cap. Also test pivot source disappears on epoch change and held/carry transition; verify same material/atom key. Use physical hinge state, not only woken event order.

## 4. Mutation pass — complete run ledger

K = at least one existing test's assertion killed the mutation. S = survived the full unchanged package suite. For compactness, package directory is omitted from paths (sim/src or extension/lib). Every S below ran the whole package's tests, not just its nearest file. Failed initial setup attempts M07/M08 are listed separately, then retried as M07b/M08b. M19 was initially focused after the setup was repaired; M19b confirmed its full-package kill. A mutation is not a fix, and a surviving mutation does not necessarily demonstrate a reachable production defect.

| ID / contract | Single planted change | Outcome / existing detecting test or proposed missing assertion |
|---|---|---|
| M01 L1/I1 | physics/admission.ts: bypass sourceOverlap rejection | K — physics invariant fuzzer caught duplicate source |
| M02 L2/I3 | publication.ts: translate same body 8 px while loosening | K — pieces.test law test 2, pose continuity (549 vs 541) |
| M03 L3 | publication.ts: choose lowest rather than highest stress ratio >1 | K — pieces.test tilted glyph loaded end ([b,c,d] instead of [d]) |
| M04 L4 | contact.ts: remove friction impulse cap | K — contact.test, moving vs fixed relative closing speed (200 vs 120 tangential impulse) |
| M05 L5 | physics/contact.ts: choose farthest rather than first intersection | K — pieces.test law test 5, hit piece instead of solid |
| M06 L6 | world.ts: override judge result to false | K — pieces.test law test 6, hard landing never broke |
| M07b L7/I8 | props/admission.ts: remove sourceCurrent check from delayed-grant admission | Focused 21 pass; full K — image-weight.test delayed grant after image src changes |
| M08b L8/I6 | props/retirement.ts: destinationBlocked false | **S — 631/631**, F10 actual host blocked-hole test |
| M09 I7/I9 | physics/retirement.ts: omit solver destroyBody on removeProp | K — fuzzer body census |
| M10 I10/fixed-step | loop.ts: discard fractional phase on capped frame | **S — 976/976**, F8 capped fractional-phase test |
| M11 I11 | physics/structure.ts: remove occupied.has(id) for cargo in setContainments | **S — 976/976**. Add two distinct valid shells with intersecting cavities and same independently valid cargo; reject entire relation transaction and preserve previous relations. The local footprint check rejects identical cargo repeated within a single cavity, so use cross-shell duplicate membership. Preview/P3 risk. |
| M12 ADR-031/I12 | planes.ts: add GROUP_PROP to non-Play plane masks | **S — 976/976**. This unilateral mask mutation is likely behaviorally equivalent with current reciprocal filters (Play still refuses the contact); it violates mask declaration, not evidence of a cross-plane collision. Assert exact allowed filter pairs/category/mask independently for every fixture, not just observed contacts. M25 is the stronger behavioral plant. |
| M13 hinge strength | hinges.ts: suppress overload break, held exception retained | K — hinges.test, over-share hinge lets go |
| M14 hinge stop | physics/host.ts: omit speculative stopHinges | K — hinges.test 135° fast swing, 2.4443 vs 2.3762 maximum |
| M15 energy/static exclusion | physics/host.ts: omit keepOutOfStone | K — energy.test seed 2 (known repaired behavior) |
| M16 ADR-030 hanging amendment | dormancy.ts: remove hinge dormancy exclusion without rehydration | **S — 976/976**. D10–D13 absent as executed in F12; do not adopt this mutation as implementation. |
| M17 L3/L8/I4 | publication.ts: bypass remaining-body budget test for split | K — pieces.test tilted glyph test under zero budget |
| M18 energy/cap | bodies.ts: remove launch velocity cap | K — physics.test lower of throwSpeedMax and protocol cap |
| M19b L8/I4 | props/retirement.ts: break rather than return when candidates cannot fill demand (partial reclaim) | Focused 34 pass; full K — image-fracture.test insufficient capacity cohort |
| M20 I5/I7 | props/retirement.ts: omit releaseGrant on ordinary removal | K — transactions.test arrival, publish, remove, release |
| M21 I9 | props/retirement.ts: don't close restored holes | Focused 29 pass; full K — image-fracture and paint-fracture restore |
| M22 I2a/I9 | props/retirement.ts: remove shared-mask retention filter | **S — 631/631**, F10 shared mask partial retirement test |
| M23 L7/L8/I8 | props/retirement.ts: sourceCurrent always true for reclaim | **S — 631/631**, F10 stale candidate source test |
| M24 I2a oracle | test/support/tx-invariants.ts: remove mask check | K — transactions.test planted records. This proves one subcondition only; F11 still demonstrates missing census. |
| M25 I12 | planes.ts: don't update fixture collision filters on transition | K — jay-contract PL7, actual unwanted torso contact at step 0 |
| M26 L3 | publication.ts: cut every over-strength boundary rather than only worst | K — pieces.test tilted glyph, wrong first child [b] instead of [d] |
| M27 I4/L8 | physics/admission.ts: ignore gate.admissible source membership | K — pieces.test atomic denied atom, body 5 freed instead of null |

**Summary:** 27 distinct effective mutation IDs including one test-oracle self-test; 20 killed, 7 full-package survivors (4 sim, 3 extension). Initial M07 pattern did not match the actual code; M08 first run failed from missing generated WXT config; those attempts do not count. The actual M07b, M08b, and M19b outcomes above replace their initial runs. Full-package runs used unchanged tests on separate source copies: M10, M11, M12, M16 each passed 47 files/976 tests; M08b, M22, M23 each passed 68 files/631. This is not a computed mutation score for the repo: the sample was chosen for risk, and M12 may be equivalent under reciprocal masks, M16 is testing a pending contract.

### Mapping requested laws and invariants

| Contract | Evidence from the mutation pass and new probes | Remaining gap |
|---|---|---|
| L1 one owner | M01 killed; F3 dormant duplicate red | End-to-end asynchronous claim/fracture across dormant source |
| L2 continuity | M02 killed | Exact atom world-point velocity/angular momentum after asymmetric split and host paint atomicity |
| L3 topology/one split | M03/M26 killed, M17 killed, 89 split positive control | Simultaneous distinct contacts through hinge break and cross-plane split; explicit graph fracture under P3 |
| L4 normal/contact impulse | M04 killed, simple mirror pass | Full energy/work and one equal/opposite impact for rotating unequal masses, not just centre speed |
| L5 occlusion | M05 killed; cap thin-solid pass, Back failure, sensor refusal red | Sweep rotating fixtures and true time-of-impact across new planes |
| L6 before landing | M06 killed, named tests green | Adversarial multi-line refusal/retry path with moving supports across plane/dormancy |
| L7 epochs | M07b killed, M23 survivor, F11 witness gap | Actual stale-layout asynchronous revalidation; scroll/mutation browser behavior; local reconciliation is P3 |
| L8 no inappropriate healing | M08b/M22/M23 survivors, M17/M19b/M27 killed, F7 red | Host cap/occupancy exact browser state; solid vs sensor ruling |
| I1 exclusive ownership | M01 killed, F3 red | Active+dormant+ordinary source union independent of host |
| I2a model draw agreement | M22 survivor, M24 killed, F11 empty sources accepted | Observer must project complete inventory/ledger/draw relations across transactions, not merely at publish |
| I2b painted agreement | Not executed, no browser mutation | C1 owned by Codex after P2 exit; actual pixels/hidden intervals, duplicate drawn keys, Back clipping |
| I3 identity/continuity | M02 killed, F1/F3 red | Velocity, spin, mass and topology continuity across asymmetric split/wake |
| I4 atomicity | M17/M19b/M27 killed | Denied plane transition and waking are transactions too; full before/after snapshot |
| I5 authority | M20 killed, failed release oracle red | Real delayed/reordered/dropped messages with source restoration; protocol campaigns not rerun |
| I6 no trap | M08b survivor, F6/F11 red | Real host destination clearance under cap, one-way lines, dormant/held matter |
| I7 resources | M09 killed, F4 red | Actual peak resources including pending/wake/hinge anchors/pockets, dormant retention bytes |
| I8 current geometry | M07b killed, M23 survivor, F11 red | Fresh source witnesses explicit, stale geometry refuses across all paths |
| I9 restore | M09/M21 killed, M22 survivor | Byte-identical DOM/dismiss including Back, Fore, dormant and delayed grants (not run) |
| I10 determinism | M10 survivor, F8 red; equal tick movement passed | Stateful controller+physics+host replay across browser frame schedules, not just arithmetic and wizard tick trace |
| I11 containment independent | M11 survivor | Cross-shell duplicate cargo, carried/cross-page ownership, hollow preview only |
| I12 planes | M12 survivor, M25 killed, F1/F2/F6 red | Exact filter audit including dormant reconstruction, transitions, static/destination and Back pocket physics |

## 5. Seeded adversarial evidence, including passing tests

All runs use fixed seeds and ordinary production sim API. The reported 32/64 etc are case counts, not statistical confidence estimates. Temporary probe code sets throwSpin=0 for the isolated scenes to decouple random spin from geometry; that is a scene choice, not a product tuning change. The extra energy watcher uses the original shipped spin and tuning. No live Wikipedia was used.

| Probe | Cases / setup | Result |
|---|---|---|
| Energy kick extension | 29 extra seeds, 1,200 ticks each | 28 pass; 55 fails at step 676 under current watcher |
| Thin static wall | seeds 1–48, both directions, random side 3–13 px and wall 1–4 px, 1,400 px/s, zero gravity | 96/96 did not cross; centre oracle only, no edge/rotating contact claim |
| Fast Back crossing | seeds 1–32, shallow 15 px pockets | 0/32; F2 |
| Pushed row | seeds 1–32, 4 words, 180 ticks | 21/32 exceed 1 px diagnostic edge penetration; F5 |
| Mirror | seeds 1–64, horizontal opposing strikes and positive vertical component, free crate, mirrored contact point/same mass and speed | 64/64 matched reflected linear v within 1e-8; max absolute difference 0. This was impulse-level mirror, not a complete mirrored pile trajectory |
| Equal-tick input trace | 30/60/144 fps and alternating integral stall/half-step frames, 120 ticks, move/jump/release/reverse | Exact terminal wizard state all four. Integral stall zero-dt probe fails 53/115 (F8) |
| Ordinary dormancy wake | seeds 1–24, stacks 2–5, randomized width 36–48 and lateral offsets ±2, settle 300, dormancy 100 ticks | All 24 dormancy/wake scenes: first displacement <0.5 px and peak speed <0.32 px/s for ten steps |
| Back wake | seed 7, single word | F1 red: pocket disappears; category mismatch; 366.67 px/s |
| Hanging dormancy | seed 1, six letters, resting hinge | F12 red (amended future ruling) |
| Hinge stops/strength | seeds 1–32, mirrored hinge side, varied start within 0.01–0.16 rad of ±170°, 240 ticks | all 32 approached stop (within 0.1 rad), no observed overshoot beyond existing 0.05 rad test tolerance; while intact strength exact. Existing planted break test killed M13; strict 0.5° wake check not possible until amendment built |
| One split per compound per solve | seeds 1–32, six loose graphemes, varied tilt, 120 ticks | 89 actual splits, no duplicate parent id within one step. Setup all six atoms loose asserted. Existing selection mutant killed. Not proof of multi-strike reentrancy before/after step |
| Direct capacity refusal | original pieces.test tests in baseline | green for atomic gate, zero bodies/atoms/rects and judge refusal |
| Thrown capacity refusal | seed 1, 40px crate, real shortage | red physical blocking, F7; target remains attached |
| Plane release/wake | seed 1 and seed 7 | F1/F6 red; existing PL1/5/6/7/9 positive controls pass baseline |
| Dormant admission/wake cap | seeds 7, 1 | F3/F4 red |

No evidence that **all possible** strikes obey the energy bound or that all thin edges are safe. On the contrary, existing synthetic isolated and broader dense scenes have different results.

## 6. Review of the four new rulings (proposed composition, not implementation)

Read ADR-029 points 6 and 10 as amended 12-29. The code in world.ts meetMatter still computes M from c.massKg, uses BLOCKED_SHARE and strain grace only; jay.ts pre-solve checks individual body mass. Carry/throw factor in extension props/carry.ts still applies only under preview and physical image/fixture condition (imageThrowFactor). loadOf receives the supplied Jay mass, with no mandatory held-mass input. Physics already collects solver impulses from *both* sides of loose compound contacts in host.ts post-solve, then fractureLoose chooses a worst boundary. Ordinary non-compound props have no such multi-atom structure. The new rulings are therefore not four independent toggles; they need a consistent order, units and ownership transaction.

### 6.1 Push chain + carry weight + support

**Recommended contract.** Start from every opposing Jay contact in Play, traverse directed contacts within ±45° and riders upward, with stable matter-key order, count each body once (multiple fixtures/paths are not multiple masses). Freeze traversal against a coherent contact snapshot. Stop on held/static/inactive destination obstruction or limit >32 (infinite/strain). Ignore floor normals as lateral blockers; a rider's support normal is a separate directed edge. Identify where gravity-facing support load travels vs where push mass travels; don't count the carried mass twice if holder and support both enter a graph. Wake whole applicable dormant islands first or conservatively block until reservation succeeds (F4). Cross-plane contacts should not enter a chain; shared-level fixtures need explicit treatment.

**Critical ordering question.** ADR-029's one-step lag deliberately permits |v|dt overtravel. Chain clamp applied only in controller after physics does not prevent the first kinematic shove or corner overlap from F5. Use an independent pre-solve/sweep/blocking rule for static-backed chains with an explicit penetration bound. Store grace state by direction plus stable contact/chain witness; if a split or plane change invalidates it, re-evaluate. On turn, stop, jump, leaving ground or gap >4 px, expire immediately. Do not keep stale masses for six steps through a fracture. Avoid using the same smoothed gait speed in physics.

**Carry mass composition.** For held mass h, scale unburdened movement (up to 32 kg unchanged, linearly to run .60 and jump height .75 at 96). Jump **velocity** scales by sqrt(height factor) for constant gravity; multiplier .75 on velocity yields .5625 height, a different rule. Use one effective speed envelope: loaded walk/run cap first, push factor on that envelope (architect confirm min/product for running vs walking). Support receives (70+h)g, not simply the carry-speed scale. The existing LOAD_RATIO=10 and SUPPORT_RATIO=4 clamp dynamic transmitted weight in bodies.ts to protect solver stability; attached-page and dynamic-support load paths may then disagree. Need a ruling on whether a fragile dynamic support fractures under full effective load while actual solver force stays capped, and how to avoid double work from artificial force plus impact.

**Proposed tests:** T3b/c/T4b–d exactly as ruled plus diamond contact graph (same rider through two chain members counted once), chain lengths 32 and 33, floor not counted as wall, rider sliding off, body splits at tick 3 of grace, dormant neighbor with full body budget (F4), holding 2/32/64/96 kg while pushing 32/64 kg rows, jump-height measured from actual apex. Verify release restores movement next simulated tick; rejected ordinary release (authority still held) does not prematurely unburden Jay. Test standing on a fragile support whose capacity is strictly between Jay-alone and Jay+96 load using existing data, not changing cohesion.

### 6.2 Equal-energy launch

The stated formula gives translational energy E = 0.5*m*min(1,32/m)*v0² (using consistent metres/sec for joules). Momentum p=m*v0*sqrt(32/m) for m>32. At a 1,400 px/s requested cap, 32/64/96 kg leave at approximately 1400/990/808 px/s. The heavier bodies have **√2 and √3 times** the 32 kg momentum. Their translational kinetic energies match. This is not constant total (linear+rotational) energy if seeded spin is unchanged and inertia varies. Architect should decide whether equality is expressly translational (the amendment formula implies it); keep spin independently bounded, or include it in energy budget if claiming total-energy equality.

One shared launch function across local ephemeral props and authority-confirmed ordinary props, before wire conversion to em/s. Apply the factor exactly once, at the frozen mass/launch snapshot. Authority delay must not cause a second reduction or incorrectly clear carried load early. Near/Far waiting must not silently gain energy at plane transition. A throw toward a pointer at max range differs from forward default throw direction; test both and both signs.

**Proposed regression:** same 32, 64, 96 kg geometrically similar props, identical requested velocity, independent observed physical velocity and recorded authority launch (not just data helper outputs), compare translational energy and momentum. 2 kg unchanged. Placement does not call throw factor or assign random spin.

### 6.3 Self-break on impact + one split budget

Existing post-solve already records physical impulses on both sides; do not apply another manual impulse for a striking prop. Attached sensors use sweep and manual reaction and do not produce the same solver contact record. F7 shows why the blocked sensor case needs a deliberate rule. The full j applied to target and projectile must be equal/opposite at a common contact point for a resolved pair, with friction constrained, and effective mass including rotation. Material's softness/restitution shapes impulse; "soft" is not a separate magic threshold.

For a split, compute stress from contact load, compare existing cohesive law, choose only highest ratio per pre-step compound. Distinguish cutting attachment, breaking the hinge, and splitting cohesion. A cap refusal suppresses the topology change, not the collision or its impulse; incidental/self-break cannot trigger healing. A two-sided event may want two extra bodies when only one is available: specify allocation using stable key order or an atomic two-sided fracture plan. Physics must not depend on arbitrary iteration order by allocation ID; when one side cannot split it still takes the same impulse, but given identical physical scenes and different insertion order, the policy must be explicit. Avoid capacity demand from the projectile unintentionally reclaiming unrelated sources. Retain source/plane/ownership and velocity at each child's **actual centre of mass**. Current splitLoose samples parent's velocity at the new group's bounding-box center; for nonuniform mass, recomputing fixtures may shift COM. Test linear and angular momentum across fracture with unequal glyph masses and a spinning parent. This is a code-reading hypothesis, not a reproduced momentum violation.

An ordinary 40x40 addProp is one fixture and has no coherence boundaries. If heavy ordinary props are intended to self-break (e.g. STONE), define when they are promoted to multi-atom matter and their source/cargo/saved identity; no scripted cuts, no invented atoms. The architecture must distinguish ephemeral word compound split vs saved ordinary prop and prevent a saved item's segments becoming additional saved owners.

**Proposed tests:** STONE thrown end-on against solid wall splits by highest ratio; same rotation/energy mirrored gives mirrored break; gently placed on floor and flat fall from carry height do not; collision with light soft target yields small stress on both. Add collision with exact no-extra-body budget and assert no split, no healing, same impulse. Capture per-step split event parent and lineage; child cannot split again within parent's original step. For two eligible bodies, one free slot, assert deterministic allocation and unchanged atom union.

### 6.4 Combined acceptance scene: heavy throw into a pushed row backed by a wall

Run this as a *single* integrated experiment after the new implementation. A 96 kg, multi-letter projectile is hurled end-on at a Play row of two 32 kg props, one rider, ending against a static wall. Jay pushes same direction; repeat mirrored, with reversed insertion order, with an obstacle in Fore instead of Play, with a dormant row member (recorded mass included). Add branch where one extra body fits, then none; seed spin and offsets deliberately.

Per tick, independently inspect: (1) effective carried speed/load prior to confirmed throw; (2) projectile's launch energy; (3) chain body set, total mass and blockage reason, grace lifetime; (4) pre/post physical pose, translation/rotation speeds, contact normal and impulse on both sides, control work, gravity; (5) static fixture penetration and actual I12 category/mask, no contact across planes; (6) each original compound's highest-stress bond, at most one split, no duplicate/lost atom, same plane or legal transition; (7) capacity consumed and no incidental reclamation; (8) same commands at equal ticks under capped frames and exact teardown. Negative control: make only the wall Fore and confirm Play is not blocked by it (page-derived ground is the per-plane exception). This exposes order conflicts that independent rule tests cannot see. New rulings are not implemented in this audit; this is a test specification and architect decision request, not a claim of executed outcome.

## 7. What the existing invariant fuzzer cannot see

I did not duplicate the campaigns. I examined their generators and assertions and planted the source overlap/resource violations as controls (both caught). Keep those tests. The baseline already includes the Layer 1 suite. Their declared README coverage boundaries are largely accurate.

- Layer 1 physics replay constructs 8 source slots, a fixed horizontal strike from left, sparse carry/throw/reflow/dismiss actions. No Jay body/boot, no true DOM hole overlay, no dormancy options, no hinge-material tuning/explicit stop, no Back pocket crossing generator, no chained pushes. It checks after actions rather than necessarily each solver tick; several physics steps may occur in one action. This cannot reach F1–F6 in their essential form, and T8's separate 32-seed Jay tests are not proof that the standalone fuzzer covers them.
- Its source identity oracle compares key + source span, existence of body, finite x/y/angle. It does not independently verify mass, velocity, rotational energy, fixture category/mask, complete atom-to-body membership at substep boundaries, no physical penetration, impulse transfer, or local attachment stress law. Both identical broken replays pass I10. Add independent geometric, contact and energy oracles; compare relations, not merely production observers' labels.
- Denied strike only checks before/after key/body/phase projection. It can miss cracks/cuts/bond or pose change with same phase/body, a leaked hole, and a stopped or unstopped striker (F7). Use admissible but just-short budgets, inspect complete state and event batch, positive control proves scarcity was the cause rather than malformed rect metadata.
- Census assumes scene has no joints and only active ids+walls+statics, appropriate for its restricted generator; adding dormancy/hinges/pockets requires a world census from independently enumerated bodies/fixtures/joints, pending room grants and warm/record storage. Counting host's props alone misses retained Planck objects and exceeding capacity on wake (F4).
- Containment campaign uses one prepared shell and independent cargo; its gate tests are good. It cannot observe duplicate cross-shell membership (M11), cycling/nesting or cross-page host promotions. P3 can extend without changing this campaign's invariants.
- The shared same() serializer and tx helpers have the executed false negatives in F11. Replay comparison is useful, not an independent physics oracle; state records should be immutable by-value snapshots. Check NaN/Infinity everywhere and separately assert expected dynamic properties. Compare ownership/pixel projections at every user action and solver tick.
- Layer 2 authority/inventory work tests logical versioned transitions; it cannot observe browser pixel/mask agreement, solver contact effects or actual Store/host cancellation without harness. C1 is explicitly after P2 exit, so proving I2b and byte-identical restore in the browser remains open. Do not relabel the passing Node fuzzer as those obligations.
- Mutation results demonstrate six significant or defensive assertion gaps plus the unilateral mask case; the mutation suite has no completeness claim. It is valuable to require each added regression to kill its associated plant once, with no loosened threshold or skipped seed.

## 8. Recommended sequence for architect

1. **One small fix group: dormancy as an identity-preserving transaction.** F1, F3, F4, add Back pocket/I12/no-pop regression before implementation. Decide capacity-safe waking behavior. Add D10–D13 on top of consistent record/rehydration, not by removing the hinge exclusion alone.
2. **Planes/stone integrity:** F2 and F6 minimal tests. Fix destination occupancy and crossing-time geometry using shared query. F5 fixture penetration regression with T3c chain rule and pre-solve safety; maintain actual contact-based symmetry.
3. **Architect decision on refused sensor physics and load limits:** F7 and heavy prop composition. Specify no double impulse, no reclaim on incidental collision, same impulse and deterministic split admission. Use combined acceptance scene.
4. **Close fixed-timestep and energy regression:** F8 exact remainder and F9 named seed 55. Keep every existing bound; distinguish control work vs energy from nowhere.
5. **Test engineering PRs:** cover surviving mutations plus F11 oracle plants; challenge meaningful negative controls. Keep browser C1 as agreed, after P2 exit, add combined dormant/plane cases and verify exact DOM restore before claiming it.

## 9. Explicit omissions and limitations

- This is substantial executed evidence, **not an exhaustive full mutation campaign for every branch of all 20 law/invariant labels**. The ledger is a representative set of 27 plants (one is a test self-test); all seven reported survivors completed full package suites. Killed mutants usually stop at first assertion in selected package tests; only focal survivors were escalated. I2b/I9 browser-specific enforcement was not mutated. No protocol implementation mutants or independent Layer 2 full suite this turn; I5 observation was host-side. I11 membership was tested in preview Node scope only.
- No Chrome MV3 e2e was run in this audit, no live Wikipedia and no real-browser save-stuck reproduction. The current request was physics-specific; the earlier save finding remains a separate browser regression task. I cannot claim a visual duplicate, visible tunneling on a real article, or exact DOM restore from Node outcomes. WXT builds were not produced; p1 bundle-marker, latency, startup, frame-budget, reference hardware, CI/nightly status were not measured. No PNPM check/verify gate result claimed; no PR opened.
- Seeded tests are bounded small and use synthetic level geometry through existing sim types. The thin-wall pass checks centre crossing, not all possible rotated thin-edge configurations. Mirror pass is isolated linear impulse, not coupled bodies, a mirrored page, or mirrored physics across solver ordering. Equal tick pass checks controller state, not full sim+authority evolution. Existing laws' named tests passed unmodified; not all original tests were independently re-planted.
- Existing D3 aligned stack plus 24 varied stacks passed, but actual solver creation order vs reported topological wake order and stored memory target (64B/atom+32B/body, typed arrays, 24B/hinge) were not measured. Source currently retains Compound objects and warm maps; memory retention is a hypothesis needing a heap/census experiment. L7 local reconciliation is P3, not implemented or assessed as present.
- The newly amended heavy rules were reviewed for composition, not tested as if built. Self-break post-solve already exists for loose compounds; exact equal energy, held-mass movement/load, chain mass and persistence, and hanging wake require implementation tests. No threshold was changed, and I did not decide new contract ambiguities on behalf of the architect.
- The actual probes, including initial exploratory capacity test which had no demand, are included below for provenance. The confirmed heavy capacity test supersedes the earlier exploratory one. Cases are deterministic, not deletion-shrunk globally. Severity, scene generation choices, and suggestions are mine and require architect confirmation.

## Appendix A — replay instructions and actual temporary sim probe source

On a fresh checkout of the pinned commit, save the following code as `packages/sim/test/architect-audit.test.ts` in a disposable copy. Run `pnpm --filter @webwiz/sim exec vitest run test/architect-audit.test.ts --reporter=verbose`. Red results are intentional confirmation of the audit findings, not an instruction to skip gates. Do not commit unchanged; split into small named regression specs with the corresponding fix. This source includes the preliminary small capacity probe that failed to create demand (not counted as a verified refusal). All tests were executed in subsets, some twice. For energy, copy the existing energy.test.ts to a temporary file, and append the small extra-seed test in Appendix B. The probe file is TypeScript as executed by Vitest, not separately typechecked as production code.

```ts
import {it,expect} from "vitest";
import {seededRng} from "@webwiz/protocol";
import {DEFAULT_PROP_PHYSICS as PROPS, DEFAULT_TUNING as T, LETTER_PIECE_PHYSICS as PIECES, DEFAULT_JAY_MATTER as JAY} from "@webwiz/content";
import {createPhysics, createWorld, FIXED_DT, fixedSteps, jayBodyOf, loadOf, step, DEFAULT_DORMANCY, type Command} from "../src/index.js";
import {level} from "./support/movement.js";
const open={admissible:{has:()=>true},budget:{bodies:Infinity,atoms:Infinity}};
const mk=(seed=1,lv=level({width:1200,height:1000}),gravity=T.gravity)=>createPhysics({level:lv,physics:{...PROPS,throwSpin:0},gravityPx:gravity,rng:seededRng(seed),pieces:PIECES,jay:JAY,maxSlopeDeg:T.maxSlopeDeg});
it("audit loop: an integral stall must not mint a tick",()=>{
 const bad=[]; for(let n=6;n<=120;n++){const r=fixedSteps(0,n*FIXED_DT);const next=fixedSteps(r.accumulator,0);if(next.steps)bad.push({n,r,next});}
 console.log("LOOP",JSON.stringify(bad.slice(0,3)), "count",bad.length);expect(bad).toEqual([]);
});
it("audit release into wall must wait in Near",()=>{
 const lv=level({width:1200,height:1000,solids:[{x:500,y:200,w:100,h:300,blockId:0}]});
 const p=mk(1,lv);const id=p.addProp({kind:"word",x:550,y:300,w:20,h:20})!;
 p.throwProp(id,0,0);console.log("WALL RELEASE",p.prop(id),p.planeViolations());expect(p.prop(id).plane).not.toBe("play");
});
it("audit seeded Back crossing at cap: no pocket tunneling",()=>{
 const bad=[];for(let seed=1;seed<=32;seed++){
 const rng=seededRng(seed), y=400,w=4+rng()*8;
 const lv=level({width:1200,height:1000,contentEmPx:10,platforms:[{x0:100,x1:900,y,blockId:0,charStart:0,charEnd:10,kind:"line"}]});
 lv.addHole(1,[{x:450,y:395,w:100,h:20}]);const p=mk(seed,lv);const id=p.addProp({kind:"word",x:500,y:y-1-rng()*3,w,h:w})!;
 p.throwProp(id,0,1400); let maxY=0;for(let i=0;i<20;i++){p.step(open);const q=p.prop(id);maxY=Math.max(maxY,q.y);}
 const q=p.prop(id);if(q.plane!=="back"||maxY>415+1)bad.push({seed,w,maxY,plane:q.plane,x:q.x,y:q.y});
 }console.log("BACK CAP",JSON.stringify(bad.slice(0,4)), "count",bad.length);expect(bad).toEqual([]);
});
it("audit Back dormancy preserves pocket and wake",()=>{
 const lv=level({width:1200,height:1000,platforms:[{x0:100,x1:900,y:400,blockId:0,charStart:0,charEnd:10,kind:"line"}]});
 lv.addHole(1,[{x:450,y:395,w:100,h:20}]);const p=mk(7,lv);
 const id=p.addCompound([{key:"a",x:500,y:200,w:10,h:10}])!;p.strike({from:{x:480,y:200},to:{x:500,y:200},v:{x:1000,y:0},mass:10},open);
 p.placeProp(id,500,360);for(let i=0;i<180;i++)p.step(open);
 console.log("BACK pre",p.prop(id),p.pockets());
 expect(p.prop(id).plane).toBe("back");p.setDormancy(DEFAULT_DORMANCY);for(let i=0;i<100;i++)p.step(open);
 const before=p.prop(id);console.log("BACK dormant",before,p.pockets(),p.dormant());
 expect(before.dormant).toBe(true);
 p.wakeIn({x:480,y:380,w:40,h:100});let max=0;for(let i=0;i<10;i++){p.step(open);max=Math.max(max,Math.hypot(p.prop(id).vx,p.prop(id).vy));}
 console.log("BACK wake",p.prop(id),p.pockets(),max);expect(max).toBeLessThan(.32);
});
it("audit seeded capped prop strikes into thin solid",()=>{
 const failures=[];for(let seed=1;seed<=48;seed++){
 const r=seededRng(seed), w=3+10*r(),wall=1+3*r(),x=500,lv=level({width:1200,height:1000,solids:[{x,y:100,w:wall,h:600,blockId:0}]});
 for(const dir of [1,-1]){const p=mk(seed,lv,0);const start=dir===1?x-w/2-2:x+wall+w/2+2;const id=p.addProp({kind:"word",x:start,y:300,w,h:w})!;p.throwProp(id,dir*1400,0);
 let crossed=false;for(let i=0;i<8;i++){p.step(open);const q=p.prop(id);if(dir===1?q.x>x+wall:q.x<x)crossed=true;}
 if(crossed)failures.push({seed,w,wall,dir,start,end:p.prop(id)});}
 }console.log("THIN WALL",JSON.stringify(failures.slice(0,2)),failures.length);expect(failures).toEqual([]);
});
it("audit hanging word dormancy (amended D10)",()=>{
 const lv=level({width:1200,height:1000,platforms:[{x0:100,x1:900,y:400,blockId:0,charStart:0,charEnd:6,kind:"line"}]});
 const p=mk(1,lv);const id=p.addCompound(Array.from({length:6},(_,i)=>({key:"a"+i,x:305+i*10,y:409,w:10,h:18,group:"w"})))!;
 p.strike({from:{x:375,y:409},to:{x:354,y:409},v:{x:-700,y:0},mass:1},open);console.log("HANG initial",p.hinge(id));expect(p.hinge(id)).not.toBeNull();
 p.setDormancy(DEFAULT_DORMANCY);for(let i=0;i<1800;i++)p.step(open);console.log("HANG end",p.hinge(id),p.prop(id),p.dormant());expect(p.prop(id).sleeping).toBe(true);expect(p.prop(id).dormant).toBe(true);
});
it("audit frame intervals preserve equal-tick command sequence",()=>{
 const results=[];for(const fps of [30,60,144,0]){const world=createWorld(level({width:1200,height:1000}),T,{x:300,y:700}); let acc=0,tick=0,frame=0;
 while(tick<120){const r=fixedSteps(acc,fps?1/fps:frame++%7===0?10*FIXED_DT:FIXED_DT/2);acc=r.accumulator; for(let j=0;j<r.steps&&tick<120;j++,tick++){const cmds:Command[]=tick===0?[{t:"move",x:1}]:tick===20?[{t:"jump",down:true}]:tick===40?[{t:"jump",down:false}]:tick===60?[{t:"move",x:-1}]:[];step(world,cmds,FIXED_DT);}}
 results.push(world.wizard);
 }expect(results.slice(1)).toEqual([results[0],results[0],results[0]]);
});
it("audit I1 a dormant source cannot be admitted again",()=>{
 const p=mk(7); const a={key:"a",x:500,y:200,w:10,h:10,sourceSpan:{block:"b",start:0,end:1}};const id=p.addCompound([a])!;
 p.strike({from:{x:480,y:200},to:{x:500,y:200},v:{x:1000,y:0},mass:10},open);p.placeProp(id,500,900);
 p.setDormancy(DEFAULT_DORMANCY);for(let i=0;i<360;i++)p.step(open);expect(p.prop(id).dormant).toBe(true);
 const dup=p.addCompound([{...a,key:"b"}]);console.log("DUP DORMANT",dup,p.dormant(),p.matterAt("b"));expect(dup).toBeNull();
});
it("audit L8 denied sensor strike resolves solid, not through attached matter",()=>{
 const p=mk(1,level({width:1200,height:1000}),0);const a=p.addCompound([{key:"a",x:500,y:300,w:12,h:40}])!;
 const id=p.addProp({kind:"crate",x:450,y:300,w:12,h:12})!;p.throwProp(id,1400,0);
 let demand=null;for(let i=0;i<8;i++){p.step({admissible:{has:()=>true},budget:{bodies:0,atoms:0,rects:0}});demand=p.takeCapacityDemand()??demand;}
 console.log("DENIED",demand,p.prop(id),p.compounds());expect(demand).not.toBeNull();expect(p.compounds().attached).toContain(a);expect(p.prop(id).x).toBeLessThan(500);
});
it("audit mirror seeded free strikes in isolation",()=>{
 const errors=[];let worst=0;
 for(let seed=1;seed<=64;seed++){const r=seededRng(seed),mass=1+r()*12, speed=200+r()*1200,y=300+(r()-.5)*10;
 const run=(dir:number)=>{const p=mk(seed,level({width:1200,height:1000}),0);const id=p.addProp({kind:"crate",x:600,y:300,w:50,h:20})!;p.placeProp(id,600,300);
 const hit=p.strike({from:{x:600-60*dir,y},to:{x:600,y},v:{x:speed*dir,y:30},mass},open);
 return {hit,q:p.prop(id)};};const a=run(1),b=run(-1);const e=Math.max(Math.abs(a.q.vx+b.q.vx),Math.abs(a.q.vy-b.q.vy));worst=Math.max(worst,e);if(e>1e-8)errors.push({seed,e});
 }console.log("MIRROR",errors.length,worst);expect(errors).toEqual([]);
});
it("audit pushed row against wall checks fixture edges rather than centers",()=>{
 const failures=[];for(let seed=1;seed<=32;seed++){const rng=seededRng(seed),wall=700, w=8+rng()*12,h=12+rng()*8;
 const lv=level({width:1200,height:1000,platforms:[{x0:0,x1:1200,y:500,blockId:0,charStart:0,charEnd:6,kind:"line"}],solids:[{x:wall,y:0,w:20,h:500,blockId:1}]});const p=mk(seed,lv);
 const ids=Array.from({length:4},(_,i)=>{const x=wall-w/2-i*(w+1)-.5;const id=p.addProp({kind:"word",x,y:500-h/2,w,h})!;p.placeProp(id,x,500-h/2);return id;});
 const world=createWorld(lv,T,{x:wall-180,y:500-T.wizardHeight});world.matter=JAY;
 let max=0,first=-1,contact=0;
 for(let i=0;i<180;i++){p.setJay(jayBodyOf(world.wizard));p.bear(loadOf(world,JAY.jayMassKg));p.step(open);world.surfaces=p.surfaces();world.contacts=p.jayContacts();if(world.contacts.length)contact++;step(world,i===0?[{t:"move",x:1}]:[],FIXED_DT);
 for(const id of ids){const q=p.prop(id);if(q.y<500&&q.x<wall){const edge=q.x+(Math.abs(Math.cos(q.angle))*q.w+Math.abs(Math.sin(q.angle))*q.h)/2;const d=edge-wall;if(d>max){max=d;first=i;}}}}
 if(max>1)failures.push({seed,max,first,contact});
 }console.log("ROW EDGE",JSON.stringify(failures.slice(0,5)),failures.length);expect(failures).toEqual([]);
});
it("audit capacity denied actual heavy sensor strike",()=>{
 const p=mk(1,level({width:1200,height:1000}),0);const a=p.addCompound([{key:"a",x:500,y:300,w:12,h:40}])!;
 const id=p.addProp({kind:"crate",x:440,y:300,w:40,h:40})!;p.throwProp(id,1400,0);
 let demand=null;for(let i=0;i<8;i++){p.step({admissible:{has:()=>true},budget:{bodies:0,atoms:0,rects:0},rectsByAtom:new Map([["a",1]])});demand=p.takeCapacityDemand()??demand;}
 console.log("DENIED HEAVY",demand,p.prop(id),p.compounds());expect(demand).not.toBeNull();expect(p.compounds().attached).toContain(a);expect(p.prop(id).x).toBeLessThan(500);
});
it("audit seeded non-hinged stack wake no pop",()=>{
 const bad=[];for(let seed=1;seed<=24;seed++){const r=seededRng(seed),p=mk(seed),n=2+Math.floor(r()*4);const ids=[];
 for(let i=0;i<n;i++){const w=36+r()*12,h=18,x=200+i*65,y=200;const id=p.addCompound([{key:"a"+i,x,y,w,h}])!;p.strike({from:{x:x-40,y},to:{x,y},v:{x:1000,y:0},mass:10},open);p.placeProp(id,600+(r()-.5)*4,1000-h/2-i*h);ids.push(id);}
 for(let i=0;i<300;i++)p.step(open);p.setDormancy(DEFAULT_DORMANCY);for(let i=0;i<100;i++)p.step(open);
 if(p.dormantAtoms()!==n){bad.push({seed,n,reason:"not dormant",count:p.dormantAtoms()});continue;}
 const before=ids.map(id=>p.prop(id));p.wakeIn({x:550,y:850,w:100,h:150});let fastest=0,first=0;
 for(let i=0;i<10;i++){p.step(open);for(let j=0;j<n;j++){const q=p.prop(ids[j]!);fastest=Math.max(fastest,Math.hypot(q.vx,q.vy));if(i===0)first=Math.max(first,Math.hypot(q.x-before[j]!.x,q.y-before[j]!.y));}}
 if(fastest>=.32||first>=.5)bad.push({seed,n,fastest,first});}
 console.log("STACK WAKE",JSON.stringify(bad));expect(bad).toEqual([]);
});
it("audit seeded hinge stops and strength",()=>{
 const bad=[];let reached=0;
 for(let seed=1;seed<=32;seed++){const r=seededRng(seed),dir=seed%2?1:-1;
 const lv=level({width:1200,height:1000,platforms:[{x0:100,x1:900,y:400,blockId:0,charStart:0,charEnd:6,kind:"line"}]});
 const p=mk(seed,lv);const id=p.addCompound(Array.from({length:6},(_,i)=>({key:"a"+i,x:305+i*10,y:409,w:10,h:18,group:"w"})))!;
 p.strike({from:{x:dir===1?375:285,y:409},to:{x:dir===1?354:306,y:409},v:{x:-dir*700,y:0},mass:1},open);
 const h=p.hinge(id)!;expect(h).not.toBeNull();const limit=h.limit!;const t=-dir*(limit-.01-r()*.15);
 p.placeProp(id,h.x+dir*30*Math.cos(t),h.y+dir*30*Math.sin(t),t);let max=0;
 for(let i=0;i<240;i++){p.step(open);const next=p.hinge(id);if(!next)break;max=Math.max(max,Math.abs(p.prop(id).angle-next.angle0));if(next.strength!==h.strength)bad.push({seed,reason:"strength changed"});}
 if(max>limit-.10)reached++;if(max>limit+.05)bad.push({seed,max,limit});}
 console.log("HINGE",JSON.stringify(bad),"reached",reached);expect(bad).toEqual([]);
});
it("audit L3 one split per compound per step across seeded tilted falls",()=>{
 const bad=[];let splitCount=0;
 for(let seed=1;seed<=32;seed++){const rng=seededRng(seed),lv=level({width:1200,height:1000});const p=createPhysics({level:lv,physics:{...PROPS,throwSpin:0},gravityPx:T.gravity,rng:seededRng(seed),pieces:{...PIECES, minAreaPx2:120,weldBreaksTo:undefined}});const keys=Array.from({length:6},(_,i)=>"a"+i);const id=p.addCompound(keys.map((key,i)=>({key,x:330+i*8,y:300,w:8,h:18})))!;
 for(let i=0;i<keys.length;i++)p.strike({from:{x:330+i*8,y:280},to:{x:330+i*8,y:300},v:{x:0,y:100},mass:1},open);
 if(!p.compounds().loose.includes(id)||p.atoms(id).length!==keys.length){bad.push({seed,reason:"setup"});continue;}
 p.placeProp(id,600,900,(rng()-.5)*1.5);p.takeEvents();
 for(let i=0;i<120;i++){p.step(open);const splits=p.takeEvents().filter(e=>e.kind==="split");splitCount+=splits.length;const parents=splits.map(e=>e.from);if(new Set(parents).size!==parents.length)bad.push({seed,i,parents});}}
 console.log("SPLIT",JSON.stringify(bad),"count",splitCount);expect(bad).toEqual([]);expect(splitCount).toBeGreaterThan(0);
});
it("audit dormant wake must reserve bodies",()=>{
 const lv=level({width:1200,height:1000});const p=createPhysics({level:lv,physics:{...PROPS,maxDynamicProps:2},gravityPx:T.gravity,rng:seededRng(1),pieces:PIECES});
 const id=p.addCompound([{key:"a",x:200,y:200,w:10,h:10}])!;p.strike({from:{x:180,y:200},to:{x:200,y:200},v:{x:1000,y:0},mass:10},open);p.placeProp(id,200,900);
 p.setDormancy(DEFAULT_DORMANCY);for(let i=0;i<360;i++)p.step(open);expect(p.prop(id).dormant).toBe(true);
 expect(p.addProp({kind:"word",x:700,y:300,w:20,h:10})).not.toBeNull();expect(p.addProp({kind:"word",x:800,y:300,w:20,h:10})).not.toBeNull();
 p.wakeIn({x:180,y:950,w:50,h:50});console.log("WAKE CAP",p.propCount(),p.dormantAtoms());expect(p.propCount()).toBeLessThanOrEqual(2);
});
it("audit I12 Back wake fixture plane matches record",()=>{
 const lv=level({width:1200,height:1000,platforms:[{x0:100,x1:900,y:400,blockId:0,charStart:0,charEnd:10,kind:"line"}]});
 lv.addHole(1,[{x:450,y:395,w:100,h:20}]);const p=mk(7,lv);const id=p.addCompound([{key:"a",x:500,y:200,w:10,h:10}])!;p.strike({from:{x:480,y:200},to:{x:500,y:200},v:{x:1000,y:0},mass:10},open);p.placeProp(id,500,360);
 for(let i=0;i<180;i++)p.step(open);p.setDormancy(DEFAULT_DORMANCY);for(let i=0;i<100;i++)p.step(open);expect(p.prop(id).dormant).toBe(true);p.wakeIn({x:480,y:380,w:40,h:100});p.step(open);
 console.log("BACK I12",p.planeViolations());expect(p.planeViolations()).toEqual([]);
});
```

## Appendix B — exact extra energy run

Append to a disposable copy of the original energy.test.ts and run by test-name filter.

```ts
it("audit fixed extra kick seeds",()=>{const bad=[];for(const seed of [1,3,4,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,24,25,26,27,28,29,30,31,32,55]){const broken=kickRun(seed);if(broken.length)bad.push({seed,broken});}console.log("EXTRA ENERGY",JSON.stringify(bad));expect(bad).toEqual([]);},120000);
```

Output: `EXTRA ENERGY [{"seed":55,"broken":["step 676: piece 7 at 333 px/s, at most 257"]}]`.

## Appendix C — actual invariant-oracle negative control

Save as a temporary extension test. This deliberately fails if all blind spots remain; its purpose is to reproduce the counterexamples, not to prescribe one monolithic gate.

```ts
import {it,expect} from "vitest";
import {sourceAgreement,epochWitness,restoreDecision,grantLifecycle} from "./support/tx-invariants";
import {same} from "@webwiz/test-fixtures/campaign";
it("audit oracle false negatives",()=>{
 const box={x:0,y:0,w:10,h:10};
 const pub={tx:"publish",via:"grant",outcome:"commit",objs:["a"],epoch:{witness:1,commit:2},sources:[]} as const;
 const checks={
 missingSource:sourceAgreement([pub as any]),
 oldEpoch:epochWitness([pub as any]),
 blockedCapRestore:restoreDecision([{tx:"restore",via:"cap",outcome:"commit",objs:["a"],sources:[],occupancy:{jay:box,spots:[box],held:[box],resting:[box]}}] as any),
 failedRelease:grantLifecycle([{tx:"grant",obj:"a",ownership:3,outcome:"granted",pending:1},{tx:"release",obj:"a",ownership:3,outcome:"failed"}] as any),
 nonfinite:same({vx:NaN},{vx:Infinity}),signedZero:same(-0,0)
 };
 console.log("ORACLE",JSON.stringify(checks));expect(checks).not.toEqual({missingSource:[],oldEpoch:[],blockedCapRestore:[],failedRelease:[],nonfinite:true,signedZero:true});
});
```

Output: `ORACLE {"missingSource":[],"oldEpoch":[],"blockedCapRestore":[],"failedRelease":[],"nonfinite":true,"signedZero":true}`.

**End of audit.** Neither production files nor test files in the GitHub repository were modified.
