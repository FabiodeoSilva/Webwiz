# Hard landings: everything that falls hits by its fall

**Status:** ruled (architect, 2026-12-31, from the owner's request and the builder's proposal). The laws are in `physics.md` (L5 clarified, L6 amended; #319, #320). This page is the whole picture in one place.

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

## The rules

**1. The fall's energy (L6).** The strike uses √(2·g·fallMultiplier·drop), with the drop measured from where the fall began.
- The drop is capped at `strikeDropMaxPx` (4,000 px), so energy stays bounded.
- Jay's own motion stays capped at 1,100 px/s: he doesn't fall faster on screen, he just hits harder.
- The energy watcher counts it as Jay's work.

**2. The whole footprint (L6).** Every word under his feet takes the hit, split by contact width (the same split as his standing load, ADR-029 decision 5). A lone word breaks sooner than one between neighbours.

**3. Through the lines (L6).**
- After a line breaks, what's left of the energy (the impulse minus what the broken bonds took) goes to the next line, until a line holds or the energy is spent. That's at most 3 lines a step, with no tunnelling.
- Letters come off where their L3 bonds take less than their share.
- A break means no landed event and no air-jump refill.

**4. Ledge catches.** A catch is judged the same way, from his hands: the same energy and the same cap, split between the hands' contacts.
- A gentle catch holds.
- A hard one tears the ledge's word loose, and he falls with it.
- He can catch the next ledge down.

**5. Everything else that falls.** Props, loose pieces and P4's falling slabs already strike by their real speed (L4). They follow the same through-the-lines rule.

**6. The boom: a shock through the weave (L5 clarified).** Above an energy threshold, `craterEnergy`, part of the leftover energy travels through the weave.
- **The path:** along the bonds of attached matter, from the impact point to the words bonded to it, and on to theirs.
- **The reach:** the share falls off with each bond step and with distance, inside `craterRadiusPx`, which grows with the energy and is capped.
- **The result:** each word breaks or holds on its own share.
- **Why it's not a strike through something:** L5 covers the path of a blow, not load carried by bonds.
- **What it never does:** cross empty space, reach loose or held pieces, or reach another plane.
- **Energy, not height:** the threshold is set by energy, so it works for any mass. A heavy slab can crater the lines it lands on.

## Guards

- Walking and ordinary jumps never break anything. A jump's own fall stays under `hardLandingDropPx`.
- Every landing is atomic: if it can't commit all of its breaks, it commits none. It counts toward the per-step fracture budget and the drawn cap (60 per view).
- Mirrored scenes give mirrored results.

## Starting values (data in `packages/content`, tuned by playing)

| Value | Start |
| --- | --- |
| `strikeDropMaxPx` | 4,000 px |
| `craterEnergy` | Jay's fall of 1,200 px |
| `craterRadiusPx` | 1 px per 10 px of drop above that, capped at 240 px |

## Tests (sim, tests first, each planted once)

- **Drop ladder:** 200, 400, 1,000 and 2,000 px onto 30 px and 90 px words.
  - The number of lines broken rises with the drop and never falls.
  - 200 px breaks nothing; 2,000 px goes through at least 2 lines.
  - Plant: the capped speed gives the flat table again.
- **Footprint:** a lone word breaks at a drop where the same word between neighbours holds. Plant: striking one point breaks both or neither.
- **Letters:** at the top of the ladder, at least one letter comes off.
- **Ledge:** a gentle catch holds, a hard one tears the word loose, and he can catch the next ledge.
- **Falling bodies:** a heavy prop or slab dropped from high goes through lines by the same rule.
- **Boom:** above the threshold, words within the radius on the next two lines come loose even when not under the impact; below it, none do. The budget holds the crater to the cap.
- **Guards:**
  - A full jump breaks nothing.
  - 40 seeds stay within the energy watcher's bound.
  - The L6 law test is unchanged.
  - The mirror tests pass.

## Order

1. **Rules 1–5,** one PR on `group/p3-b`.
2. **The owner plays it.**
3. **Rule 6 (the boom),** tuned to how it feels. In P4 it gets the cinematics (slow motion, shake, dust).
