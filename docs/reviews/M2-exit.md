# M2 exit review

**Date:** 2026-12-11 · **Against:** extension doc, Section 16 (M2 row: delivers and exit criteria) · **Plan:** `docs/plans/M2.md`, step X (group 4)

**Both exit criteria are met in code and tests: items cross 10 articles with no loss or duplication at 0 and 250 ms, and the safety tests are green.** All six deliverables are built. One part of a deliverable is held for the owner: pronunciation buttons (Phonos) stay denied. The group 4 checkpoint and CI on the group PR into `main` are the "every gate green" evidence; their figures are in that PR, as for groups 1 to 3.

| Exit criterion | State |
|---|---|
| 1. Carry an item through 10 articles with no loss or duplication, also under 250 ms injected latency | **Met** |
| 2. Safety tests green | **Met** |

| Deliverable | State |
|---|---|
| Store with `inventory` in `local` storage (items survive closing the browser) | Built (S1; S3 adds where items live) |
| Inventory UI | Built (S2: the bag, I) |
| The other allowlisted page actions (local toggles, audio) with safety tests | Built (A1, A2). Pronunciation buttons (Phonos) stay denied: open for the owner |
| Back/forward cache handling (pause instead of teardown) | Built (N1) |
| Update handling | Built (N2) |
| The "only badges carry over" notice | Built (N3) |

Also in M2, from the plan: one game across tabs, with the "bring him here" card (N3), and ghost anchors outside the article (G1, ADR-024 amendment 1).

## 1. Ten articles, no loss, no duplication (met)

`e2e/m2-exit.spec.ts` is the exit run. It walks Toaster, Kettle, Coffeemaker, Blender, Juicer, Food processor, Deep fryer, Bread machine, Waffle iron and Rice cooker by their links (F on a link), in the `e2e` project (0 ms) and the latency core (250 ms):

- On Toaster, one heading goes into the bag and a second is carried.
- At every article, the Store holds exactly those two items, each once: one in hand, one in the bag, nothing resting. The page shows the held one carried in by the link, with no home there, and not the bagged one.
- On the sixth article the two swap (I stows the carried one, the bag gives the other), and the walk ends holding the first.
- At the tenth, the bag shows both, once each.

A planted fault (stowing drops the hand when the bag isn't empty) fails it at the swap. The other 10-article run, `e2e/items-live.spec.ts` (M2 S3), puts an item down on the fifth article and finds it in the bag after leaving, also at both latencies. Around them: the bag across a browser restart (`bag.spec`), Back and Forward (`back-forward.spec`), an extension reload (`update.spec`) and two tabs (`where.spec`), all in the latency core.

## 2. Safety tests (met)

The page-action gate (`packages/adapters/test/pageActions.test.ts`) runs every element of the controls page through the allowlist. It allows only the listed kinds and gives each blocked one its reason. M2 added two rows:

- **Toggles (A1):** allowed only inside the article and only under a collapsible. A toggle is denied in a form, an editable area or an edit section, or when it wraps a link out of the page or any blocked element.
- **Audio (A2):** allowed only for players inside the article. Video, players in forms or editable areas, and pronunciation links to another host are denied.

Every rule was checked by planting its violation (group 3 PRs #111 and #112). The restore gate covers both actions: after toggles are pressed twice or audio is played and paused, the page serializes as it was.

## Open for the owner

1. **Pronunciation buttons (Phonos):** denied, since without its page script one is a link to a sound file on another host. Leave denied, or design a safe path.
2. **Live markup:** the toggle E2E uses a stand-in for MediaWiki's collapsible script, and the audio player's live behavior wasn't checked. A playtest on a live article would confirm both.
3. **Echoes at narrow widths:** at 768 px Vector 2022 hides the sidebar, so an echo's positions there place nothing and it holds (G1). An echo started before the rest of the page is scanned also holds over the parts not yet scanned.
4. **Next:** track B starts with B0 (ADR-025, the move set and its keys: the architect writes it, the owner picks the keys).
