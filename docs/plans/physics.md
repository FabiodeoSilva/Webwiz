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
