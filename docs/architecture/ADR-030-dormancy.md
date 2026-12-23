# ADR-030: Dormancy, damage that persists without bodies

**Status:** Proposed · **Date:** 2026-12-22 · **Deciders:** the architect; the owner sets the dormant cap
**Depends on:** #203; the shared geometry query (index per epoch, hole overlay, broadphase); ADR-028 (pooled drawing)

## Context

Loose matter costs one Planck body per compound, and the body cap is 150 (live zone 60). At the cap, L8 reclaims pieces, and a strike that triggers reclamation lands as solid. The player feels both. The reviewer and the owner want damage to persist as part of a physical world. The fuzzer review added three conditions:

- dormancy must keep identity, motion state and support relations;
- it must not grow memory without bound;
- waking must not pop stacks.

Dormancy separates **damage**, in the matter graph and kept for the whole visit, from **active physics**: Planck bodies, only where something can happen.

## Decision

**1. States.**

```
attached → active → asleep → dormant ⇄ (woken) active → … → restored (boundary or capacity)
```

Only the body changes; the matter graph and the source ledger don't (I1, I3). Going dormant is a body deallocation, not a transfer of ownership, so it needs no authority request.

**2. Only whole islands of sleeping bodies go dormant.** An island is the set of bodies Planck puts to sleep together. It goes dormant when all of these hold:

- every body in it has slept for at least `dormantAfterMs` (1,000 ms);
- none is held or touching Jay;
- none supports a body outside the island;
- the island is outside the active region (the live zone plus `wakeMarginPx`), or the body cap is under pressure.

Because sleeping bodies have zero velocity, no motion is lost.

**3. The dormant record, one per island.** It holds:

- for each atom: its matter key, material id, and bond and attachment state;
- for each body: its pose (x, y, angle) and the matter keys of its atoms;
- the support relations: which matter key rests on which, keyed by matter, never by body id;
- the island's bounding box.

Target size: ≤ 64 bytes per atom plus 32 per body, in typed arrays with no per-atom objects.

**4. Drawing.** Dormant matter stays visible, through the pooled renderer (ADR-028) as a static cached layer. It counts against drawn-atom and element budgets as drawn matter does, and doesn't count against bodies.

**5. Caps.** Bodies (150) count active matter only. A new **dormant-atom cap** bounds memory: 2,000 atoms, about 160 KB at the size target (the owner's decision, 2026-12-23). At either cap, L8 reclamation takes dormant islands first:

1. oldest
2. farthest from Jay
3. never one that supports active matter or the player's held item

**6. Waking.** An island wakes when any of these happens:

- Jay's box, or an awake body's box plus `wakeMarginPx`, overlaps the island's box (checked through the shared geometry query's overlay);
- the player strikes or grabs into it (a strike's freed pieces are awake bodies, so the first rule wakes their neighbours; a grab of attached text calls `wakeIn` on the taken words plus `wakeMarginPx`);
- a layout change touches the source region of any of its atoms (L7 reconciliation).

The whole island wakes, bottom-up in support order. Bodies are rebuilt at the recorded poses with zero velocity, and every touching pair starts with zero penetration. Each body is created only after the bodies it rests on exist, so stacks don't pop.

**7. Restoration is unchanged.** Dismissing, leaving the page and an incompatible layout restore dormant matter exactly as they restore active matter. The no-trap invariant (I6) is checked against the island's box.

**8. Determinism.** Dormancy and waking decisions depend only on sim state and the epoch's geometry. Islands are ordered by their lowest matter key.

## Options considered

| Option | Damage persists | Memory | Waking | Verdict |
| --- | --- | --- | --- | --- |
| A. Raise the body cap | Until the new cap | Planck bodies (heavy) | None needed | Rejected: frame cost grows with damage |
| B. Freeze loose matter back into the page as static geometry | Yes | Small | Hard: identity is lost | Rejected: breaks I3 |
| C. Dormant islands with records and pooled drawing | Yes, up to the dormant cap | Bounded, compact | Bottom-up, from the record | **Chosen** |

## Tests

- **D1** A pile of 40 words goes dormant: bodies drop to 0, the drawn atoms are unchanged, and the ledger is identical before and after.
- **D2** Waking by touch: Jay walks into a dormant pile, it wakes before contact, and no body moves more than 0.5 px in the first awake step.
- **D3** A stack of 5 compounds wakes bottom-up with no pop: the maximum speed in the first 10 steps stays below the sleep threshold.
- **D4** An island that supports active matter never goes dormant, and is never reclaimed while it does.
- **D5** At the dormant cap, reclamation takes the oldest and farthest dormant island first; I6 and I7 hold.
- **D6** Memory: 2,000 dormant atoms stay within the size target, measured by the resource census.
- **D7** Layout change: dormant matter whose source changed is reconciled under L7, with no stale geometry (I8).
- **D8** Dismissing with dormant matter leaves the page byte-identical (I9, browser).
- **D9** The fuzzer covers dormancy and waking in Layers 1 and 3.

## Consequences

**Easier:** damage piles up without a frame cost, the body cap stops being felt, and the strike that triggers reclamation becomes rare.

**Harder:** one more state per island, the records, and waking order.

**Revisit:** the dormant cap after the playtest, and whether dormant matter outside the viewport needs drawing at all.

## Action items

1. [ ] After ADR-029 and the shared geometry query land.
2. [x] The owner sets the dormant-atom cap: 2,000 (2026-12-23).
3. [ ] Consolidate into the extension doc at M3's end.
