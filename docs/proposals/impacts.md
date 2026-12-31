# Impacts: anything that moves fast hits what it meets

**Status:** ruled (architect, 2026-12-31, from the owner's requests and the builder's proposals). The laws are in `physics.md` (L5 clarified, L6 amended; #319, #320, and this PR). This page is the whole picture in one place. It was "hard landings"; the owner widened it to every direction.

## What the owner wants

Anything that falls hits as hard as its fall: Jay's feet, Jay's hands on a ledge, a prop, a loose letter, a falling paragraph.
- A small drop does nothing.
- A hard one breaks the word from its sentence.
- A harder one also knocks letters off.
- A very hard one breaks through the line, and the lines below it.
- The hardest one goes **boom**: a shock cracks the words around the impact.

## Why it doesn't happen today

1. **The hit stops growing early.** The strike uses Jay's fall speed, capped at 1,100 px/s, which he reaches after about 160 px. Higher falls hit no harder.
2. **One point is struck.** Only the word at the middle of his feet is judged; its neighbours keep carrying him.
3. **The calibration is the floor.** The landing mass just takes the smallest word at a 270 px drop.

## Any direction (the owner, 2026-12-31)

A hard landing is one case of a wider rule. **Jay strikes what he meets at speed, in any direction:**
- **from above,** with his feet;
- **from the side,** with his leading side;
- **from below,** with his head;
- **diagonally,** on the face he meets first.

The energy comes from his **speed at contact** (a fall, a sprint, a knockback, a launch), not from where he started. Everything below applies to every direction.

**Fast hits are solid moments; movement stays one-way.**
- Below the strike speed, lines stay one-way as today: he jumps up through them and walks off their ends, and nothing breaks. Traversal doesn't change.
- Above it, the face he meets is judged:
  - **It breaks:** he goes on through the hole, slowed by what the bonds took.
  - **It holds:** it is solid for that contact. He stops against it and bounces off, as from a solid (L4).

**The strike speed** is `strikeSpeedMin`, in content: 1.2 × the fastest speed his own controller gives (run, jump, wall jump). Only a hard fall or an outside push exceeds it, never his own moves. For falls, the existing `hardLandingDropPx` equivalent stays.

**What can throw him today:** knockback (M3's bugs) and falls. P3's seesaw (B2) can launch him, and P4's blasts (C1) can throw him. Nothing new is added to throw him; rule 4 below simply covers those.


**1. The energy (L6).** The strike uses Jay's speed toward the face at contact, before his motion cap. For a fall, that speed is √(2·g·fallMultiplier·drop), with the drop measured from where the fall began; that's how a high fall still hits harder than his capped speed shows.
- The strike speed is capped at the speed of a 4,000 px fall (`strikeDropMaxPx`), so energy stays bounded.
- Jay's own motion stays capped at 1,100 px/s: he doesn't fall faster on screen, he just hits harder.
- The energy watcher counts it as Jay's work.

**2. The whole face (L6).** Every word along the face he meets (feet, side or head) takes the hit, along that face's normal (L4),, split by contact width (the same split as his standing load, ADR-029 decision 5). A lone word breaks sooner than one between neighbours.

**3. Through the lines (L6).**
- After a line or a word breaks, what's left of the energy (the impulse minus what the broken bonds took) goes on along his motion to the next line, or the next word sideways,, until a line holds or the energy is spent. That's at most 3 a step, with no tunnelling.
- Letters come off where their L3 bonds take less than their share.
- A break means no landed event and no air-jump refill.

**4. Ledge catches.** A catch is judged the same way, from his hands: the same energy and the same cap, split between the hands' contacts.
- A gentle catch holds.
- A hard one tears the ledge's word loose, and he falls with it.
- He can catch the next ledge down.

**5. Everything else that moves.** Props, loose pieces and P4's falling slabs already strike by their real speed (L4), and they follow the same through-the-lines rule. **Thrown Jay is a projectile:** when a knockback, a launch or a blast sends him into text, he strikes like a thrown prop, with `jayMassKg` and his speed.

**6. The boom: a shock through the weave (L5 clarified).** Above an energy threshold, `craterEnergy`, part of the leftover energy travels through the weave. This holds in every direction.
- **The path:** along the bonds of attached matter, from the impact point to the words bonded to it, and on to theirs.
- **The reach:** the share falls off with each bond step and with distance, inside `craterRadiusPx`, which grows with the energy and is capped.
- **The result:** each word breaks or holds on its own share.
- **Why it's not a strike through something:** L5 covers the path of a blow, not load carried by bonds.
- **What it never does:** cross empty space, reach loose or held pieces, or reach another plane.
- **Energy, not height:** the threshold is set by energy, so it works for any mass. A heavy slab can crater the lines it lands on.

## Guards

- Walking, running into a line's end, ordinary jumps and wall jumps never break anything, because his own moves stay under `strikeSpeedMin`.
- Every landing is atomic: if it can't commit all of its breaks, it commits none. It counts toward the per-step fracture budget and the drawn cap (60 per view).
- Mirrored scenes give mirrored results, in every direction. Static matter alone never breaks.

## Starting values (data in `packages/content`, tuned by playing)

| Value | Start |
| --- | --- |
| `strikeDropMaxPx` | 4,000 px |
| `strikeSpeedMin` | 1.2 × his fastest own move |
| `craterEnergy` | Jay's fall of 1,200 px |
| `craterRadiusPx` | 1 px per 10 px of drop above that, capped at 240 px |

## Tests (sim, tests first, each planted once)

- **Drop ladder:** 200, 400, 1,000 and 2,000 px onto 30 px and 90 px words.
  - The number of lines broken rises with the drop and never falls.
  - 200 px breaks nothing; 2,000 px goes through at least 2 lines.
  - Plant: the capped speed gives the flat table again.
- **Footprint:** a lone word breaks at a drop where the same word between neighbours holds. Plant: striking one point breaks both or neither.
- **Letters:** at the top of the ladder, at least one letter comes off.
- **Side ladder:** Jay at 600, 1,200 and 2,000 px/s sideways into a column of words. The breaks rise with speed, and walking breaks nothing.
- **From below:** a fast upward hit breaks the line above, while an ordinary jump passes through it. A hit that holds stops him and bounces him.
- **Diagonal:** a 45° hit loads the face it meets first, along that face's normal.
- **Ledge:** a gentle catch holds, a hard one tears the word loose, and he can catch the next ledge.
- **Falling bodies:** a heavy prop or slab dropped from high goes through lines by the same rule.
- **Boom:** above the threshold, words within the radius on the next two lines come loose even when not under the impact; below it, none do. The budget holds the crater to the cap.
- **Guards:**
  - A full jump breaks nothing.
  - 40 seeds stay within the energy watcher's bound.
  - The L6 law test is unchanged.
  - The mirror tests pass.

## Order

1. **Rules 1–5, in every direction from the start,** one PR on `group/p3-b`. Falls are its first case.
2. **The owner plays it.**
3. **Rule 6 (the boom),** in every direction, tuned to how it feels. In P4 it gets the cinematics (slow motion, shake, dust).
