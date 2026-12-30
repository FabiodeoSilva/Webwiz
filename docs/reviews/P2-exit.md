# P2 exit review (draft)

**Date:** 2026-12-26, updated 2026-12-30 · **Against:** `docs/plans/P2.md`, exit criteria and step C2 · **Owner decisions:** P2.md, "Owner decisions recorded (2026-12-24)" (#246)

**State: five of seven criteria met; two are waiting on runs.** No criterion is failing. The owner approved the exit ZIP, `webwiz-p2-exit-p1-f532cc8.zip`, on 2026-12-29. It is built from f532cc8, the head of #272 (the lab rooms for P2's exit), on main. Still to come: criterion 6 (three green nightlies, counted from 12-30; 12-30 is green) and criterion 5 (the owner's large-page run on the reference machine).

**The exit commit.** It must be f532cc8 or a later commit with no game-code changes. Two PRs with game code merged after f532cc8: #273 (his head tilt) and #274 (his head near text), both in `packages/render/src/jay/driver.ts`, `packages/sim/src/physics.ts` and `apps/extension/lib/props`. The owner played them in `webwiz-head-fix-2-p1-13a4109.zip`; since then main has changed only in lab tooling (`lib/lab-readings.ts`, #276). So the exit commit will be the final commit on main at exit, and a playtest ZIP from it goes to the owner for a quick look. The same applies if #275 (grab cue step 1) or #271 (still letters near him fall asleep) merges first. Both commits, the approved ZIP's and the exit commit, are recorded here at exit.

| Exit criterion | State | Evidence |
|---|---|---|
| 1. A word sheds real letters under force, no scripted breaks; the laws' tests green | **Met** | `pieces.spec`: a kick breaks the word at the boot and leaves exactly its hole; walking and jumping break nothing. `sim/test/hinges.test.ts`, `letter-groups.test.ts`, the T1–T9 law tests. Letters have been in the player build since B1. |
| 2. No letter in two places (2a model, 2b screen) | **Met for P2** (2b by e2e until C1) | 2a: fuzzer Layers 1–2 and the transaction invariants. 2b: `pieces.spec`, where the hidden text is exactly the loose pieces' characters, one hole per atom; `dormancy.spec`, where every hidden word is drawn exactly once, before and after a wake. C1 (Layer 3) follows the exit, as the owner decided. |
| 3. Dismiss restores the page byte-identical | **Met** | The restore gate; `dormancy.spec` D8 with dormant matter; `strain.spec`; the large-page lane after heavy damage, on all three longest fixtures. |
| 4. A heading too heavy to lift strains | **Met** (in the player build since #247, f0ddbd3) | `e2e/strain.spec.ts` on the Toaster fixture: it strains while E is held, doesn't move, the strain is gone within 300 ms, and the page is restored. A plant (the preview gate put back) is caught. |
| 5. Large pages meet the targets the owner approves | **Pending: the owner's run on the reference machine at the exit commit** | M1 at d1463dd: every target met on all three fixtures. Start-up medians were 186–239 ms, longest gaps at most 83 ms, game and pre-paint p95 at most 2.8 ms. Per the owner, the targets become gates after one more reference run. The confirming run: `pnpm startup:reference` and the large-page targets, by the owner on the reference machine, at the exit commit. |
| 6. Every gate green, no threshold changed | **Pending: one of three (12-30 green)** | Nightlies on main: 12-22 red (fixed by #224), 12-23 and 12-24 green, 12-25 red, 12-26 green (dispatched, run 51878158510 on f0ddbd3, the commit of the earlier candidate ZIP `webwiz-P1-p1-f0ddbd3.zip`). The 12-25 red was one unit test: the jay-look paint pin took 5.07 s under the parallel test run, past Vitest's 5 s default. #248 gave that test its own 30 s timeout; its checks and pinned hash are unchanged. The 12-26 scheduled nightly (run 51959682854, same commit) was red: `consent.spec.ts` read the frame sample before the worker had it, fixed in the test by #260 (with two PR-lane flakes found in a 5× sweep, `docs/reviews/e2e-sweep-2026-12-27.md`). 12-27 had no nightly: on Sundays the weekly cron shared its concurrency group and cancelled it (run 52124082088); #266 gives each schedule its own group. 12-28 green (run 52352254169 on b90ad29, which includes #260). The count of three starts again from 12-28. No gate threshold changed. 12-29 red (run 52556651834 on ab558ba): `playtest.spec` "readings part 4". The lab's readings recorder lost the lowest frame rate when it came before the solver's first report; a lab-tool fix (#276, 2525ade), with a unit test that fails without it. No game code and no threshold changed. #266 (the Sunday nightly's own concurrency group) merged on 12-30 (a601e4b), so 01-03 has a nightly. The count of three starts again from 12-30. **12-30 green** (run 52778666800 on 29f1a9c, night 1 of 3). That commit includes #296, which finished the readings fix: a frame's census now rides on every step, and a frame before the solver reads as no step. "Readings part 4" passed 10 of 10 in this container under load. No game code and no threshold changed. |
| 7. The owner approves the exit ZIP | **Met** (2026-12-29) | `webwiz-p2-exit-p1-f532cc8.zip`, from f532cc8 (f532cc8128490861f5d726bcfd0d21cc192d65b5), built in `apps/extension` with `npx wxt build --mode playtest` and `node scripts/zip-playtest.mjs p2-exit`. Game code changed after it (#273, #274; see "The exit commit" above), so the exit commit is a later one, with its own ZIP for the owner's quick look. Exit commit: to be recorded at exit. |

## What P2 decided

- **Drawn-letter cap.** It is 30 until two `bench:letters` reference runs at #247's commit hold 60 with DOM text. The case for 60:
  - In the two reference runs at d1463dd, preview-dom held 60 in both.
  - The release renderer missed once, at 4.4 ms against the 4 ms target.
  - #247 makes the release build behave like preview-dom: dormancy was the difference.
- **Renderer.** DOM text. The debris canvas, `preview-body` (one element per rigid body) and `preview-bake` (dormant islands in canvas tiles) stay preview only.
  - On the M1, the two variants were no faster than plain DOM.
  - `preview-body` cuts our elements by about a fifth.
- **In every renderer:** no work for matter off screen, and no DOM writes for sleeping bodies.
  - On the US tour this cut style invalidations by about 6×.
  - It removed the large-page long gaps seen on the old code: 117, 183 and 333 ms, down to at most 83 ms.
- **In the player build:** letters, bonds, strain and dormancy (cap 2,000).
- **C1** (browser fuzzer, Layer 3) comes after the exit and stays Codex's.

## Open, for after the exit

- **A pile that never sleeps.** Pieces resting on each other can stay awake for 20 s or more. That costs physics and writes every frame while it lasts. For the architect.
- **The rare long frame** (style and layout of 114–187 ms with no script, seen on the cloud runners) didn't reproduce under a trace, and didn't appear on the M1 at d1463dd. The large-page lane's long-gap table names the step if it comes back.
- **The large-page targets as gates:** branch `p2/large-page-gates` (`gate:large-page`), its PR after the confirming reference run. The nightly part needs a ruling on runner noise first: on hosted runners the same start-up has measured 150–542 ms against the 500 ms target.
- **A local nightly is not a substitute here.** On 12-25 this cloud container ran the nightly steps on main: everything passed except one timing test (`holes-sheet` cost (a), 46.6–54.2 fps against 50). That test fails the same way here on 0c8c9be, whose CI nightly was green, so it's this machine, not a regression. They run on the reference machine before tester builds and in the nightly timing lane, and never fail a PR from a CI runner alone.
