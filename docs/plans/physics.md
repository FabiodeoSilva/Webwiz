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

## The laws (owner and architect, 2026-12-16, after P1's first build)

P1 (#153) proved feasibility. Before any finer granularity, it must rest on these laws. **P2 doesn't start until P1 meets them.** The goal isn't words falling off the page: it's a small set of physical laws from which bigger interactions emerge.

### L1. One owner per piece of the page

- **One source ledger** for every claim on page text, keyed by normalized source interval (`blockId`, `charStart`, `charEnd`). It's the existing hole and taken-source registry, extended, not a second set. An E-grab and a fracture both reserve through it, **synchronously, in the same step**, before anything asynchronous. Overlapping claims are refused.
- **States:** attached → loose (ephemeral) ↔ held. Separately, an E-grab can promote a piece to a saved item through the Store (H1), as today; the reservation is held until the Store answers and released if it refuses.
- A source interval is never in two states, and never drawn twice.

### L2. Continuity: a piece is never destroyed and rebuilt

- The body that breaks loose **is** the piece from then on: same body, same id, same pose and velocity. Nothing goes through an asynchronous grab-then-throw. Opening the hole (highlight or hole sheet, both synchronous in the game) and drawing our copy happen in the same frame the attachment breaks.
- Only a promotion to a saved item (E, then the Store) is asynchronous, and the piece stays physical and visible while it waits.

### L3. Topology: attachment and cohesion are independent

- **Attachment** joins a piece to the page. **Cohesion** joins pieces to each other. Breaking one never breaks the other.
- **Cohesion is a compound body:** a cohesive group (a word now; a line of letters in P2) is **one rigid body with one fixture per atom**, not a chain of joints. That avoids the solver-order artifacts P1 measured with rigid neighbour welds and keeps cost per group, not per atom.
- **Cohesion breaks by fracture:** after each step, the contact impulses on a compound give a stress at each boundary between adjacent atoms (impulse × lever arm to that boundary, against the boundary's strength). Over strength → split along that boundary into connected components, each a new compound with the exact atoms and the parent's velocity at that point (linear + angular). Deterministic order: highest stress ratio first, then atom order.
- **Attachment** is one breakable weld (or a static flag) per attached atom group, evaluated the same way. A compound whose last attachment breaks becomes loose **whole**: its cohesion is untouched.
- P2 is then only a change of atom size (words → letters), not a new mechanism.

### L4. Impulses follow contact normals

- Every strike is one record: the contact point, the target face's normal, the relative velocity at contact **before** any clamp or snap, and an effective mass.
- Normal impulse = effective mass × the normal component of the closing speed (with restitution). Tangential impulse is capped by friction × normal impulse. Applied at the contact point, so off-centre hits produce torque.
- A sprint across a word isn't a landing on it: only the normal component counts.

### L5. Strikes are occluded

- A kick or thrown piece hits the **first** thing along its path from the hip (or the piece's previous position) to the contact: a solid, a prop or a live piece. Nothing is struck through something else.

### L6. Landings are judged before they resolve

- A landing strike is evaluated **before** the controller snaps the wizard onto the surface. If the attachment breaks, he doesn't land: no landed event, no air-jump refill, no ground contact. The rest of his motion continues against the new geometry, with bounded retries, so he never tunnels through a surface below.
- The 1,100 px/s fall cap stays; the strike uses the closing speed at contact, and the drop height is only a tuning proxy for it.

### L7. Layout epochs

- The epoch rises only on a real layout change: resize, zoom, font load, or a page mutation outside our layers. Our own holes, incremental scanning and scrolling never raise it.
- On a new epoch, attached pieces rebuild from the new geometry. Loose pieces keep their frozen shape. Unheld loose pieces that are far from the wizard heal. Held pieces stay held. Every reference carries its epoch; a stale one does nothing.

### L8. Useful pieces aren't taken away

- A piece never heals while it's held, stood on, touching the wizard or a prop, supporting another piece, or inside the live zone.
- It heals only when all of that has been true for `healAfter` of **simulation** time and it's out of view. Healing restores the source and removes the body in one step.
- Ephemeral pieces can be held and thrown, but not stowed in the bag or carried to another page. Link travel drops them, and they heal.

### Tests for the laws

Named tests, each planted:

1. An E-grab and a kick on the same word in the same step: one owner, no duplicate.
2. A breaking word keeps its body id, pose and velocity across the frame its hole opens.
3. Freeing a two-word compound from the page keeps it one body.
4. A side kick on a word's end spins it.
5. A kick through a solid hits the solid.
6. A hard landing that breaks the support fires no landed event and refills no air jump, and the wizard lands on the line below.
7. A resize heals far, unheld loose pieces and keeps held ones.
8. A piece used as a bridge never heals while stood on.

Also a seeded random run of strikes checking L1 and L3 every step. The frame-budget gate holds.

### Budget ruling

The dynamic-body cap rises to **150**, by P1's measurement: p99 ≤ 5.4 ms with 150 awake, within the 8 ms gate. The live zone's default stays at 60.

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
