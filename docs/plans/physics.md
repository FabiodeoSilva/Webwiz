# Physics plan: weld-and-break (the Physical Web)

**Owner of the plan:** the architect. **Builder:** the Code session. **Date:** 2026-12-16.
**Direction:** the owner wants an advanced physics sim: every visible piece of text is real matter with mass, glued to its neighbours and to the page by bonds that can break. Background and the full design space: `docs/proposals/physical-web.md` (the RFC). That RFC is reference material, not a spec: this plan wins where they differ.
**Creative principles:** protects "everything visible is playable" and "geometry follows rendered appearance" (owner, S1 rounds 1–3); enables "the internet itself is the game world".

## Order

Merge the open M3 PRs (#147–#149) first, if green. Then the three steps below, one PR each, a labelled playtest zip after each. The owner plays each one before the next starts.

## Engine

- **Planck.js**, already in the game. No new engine. No WebAssembly in anything that runs in the page (CLAUDE.md, Stack).
- **Weld-and-break:** bodies are joined by weld joints. Every fixed step, read each joint's reaction force; a weld whose force exceeds its strength breaks. Breaks come from where the force actually goes, never from scripted spots.
- **Mass** = visible ink area × a per-family density (one number per family, in `content`). **Weld strength** scales with the piece's size (tuned in `content`). Big headings are heavy and strong; small text is light and easier to break. Above the carry limit, E refuses with a strain pose.
- **The wizard** stays the kinematic controller. His kick, landings above a tuned speed threshold and thrown props apply real impulses. **Ordinary walking and jumping never break anything** (a named test).
- **The page is never changed:** a piece that leaves the page goes through the existing grab path (same hole, same highlight or hole sheet, same ownership check, same restore).
- **Pieces are ephemeral:** never in the bag, never saved, healed when out of view and untouched for a while, reset on a real layout change (resize, font load), never on scroll.

## Steps

| Step | What | Done when |
|---|---|---|
| **P1. One live paragraph** | Each word in a zone around the wizard becomes a dynamic body (a box from its ink bounds), welded to its neighbours and to a static page anchor. Breaking a page weld extracts the word through the grab path. Kick, hard landings and thrown props are real collisions | Owner plays it. Named tests: an ordinary jump and a walk break nothing; a kick breaks the welds nearest the contact; a broken word leaves exactly its hole; dismiss restores the page. **Report:** how many active bodies hold the frame budget on the longest fixture |
| **P2. Letters** | Words become welded letter bodies (graphemes, via the existing helpers). Letter welds break under force, so tilting, toppling and spilling come out of the physics. Letters stay readable (capped spin) | Owner plays it. Tests: a tilted word sheds letters from its low end with no scripting; no letter is ever in two places; restore is exact |
| **P3. The whole page** | Live physics only near the wizard; settled bodies sleep; far ones return to static geometry. Healing and layout reset as above. Rules and borders become short jointed chains that bend and snap | Owner plays it. Frame budget and restore gates green on the longest fixtures |

## Budgets

- **The dynamic-body budget** (30 today, extension doc 9) may rise to whatever holds the 60 fps frame-budget gate. Measure it in P1 and report it; approved by the architect (2026-12-16). **The frame-budget gate itself is never loosened.**
- Start-up, restore, zero idle cost, bundle size and every other gate stay green.

## Owner defaults (change any by telling the architect)

- Text first; borders and images later.
- Strain recovers quickly; no surprise timers.
- A real layout change resets breakage during the prototype.
- Pieces are never saved.
- X can break link text into inert letters; F still follows links.

## Not in this plan

New keys, new permissions, saved formats, multiplayer, persistent rubble, image and panel fracture (after P3, by owner decision).

## P1 as built (2026-12-16)

- **Where:** `sim/src/physics.ts` (pieces, welds, breaking), `sim/src/impacts.ts` (the kick's and a hard landing's strikes), `content` `PiecePhysics` (every number), `extension/lib/pieces.ts` (the live zone), `extension/lib/props.ts` (a broken word through the grab path). Tests: `sim/test/pieces.test.ts`, `e2e/pieces.spec.ts`.
- **The zone:** the plain words (no links, headings, footnote marks or formulas) on the article's text lines within 260 × 120 px of the wizard's centre, nearest first, at most `maxPieces` (60). Read in the task after the frame, one range per word, about 1 ms on United States; again when he has moved 80 px or a hole opened or closed.
- **Welds:** each word is welded **rigidly** to the page at its centre. Neighbours on a line (a gap of at most 1 em) are bonded by **two stiff springs** across the gap (6 Hz, damping 0.7), not a rigid weld: with rigid neighbour welds the solver splits a blow by the order it visits joints, and the word next to the one kicked broke first. Strength: a page weld holds 10 × its word's weight (torque: that × half its width), a neighbour bond 6 × the lighter word's weight.
- **Release:** a broken word leaves with the velocity its page weld was holding back that step (Box2D's breakable-joint approach), so a kicked word flies off along the kick and a word under a hard landing drops out of its line.
- **Hard landing:** a drop from at least **270 px** (the top of the fall to the feet), not a speed: the controller caps falls at 1100 px/s, and a double jump (about 235 px) already lands at the cap, so speed can't tell them apart. Walks, runs, single and double jumps and a drop of one line strike nothing (the named test).
- **Kick:** X's boot, once per kick at its first active tick, on the nearest live word within 7 px.
- **Thrown props** strike a live word they meet at `propStrikeSpeed` (800 px/s) or more, with their momentum relative to the word. Live words are sensors to props, so slower props pass over them and rest on the lines as before (solid live words caught dropped props and kept them awake, failing the put-down, drop and reactions e2e specs). A prop in the hand never strikes; a gently placed prop breaks nothing.
- **Through the room:** grab → granted (the hole opens) → throw → confirmed (it sets off). At 250 ms latency the word waits on the page meanwhile, out of the zone, so it is never live twice. Before leaving, the grab path's own test must agree it's a liftable word with the same box; otherwise nothing leaves.
- **Healing with many props:** a hole still closes only when nothing is in it (ADR-023), but a broken word resting in another prop's hole heals at once instead of holding it open (`extension/lib/clearance.ts`). One throw often frees 2–3 words, and two of them resting in each other's holes waited for each other forever (a CI failure in `holes.spec.ts`).
- **Ephemeral:** a broken word is never an item, never in the hand's Store record, the bag or a ghost run. At rest it heals as soon as it's out of view, or after `healAfter` like any prop. A rescan (layout change) drops every piece and resets breakage; scrolling doesn't.
- **Not yet:** P1's dynamic props cap (30) still counts broken words; breaking stops while 30 props are on the page.

### Body budget (P1 report)

Frame-budget gate, United States, local Chromium (not the reference machine), zone widened to the whole view for the measurement:

| Live words | Bodies kept | fps | game frame p95 / p99 |
|---|---|---|---|
| 60 (shipping default) | asleep (normal) | 60 | 2.0 / 3.3 ms |
| 60 | all awake (worst case) | 59 | 2.4 / 3.7 ms |
| 150 | all awake | 59–61 | 2.2–3.0 / 3.5–5.4 ms |
| 241 (zone-limited) | asleep | 60 | 2.5 / 3.6 ms |

Every run held the gate's limits (≥ 50 fps, p95 ≤ 5, p99 ≤ 8, ≤ 5 steps). Two of about 15 runs with the widened zone counted one forced layout from game.js (the gate fails on any); neither reproduced in 14 reruns with the stack captured, and none of 7 runs at the shipping zone had one. Before P3 widens the zone, that has to be found. Words at rest sleep, so their cost is near zero until something strikes them. **Proposed budget: 150 live bodies** (headroom at the worst case); P1 ships 60 for the zone it needs.


### P2 playtest implementation note (pending owner approval)

The earlier P1 "as built" room/healing paragraphs describe its original implementation, not the current stacked P1 hardening/impact branches. P2 inherits atomic local source claims and persistent page-local destruction, reset only on the existing exceptional teardown/layout paths.

- The existing 60 attached / 30 loose bodies cap is unchanged. Rank nearby whole-word visual boxes first, then instantiate individual normalized grapheme spans until the attached-body cap. Use the existing node-break rules; measure each unambiguous visible glyph range and approximate ink area with canvas metrics. No pixel reads, DOM rewriting, protocol or normalization version change.
- A glyph range is its identity, not the centre of its collision rectangle. Before promotion, resolve the same anchor/range, check text and geometry, reserve the exact source, then open its highlight/collision cut and transfer the same body. Neighbouring source ranges may overlap visually, but never logically. Never re-weld across missing characters; preserve connected supports across zone movement.
- Trial tuning: within-word bonds hold 8 times the lighter glyph's weight, between words 6; page weld 10. Strike speed applied to a glyph is capped at 1600 px/s per unit mass; detached glyph spin capped at 3 rad/s, including throws and post-step collisions. These values are provisional.
- A slow, suspended detached letter can be grabbed with the existing grab control. Moving its kinematic hand socket loads the surviving joints: no special tear command. Free letters remain pickable and throwable. Detached letter rendering allows visible font overhangs.
- Scope: plain article text only; links, headings, formulae, ambiguous multi-line/multi-node ranges and other structures remain on their current paths. Ordinary intentional whole-word grabs keep their saved inventory behavior; the physical strand is not yet a separate breakable word/line container with loose contents. P2 is a playtest slice, not an exit sign-off; verify real-world tilt/spill feel, shaping/ligatures, and frame/start-up budgets in Chromium. No healing timer or offscreen healing for rubble.


### P3a playtest implementation note (pending owner approval)

- Horizontal rule platforms retain their measured thickness; only unambiguous, solid-colour, straight 1–4 px rules with one exact source element are eligible. Plain uniform HRs and isolated top/bottom borders qualify; merged table edges, complex paint, vertical borders and panels stay intact for the next slice.
- Stable ~24 px partitions across an entire source, not dependent on the wizard's zone. Up to 24 attached strip bodies share the existing 60-piece cap with glyphs; total loose cap remains 30. Mass is painted area; thickness also scales weld strength by its square root. Trial strike transfer 6% for strips, joint strength 7 times the lighter segment's weight scaled by thickness. Small strips bend via existing paired spring joints. A fixed solver test proves that the same hard landing breaks 1 px material more readily than 4 px material.
- Exact strip masks are a proposal/amendment to H2, only through the existing one adopted hole stylesheet: visibility for uniform HRs, only the border side's colour for a side. A single allowlisted declaration per source/side masks original paint; uncut spans are painted into our layer, and each displaced chunk cuts only its own source rule platform. No background-colour eraser, page structure edits, or text ownership change. Opening the same chunk twice fails; layout reset, lost source, sheet loss and dismissal restore it. No additional permission, inventory item or wire schema.
- Follow-up to P1 CI: the ordinary-grab healing test now checks ordinary props separately from persistent material; the no-forced-layout gate is unmodified. Geometry caches are bounded per epoch and the zone read is deferred following a scanner level swap. Actual Chromium frame budget needs CI confirmation; do not treat this as a green P3 exit.
