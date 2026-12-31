# ADR-031: Six planes of existence

**Status:** Accepted by the owner (2026-12-22) · **Deciders:** the owner (the idea and the planes), the architect (the rules)
**Builds on:** ADR-029 (Jay meets matter), L1–L8 (`docs/plans/physics.md`), rule 1
**Replaces, when built:** the "carried" mode's collision exceptions, `leftHands` (a released prop masks Jay out until it's beside him), and every ad-hoc "doesn't touch" rule between Jay's body parts, his held items and matter

## Context

Things that look like they overlap must not always collide. Jay's far arm passes behind his body and his near arm in front of it. What he holds passes in front of text. A prop he lets go starts inside him. Today each of these is handled by its own exception: a mode check, a mask hack or a pre-solve disable. That list grows with every feature, and each new feature has to know about all of it.

The owner's idea is to give the world planes of existence, the way a 2D character is drawn in layers. Things in different planes don't touch because they aren't in the same place, so there's no exception to write. The game stays 2.5D: the planes are flat sheets at fixed depths, with no physics in depth.

## Decision

**1. There are six planes, from the camera back:**

| # | Plane | What lives there | Physical? | Seen as |
| --- | --- | --- | --- | --- |
| 1 | **Screen** | The HUD, hints, the outline, labels, non-physical effects | No | Flat, on top |
| 2 | **Fore** | Matter between Jay and the camera, knocked or launched toward the viewer | Yes, with itself only | Larger (1.08×), soft wide shadow |
| 3 | **Near** | Jay's limbs on the camera side, and whatever his near hand holds | Yes, with itself only | Drawn over his body |
| 4 | **Play** | Jay's torso and head, the page's text and lines, props lying around, loose pieces | Yes: almost all physics | As the page |
| 5 | **Far** | Jay's limbs on the far side, and whatever his far hand holds | Yes, with itself only | Drawn under his body, slightly darker |
| 6 | **Back** | Behind the page: matter that fell through a hole, ghost runs (S12), decor | Matter yes, with itself only; ghosts and decor no | Only through holes, dimmed (70%), smaller (0.94×) |

Near and Far are depth slots, not specific arms. When Jay turns around, the limb on the camera side is the one in Near. A held item is in the near hand unless an animation says otherwise.

**2. Bodies meet only bodies in their own plane; each plane has its own ground (decision 7).** (Amended 2026-12-22 after A6 step 1: a let-go item waiting in Near must not fall through the floor.) In Planck, Fore, Near, Play, Far and Back are collision categories, and each one's mask is itself only. Screen has no bodies, and neither do ghosts or decor. Every simulated body is in exactly one plane at every step. That's invariant **I12**, and the fuzzer checks it.

**3. Changing planes is a transition, with the same atomicity as any other (I4):**

| Transition | From → to | Happens when | If the destination spot is occupied |
| --- | --- | --- | --- |
| Pick up | Play → Near | E lifts something | Never happens: Near is Jay's own space |
| Swap hands or turn | Near ⇄ Far | An animation passes a held item behind him, or he turns | Never happens: both are his own space |
| Let go / throw | Near or Far → Play | The item leaves his hand | The item stays in its plane and moves with its velocity until its spot in Play is clear, then enters. This replaces `leftHands` |
| Strike | Near → Play, then back | A swing or kick meets the page | The limb or weapon enters Play for the strike's steps only, then returns |
| Knocked toward the camera | Play → Fore | A strike or a field launches matter outward (later: spells) | It stays in Play |
| Settle back | Fore → Play | Fore matter comes to rest | Refused until its spot in Play is clear (I6) |
| Fall through | Play → Back | A loose piece falls through a hole it fits | It stays in Play and rests on the hole's edge |
| Return | Back → Play | Restore, dismissal, or a later move (owner decision) | Refused until the spot is clear (I6) |

A transition moves ownership nowhere: the matter key and the ledger stay put, and only the plane changes (I1, I3).

*Amended (architect, 2026-12-30, physics-audit triage rulings 2 and 3):*

- **Fall through is resolved at the moment of crossing.** The step that carries a piece across the line moves it to Back, and the rest of that step's motion happens in Back: whatever of it passes the pocket's floor or walls is taken back, with the speed into them. A throw at the speed cap lands on the pocket floor on its entry tick.
- **A release waits until there's room.** A release into Play inside matter, static (the Level's walls) or dynamic, stays in Near. It is let go at the nearest clear spot, searched along the item's natural path and never into what blocks it *(amended 2026-12-31, #310)*: a drop tries in front of Jay (his facing side), then behind, then down, then up last; a throw tries along the throw (one prop size), then the drop's order. Sideways the search reaches one prop size or past his torso plus 8 px, whichever is larger; up and down, one prop size. The order is fixed and mirrors with his facing. With none, the release is refused: the prop stays in his hand and Jay strains. No teleport, no solver ejection. The game checks before asking the room, and again when the room confirms.

**4. What the planes change:**

- Jay's body becomes parts: torso and head in Play, limbs in Near and Far. ADR-029's kinematic body is the Play part. The limbs are kinematic too, posed by his animation, so they never push his torso.
- `PropMode = "carried"` stops being a collision rule and just means "in Near" (or "in Far"). Its collision checks go.
- `leftHands` is replaced by the "Let go" transition.
- Attached text stays Play matter, standing surfaces the controller reads through the level grid. That isn't changed here.

**5. Seeing the depth.** Each plane must be readable. Everything is drawn in our layers, never on the page (rule 1):

- Jay is drawn Far limbs, then torso, then Near limbs.
- Fore draws over everything except the Screen.
- Back matter is drawn clipped to the open holes, so you see it through the page. It is truly behind the page.

The scales, shadows and dimming are tuning in `packages/content`.

**7. Each plane has its own ground,** derived from the same page scan with no new reads. The sim's level grid is keyed by plane.

| Plane | Ground |
| --- | --- |
| Screen | None |
| Fore, Near, Play, Far | The page's lines (one-way) and solids, minus open holes |
| Back | Pockets: each block's box behind the page. A piece that falls through a hole rests on the bottom of that block's box |

Only dynamic bodies feel ground. Jay's limbs and held items are kinematic and posed, so they never snag on a line. A let-go item waiting in Near or Far stands on the page's ground until its spot in Play is clear. An item let go above Jay's head, where Play is already clear, enters Play at once and lands on him: physical, and noted for the owner's α playtest.

**6. Determinism and cost.** A plane is one number per body. Transitions are checked in matter-key order. Clearing a destination uses the shared geometry query (A3). No plane adds work per frame beyond one category check.

## Options considered

| Option | Exceptions | Readable | Verdict |
| --- | --- | --- | --- |
| A. Keep the exceptions | Grow with every feature | Hidden | Rejected |
| B. Three or five planes | Few, but Jay's own body parts still need exceptions | Yes | Superseded by the owner's six |
| C. Six planes, with Jay's limbs in their own planes | None between planes | Yes, with depth cues | **Chosen** |
| D. Real 3D depth physics | None | Yes | Rejected: cost, and the game is 2.5D |

## Tests

- **PL1** A full carry and walk cycle: zero contacts between Near, Play and Far. His limbs never push his torso.
- **PL2** Letting go inside his body: the item enters Play only once its spot is clear, without penetrating him, the floor or a wall. This replaces the ghost, prop-text and fracture-census cases that `leftHands` covered.
- **PL3** A throw: Near → Play at release, and the item hits text in Play.
- **PL4** A kick: the boot enters Play for the strike's steps, and no Near body stays in Play afterwards.
- **PL5** Turning around with a held item: the item stays in the hand on the camera side, and no contact or pop occurs.
- **PL6** A word falls through a hole it fits: it goes to Back, rests on Back matter, and is drawn only through holes. One too big rests on the hole's edge in Play.
- **PL7** Knocked toward the camera: the piece passes in front of Jay without touching him, and settles back into Play only where its spot is clear.
- **PL8** Dismissing with matter in Back or Fore restores the page byte-identical (I9).
- **PL2** *(2026-12-30)* A release into a Play wall waits in Near: let go at the nearest clear spot along the throw, or refused and kept in hand.
- **PL2** *(2026-12-31)* A drop under a picture lands in front of him; facing left mirrors it; past his torso plus 8 px when that is more than one prop size; walled in on both sides and under a picture, with a floor below, it is refused and stays in hand.
- **PL6** *(2026-12-30)* A one-line pocket catches a capped fall on its entry tick (seeds 1 to 32): in Back, never past the floor by more than the contact skin.
- **PL9** I12: every simulated body is in exactly one plane after every fuzzer step.
- **Removed:** no reference to `leftHands` remains, and no collision check reads `mode === "carried"`.

## Consequences

**Easier:**

- each feature picks a plane instead of adding an exception
- Jay's body reads correctly in 2.5D
- holes become places to go
- ghosts have a home
- M4's open web inherits the same rules

**Harder:**

- a field on every body
- Jay becomes a few parts instead of one box
- transitions are written as transactions
- the depth cues have to be tuned

**Owner decisions, later:**

- whether Jay can drop into Back himself, which would make it a playable level under the page;
- what launches matter into Fore besides strikes (spells, explosions).

## Action items

1. [ ] P2 plan step A6, in group A, before checkpoint A: planes, Jay's parts and the transitions, with PL1–PL9 first.
2. [ ] Fuzzer: add I12.
3. [ ] Consolidate into the extension doc at M3's end.
