# ADR-029: Jay meets matter through the solver (S3)

**Status:** Proposed · **Date:** 2026-12-22 · **Deciders:** the owner (feel), the architect
**Depends on:** #203 (the Physical Web group), the post-merge split (#207 and the props/physics split)
**Supersedes, when built:** the legacy centre push in `p1`, scripted sensor strikes against Jay, the `preview`-only unified contacts

## Context

Contact between things in the game is decided four ways today:

1. **Jay's controller** (`packages/sim/src/world.ts`) against the level's grid of lines and solids.
2. **Planck**, for props and loose pieces.
3. **Scripted sensor strikes**, when something meets attached words. This path caused the reaction regression (`f4b700d`).
4. **A centre push** between Jay and props in `p1` (`PUSH_SHARE`, `PUSH_MAX_PX_S` in `physics.ts`). Unified contacts exist only in `preview`.

The target is one contact model for every pair of things. Jay can't simply become a dynamic rigid body. The ADR-025 move set depends on things a solver doesn't give: coyote time, ledge grabs, one-way lines, drop-through, wall jumps and air control. Making Jay a kinematic body is the obvious alternative, but a kinematic body has infinite mass. It shoves anything it touches, feels nothing, and carries no weight onto what it stands on. So this ADR sets the contract between the controller and the solver, before any S3 code.

## Decision

**1. The controller keeps authority over Jay's motion.** Movement, the move set, and level lines and solids stay in `world.ts`, unchanged. The solver never moves Jay.

**2. Jay is one kinematic body in Planck.** It is a box matching his feet-sized body, and its velocity each step is the controller's intended displacement divided by `dt`. Jay's body collides with dynamic matter: props, pieces and loose atoms. It does not collide with level geometry, which the controller handles, or with carried props, which are already kinematic.

**3. Each fixed step runs in this order:**

```
controller.intend(input, external, dt)  → intended velocity v
physics.setJay(v)                       → kinematic velocity
physics.step(dt)                        → Planck resolves every pair once
report = physics.jayContacts()          → sorted by matter key
controller.resolve(report)              → support, resistance, being pushed (applies next step)
```

The one-step lag is deliberate and bounded. In any single step, Jay can over-push or over-stand by at most `|v|·dt`. Tests T3 and T4 hold that bound.

**4. The contact report.** For each body touching Jay, the solver reports:

- the matter key
- the contact normal, pointing from the other body into Jay
- the normal impulse
- the relative velocity
- the body's mass
- the body's state: resting, moving, held or attached

The report is pure data, sorted by matter key, so replays stay deterministic.

**5. Support.** A contact supports Jay when all of these hold:

- the normal points up (normal · up ≥ cos 50°: `MAX_SLOPE_DEG`, the controller's own, by the architect's ruling on the build);
- the other body is resting or attached, or its surface comes at Jay slower than `supportSpeed`. That speed is the surface's own velocity at the contact points, along the normal into him, not the body's centre speed and not his own motion. A body he rides as it tips or drops away stays support; one flung up into his feet meets him as a body. (Amended at Checkpoint A, T6: with centre speed, a crate tipping under him lost support, and his kinematic body drove it into the rule under it.)
- the other body isn't held.

The controller then treats the body's top as ground, with the same coyote time and jump rules as a line. Jay's weight (`jayMassKg × g`) goes to his supports as a force at the contact points, split by share of normal impulse. That force is the only load the controller applies. On attached matter it enters the break check through the solver's contact impulse (L4), so a fragile ledge can fail under Jay. No scripted impulse is involved.

*As built (P3 B2, architect on #327):* his weight comes on over 6 steps (`LOAD_RAMP_STEPS`, `sim/src/physics/bodies.ts`) when he steps onto a body, and wakes it while it ramps. On a sleeping loose compound it isn't checked for bending, because the support's push isn't solved there. All at once, ten times a light word's weight sank one end, and the solver popped the other end up.

**6. Resistance.** When a report shows a horizontal contact with body mass `M`, the next step clamps Jay's intended speed into that body:

```
v_push = v_walk × min(1, pushMassKg / M)
```

If `M` is more than `strainFactor × pushMassKg`, the body doesn't move. Jay stops, and the contact raises a `strain` event, which P2 uses for flexing and cracking feedback.

*Amended (architect, 2026-12-30, physics-audit triage ruling 4): a blocked chain.* A row he pushes that is held by stone is met as a body too heavy to move, decided before the solver, in the same step. In the pre-solve, the row is followed from the body he touches, through the bodies it touches onward in his push's direction. If any of them would come within this step's push plus the skin of a Level solid or the page's edge, his push is off for that step's solve. The report marks the contact `blocked`, and he stops and strains. A pushed corner may enter stone by at most Planck's contact skin plus 0.5 px, measured on the turned box (SAT), never on centres.

*Amended (architect, 2026-12-29, owner playtest 12-30):*

- **`M` is the pushed chain, not the touched body.** The chain starts with the body Jay touches. It adds every awake body that a chain member presses on in the push direction: a contact whose normal is within 45° of that direction (|n.x| ≥ |n.y|, same sign). It also adds every body resting on a chain member, since those ride along. The walk follows the report's matter-key order, so it stays deterministic.
- **Blocked chains.** If the chain reaches static matter (attached words, solids, the page's walls), a held body, or more than 32 bodies, `M` is infinite: Jay stops and the contact strains. A pushed row can't be crushed against a wall.
- **Dormant islands** in the chain count with their recorded mass and wake (ADR-030, decision 6).
- **Push persistence.** Once capped, the cap holds for `pushGraceSteps` (6, data in `packages/content`) while Jay keeps walking the same way. It ends early on a turn, a stop, a jump, leaving the ground, or when the gap to the pushed body grows past 4 px (it was kicked or fell away).
- **Gait:** Jay's gait reads a smoothed speed. This is presentation only.
- **Tests:**
  - T3b: a row of light props heavier than 96 kg in total strains.
  - T3c: a row against a wall: Jay stops, strain, and no body goes past the penetration bound.
  - T4b: two light props in a row, 2 × `pushMassKg` in total, move at half speed.
  - T4c: against a 64 kg prop, Jay's vx stays within ±5% of `v_push` after the first contact.
  - T4d: a prop with a word on top moves slower than the prop alone.
  - Planted: `M` from the touched body only fails T4b, T3b and T4d; no persistence fails T4c.

**7. Being pushed.** A dynamic body striking Jay with normal impulse `J` gives him `Δv = J / jayMassKg`, added to the controller's external velocity, which decays through the controller's own friction. Above `hitImpulse`, it raises the M3 hit reaction (knockback). The legacy centre push is removed. Jay landing on a prop now gives the prop his weight (point 5) instead of a speed share.

**8. Attached matter.** Attached words stay sensors for props, as in today's L4 path. Jay's contact with attached matter goes through point 5, so his weight loads ledges. After this ADR is built, no path applies a hand-written impulse to Jay or to a prop.

*Amended (architect, 2026-12-30, physics-audit triage ruling 5): a refused strike.* A thrown prop's sensor strike on an attached word that is refused for want of capacity (L8) gives one solid-contact response. The prop goes back to where its sweep met the word's face, and its closing speed along the face's normal reverses by the strike's restitution. That happens only for a prop coming from outside the face, so it never happens twice. There is no response, and no second impulse, when a real fixture is there (a scanned solid under the word), because the solver has already resolved the contact. The word stays attached, with no crack, cut, or reclaim.

**9. Tuning lives in `packages/content`.** These values are data:

- `jayMassKg`
- `pushMassKg`
- `strainFactor`
- `supportSpeed`
- `hitImpulse`
- the support angle (now 50°, one constant with the controller)

The owner tunes them by playing. Starting values: `jayMassKg` 70, `pushMassKg` 32 (the current full-throw mass), `strainFactor` 3, `supportSpeed` 30 px/s.

**10. Heavy props (architect, 2026-12-29, owner playtest 12-30).** A heavy prop changes how Jay moves, how he throws it, and what it does when it lands. Every number is data in `packages/content`.

- **Carrying.** The controller takes the held mass as an input, so it stays pure.
  - Up to `pushMassKg` (32 kg), nothing changes, so light words feel as now.
  - From there to the 96 kg carry limit, run speed falls linearly to 60% and jump height to 75%. These are floors, so he's never stuck. Putting the prop down (R) restores him at once.
  - The push lean shows the load.
  - His weight on a support (point 5) becomes `jayMassKg` plus the held mass, so a ledge that holds Jay may crack under Jay and the E.
- **Throwing.** The equal-energy rule leaves preview and applies to every prop in `p1`: launch speed × min(1, √(32 kg / mass)). The content name becomes `throwFactor`. Above 32 kg, a heavier prop leaves slower and lands closer, with more momentum. The code moves out of the preview guard, so no `ww-preview-*` marker may remain for it.
- *Ruling on (c), 2026-12-30 (#287's finding):* a prop grabbed with E stays one box, so it doesn't break itself. The owner's ask, that a heavy prop does more when it hits, comes from (b): at equal energy, a heavier prop strikes with more momentum (L4). Letter compounds for grabbed props change the grab path and what a saved prop is, so they wait for P3. The rule below holds as built for loose compounds, such as a word kicked loose. The builder measured that a flat fall of 50 px or more splits STONE built as loose letters at `cohesionSpeed` 450; that goes to the owner's playtest, unchanged.
- **Breaking on impact.** A thrown or falling loose prop takes its own contact load. It splits by L3's existing cohesion rule (`cohesionSpeed` × the lighter part's mass × the lower height), one split per compound per step, at its own boundaries. There is no new threshold and no scripted break.
  - The same impulse acts on both sides (L4, `m_eff`), so a hit on something light or soft breaks little on either.
  - Putting a prop down is a placement, not a fall.
  - L8's counts apply unchanged. A split refused for capacity resolves as solid, and nothing heals to make room.
- **Tests:**
  - A held 96 kg prop slows him to the floors and no lower.
  - A 2 kg word changes nothing.
  - Support load includes the held mass.
  - Throw energy is equal above 32 kg.
  - STONE thrown end-on at a wall splits it, while putting it down and a flat fall from carry height don't.
  - Mirrored throws give mirrored results.
  - The frame budget holds.
  - Planted: dropping the held-mass input fails the first test; equal speed for every mass fails the energy test.
  - If a test needs `cohesionSpeed` changed, report the number instead of changing it: every loose compound uses it.
- **Ruling on breaking (architect, 2026-12-30).** An E-grabbed prop doesn't break itself: it stays one box, thrown or put down. A heavy hit comes from the throw: equal energy above 32 kg gives a heavier prop more momentum, so it breaks more of what it hits. Loose compounds (pieces knocked off by a kick) keep splitting by L3 on impact, as built. The test "STONE thrown end-on at a wall splits it" applies to a STONE knocked loose, not one picked up with E.
- **The lab's Heavy room** (`lib/lab-chambers.ts`) checks it in the player build. ROCK is about 88 kg, just under the 96 kg limit; the pebble is about 2 kg.
  - Carrying ROCK, his top speed and his jump are his own times `carryFactors` for its mass.
  - Thrown at the shelf's words, ROCK frees more page pieces in 2 s than the pebble thrown as hard.
  - Put down, ROCK frees nothing.

## Options considered

| Option | Feel | One contact model | Cost | Verdict |
| --- | --- | --- | --- | --- |
| A. Jay as a dynamic rigid body | Lost: no coyote, ledges or one-way lines without fighting the solver | Yes | High: endless tuning | Rejected |
| B. Jay as a kinematic body, with this contract | Kept: the controller owns motion | Yes | Medium: one report and a clamp | **Chosen** |
| C. Keep the controller and the scripted pushes | Kept | No: four paths remain | Low now, high later | Rejected: the regression shows its cost |

## Tests (named, written before the code)

- **T1** Standing on a resting prop: Jay is supported, and can jump and use coyote time from it.
- **T2** Standing on a fragile attached ledge: Jay's weight breaks it, and he falls in the step after the break, never before (L6).
- **T3** Walking into a prop heavier than `strainFactor × pushMassKg`: Jay stops within one step, the prop moves at most `v·dt`, and `strain` fires once.
- **T4** Pushing a light prop: the prop moves at `v_push`, and Jay doesn't sink into it.
- **T5** A prop thrown at Jay: knockback proportional to `J`; the hit reaction fires above `hitImpulse` and not below.
- **T6** Jay on a prop on a prop: the weight reaches the bottom prop, and nothing pops.
- **T7** Deterministic replay: identical traces over two runs.
- **T9** The lever (owner report, 2026-12-22): a rule resting across a support, with Jay standing near one end, tips toward that end within 0.5 s, and moving to the other end tips it back. Today it doesn't move, because `push()` applies one landing impulse at the prop's centre of mass, which gives no torque, and nothing at all while Jay stands. This test fails before ADR-029 and passes after.
- **T3c** *(2026-12-30, ruling 4)* Four light words against stone (seeds 1 to 32, pushing right, with keys reversed, and pushing left): no corner goes into the stone past the skin plus 0.5 px, and Jay stops and strains. Seed 5 went in 7.15 px before the fix.
- **L8 refused strike** *(2026-12-30, ruling 5)* A sensor hit denied for capacity keeps the word attached, with no crack or cut, and stops the prop at the word's face with one bounce. A paired control with room breaks the word loose.
- **T8** The fuzzer's invariants (I1–I11) hold over seeded sequences that include Jay's contacts.
- **Removed path:** no reference to `PUSH_SHARE` or `PUSH_MAX_PX_S` remains, and the release-marker gate confirms there's no `preview`-only contact path.

## Consequences

**Easier:**

- one contact model
- heavy objects and strain feedback for P2
- ledges that fail under weight
- knockback from thrown matter, for M3

**Harder:**

- a one-step lag that has to be tuned by feel
- one more data contract between the sim's modules

**Revisit:** whether the lag can be felt at 60 Hz on the reference machine. If it can, add a pre-solve sweep for support only.

## Action items

1. [x] The builder implements this after the props/physics split, behind no flag, with T1–T8 first. Built in P2 A2 (`physics/jay.ts`, `meetMatter` in `world.ts`; tests in `packages/sim/test/jay-contract.test.ts`; T2 by the ruling on load capacity). PUSH_SHARE, PUSH_MAX_PX_S and the moving-support path are gone, and `apps/extension/test/adr-029-removed.test.ts` keeps them gone. What the build had to decide is in `docs/plans/physics.md`, "P2 A2, step 2", for the architect to confirm.
2. [x] Build Jay's weight at the contact points (decision 5) first within A2, with T9, so the lever works before the rest of the contract. Built in P2 A2 (`loadOf` in `world.ts`, `bear` in the physics). Until the solver reports Jay's contacts (decision 4), the support is the one the controller found, and the weight is split equally between the two ends of his feet over it; the split by normal impulse comes with the report.
3. [ ] The owner plays and tunes the five values (the support angle is no longer one).
4. [ ] Consolidate into the extension doc at M3's end.
