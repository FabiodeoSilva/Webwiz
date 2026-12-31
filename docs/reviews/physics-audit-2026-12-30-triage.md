# Triage: adversarial physics audit of 2026-12-30 (architect)

The audit is `physics-audit-2026-12-30.md`, by the outside reviewer at `a3d7bd2`. I re-ran its probe file (Appendix A) on `main` at `a3d7bd2`. F1–F8 and F12 fail as reported, and the controls pass: thin wall, mirror, equal-tick trace, plain stack wake, hinge stops, one split per step. The code fails where features meet, which is what the separate tests don't cover. Browser reachability is unverified, but F2 (a fast word thrown into a one-line hole falls to the page bottom) is probably visible in play.

## Rulings

1. **Dormancy keeps identity (F1, F3, F4).**
   - A dormant island still owns its matter: admission checks active and dormant together (I1).
   - Its pockets and plane are part of the record and are rebuilt before its fixtures, so it wakes in the same plane on the same pocket floor.
   - **Waking never exceeds the body cap,** and never wakes part of an island. If the whole island doesn't fit, it stays dormant, and its recorded boxes act as static solid ground until there is room, the same rule as unmeasured matter (P3 A1 ruling 1). These are counted in the debug status, and nothing is reclaimed to make room.
2. **Crossing into Back is resolved at the moment of crossing (F2).** The body moves to its new plane at the time it crosses, and the rest of the step's motion is solved inside that plane, so a capped throw lands on the pocket floor.
3. **A release waits until there's room (F6).**
   - *Amended (2026-12-31, #310 question):* the search follows the item's natural path, never into what's blocking it.
     - **A drop** searches in front of Jay (his facing side), then behind, then down, then up last.
     - **A throw** searches along the throw, then in the drop order.
     - **Reach:** sideways it reaches one prop size, or past Jay's torso plus 8 px, whichever is larger.
     - **Determinism:** the order is fixed and mirrors with his facing.
     - A release is refused only when every candidate is blocked.
   - A release into Play inside static or dynamic matter stays in Near.
   - It goes to the nearest clear spot within one prop size along the throw direction, then upward.
   - If there's none, the release is refused: the prop stays in hand, and Jay strains.
   - There's no teleport and no ejection by the solver.
4. **A blocked chain stops Jay in the same step (F5).** This tightens ADR-029 point 6. When the pushed chain reaches static matter, Jay's push into it is zeroed in that step's pre-solve, not one step later. The bound is explicit: a corner may enter static matter by no more than the solver's contact skin plus 0.5 px, measured by SAT on the real shapes.
5. **A refused strike is still a solid hit (F7).** L8's "resolves as solid" covers thrown props as well as Jay. A strike refused for capacity on an attached sensor gives the striker one solid-contact response. There's no topology change and no reclamation, and when a real fixture has already resolved the hit, no second impulse is added.
6. **Heavy props (§6 of the audit):**
   - Equal energy means translational energy; spin keeps its own bound. As built in #287, the jump scales its height, not its speed.
   - A ledge judges cracking on the full load: Jay plus what he holds, times g. The solver's force stays clamped for stability, and the load counts once.
   - Grabbed props stay one box (ADR-029 point 10, as ruled).
7. **The fixed step (F8):** fixed by R4 (#294); the audit's case joins its tests.
8. **Energy seed 55 (F9)** stays a known gap. It gets fixed with a local energy oracle (energy per group, with Jay's work counted), not by retuning. Seed 55 joins the suite with the fix.
9. **Test gaps (F10, F11, §7)** go to Codex, which owns test code only:
   - the three surviving extension mutants;
   - the oracle blind spots;
   - `same()`'s handling of NaN, Infinity and −0;
   - an exact census of fixtures, joints and pockets once dormancy and hinges are in the fuzzer.
10. **Hanging words (F12)** are built in #280. The audit's D10 scene and mutant M16 join its tests. #280 builds on ruling 1, so its record also keeps the plane and the pocket.

## Order

Group **Q** (physics integrity) follows group R and the exit ZIP. It runs before the held drafts (#280, #283, #287) merge and before P3. Each finding's probe becomes a named regression that fails first, then its fix, planted once.
- Q1: rulings 1, 2 and 3.
- Q2: rulings 4 and 5, which #283's push chain sits on.
- Q3: the audit's combined scene (§6.4), once #283 and #287 are in.

P2's exit isn't held for Q. P2 exits on its criteria, and Q is the first work after it.
