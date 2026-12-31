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
- On a new epoch, attached pieces rebuild from the new geometry. Loose pieces keep their frozen shape. Every loose piece nobody holds heals, near the wizard or far (the owner's ruling, 2026-12-17). Held pieces stay held. Every reference carries its epoch; a stale one does nothing.

### L8. Useful pieces aren't taken away

*Owner's ruling, 2026-12-17, replacing the `healAfter` timer:*

- Pieces never heal while the player is on the page.
- Only when an otherwise admissible wizard strike is refused for lack of capacity can debris heal to make room: the oldest eligible cohort, the farthest from the wizard among equals. No idle-step healing at the cap. Eligible means all five: physically resting and asleep (not held, flying or in a grab awaiting its answer); holding nothing up (not stood on, and nothing rests on it in the engine's contact graph); not touching the wizard; its destination clear (`holes.blocked` for every atom's hole, against the wizard and every other prop's fixture bounds); every atom's source current. The whole compound and every compound sharing its source mask heal together or none of them do. Plan enough eligible cohorts to cover the body, drawn-atom and pooled-rectangle shortfall before changing anything. With insufficient eligible capacity, nothing heals. The refused strike resolves as solid; the next strike uses the refreshed geometry. Incidental physics contacts do not reclaim debris. Healing restores the source and removes the body in one step.
- Dismissing, leaving the page and a real layout change (L7) restore everything.
- Ephemeral pieces can be held and thrown, but not stowed in the bag or carried to another page. Link travel drops them, and they heal.

*As amended (integrity amendment, built in the `physical-web` group, PR #203):*

- **A prop under debris (architect's ruling 5 on #203):** a prop that debris rests on (the engine's contact graph) stays until the obstruction clears, then heals home per ADR-023. Debris is never reclaimed to clear a prop's way: reclamation answers capacity only. Dismissing and navigation restore everything. Test: `e2e/grab.spec.ts`, "a prop with debris resting on it" (planted: dropping the support check heals the prop from under the debris).
- **The sim split (first step after #203, architect's ruling 1):** `packages/sim/src/physics.ts` reads the build's `__PHYSICS_PREVIEW__` (a compile-time constant, not a clock or randomness, so rule 3 holds) as `PREVIEW`, true when undefined so `sim`'s own tests and the tools run every path. Each path p1 never reaches is guarded: shells and cargo (containment), support networks, shatter and release fracture, authored-bond graphs, fixture geometry. Each guarded path notes a `ww-preview-sim-<kind>` marker, so the "No physics preview in production" gate fails a release that still carries one (planted: unguarding shatter fails it). Release `game.js`: 213,076 → 209,348 B gzipped (main: 196,340; +6.6%). What remains is the core P1 path: progressive fracture, the matter graph's bond resolution, compounds, holes and the layout lane.
- **Capacity is three counts, not one:** loose bodies (at most 30, inside the 150 dynamic-body cap), drawn atoms (30, pending ordinary props included) and pooled source rectangles (120, provisional: `MAX_POOLED_HOLE_RECTS`). A strike is refused for capacity when any of them would overflow; the shortfall to cover is the largest of the three.
- **Reclaiming doesn't replay the refused strike.** It resolves as solid; the player's next strike sees the refreshed geometry.
- **Shared masks count once:** cohorts sharing an image or paint mask restore together, and the rectangles they give back are counted once per mask, never once per atom.
- **A grab takes a slot too:** a new ordinary grab can't exceed the body or drawn-atom budget (it reserves one slot for the neighbour it may break off); re-grabbing a piece that is already loose needs none.
- Unchanged: no timer, no idle healing at the cap, incidental contacts never reclaim, and leaving, dismissing or a real layout change (L7) restore everything.

### Tests for the laws

Named tests, each planted:

1. An E-grab and a kick on the same word in the same step: one owner, no duplicate.
2. A breaking word keeps its body id, pose and velocity across the frame its hole opens.
3. Freeing a two-word compound from the page keeps it one body.
4. A side kick on a word's end spins it.
5. A kick through a solid hits the solid.
6. A hard landing that breaks the support fires no landed event and refills no air jump, and the wizard lands on the line below.
7. A resize heals every unheld loose piece and keeps held ones.
8. A piece used as a bridge never heals: not stood on, not left alone, not at the cap while he stands on it. When he leaves it, it still persists until a new admissible, capacity-blocked strike actually needs room.

Also a seeded random run of strikes checking L1 and L3 every step. The frame-budget gate holds.

**P2 is planned in `docs/plans/P2.md` (2026-12-22), which supersedes the P2 row above.**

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

## P1 as built (2026-12-16, under the laws)

The first build (rigid page welds and neighbour springs) is replaced by the laws L1–L8 above.

- **Where:** `sim/src/physics.ts` (compound bodies, strikes, fracture), `sim/src/impacts.ts` (the kick's strike record and the landing judge), `sim/src/world.ts` (`World.judge`), `content` `PiecePhysics` (every number), `extension/lib/ledger.ts` (L1), `extension/lib/piece-heal.ts` (L7, L8), `extension/lib/pieces.ts` (the live zone), `extension/lib/props.ts` (holes and pieces in the game). Tests: `sim/test/pieces.test.ts` (named tests 2–6, the seeded run), `extension/test/pieces-laws.test.ts` (named tests 1, 7, 8), `e2e/pieces.spec.ts`.
- **The zone:** the plain words (no links, headings, footnote marks or formulas, none split over two lines) on the article's text lines within 260 × 120 px of the wizard's centre, at most `maxPieces` (60) words. Read in the task after the frame, about 1 ms on United States; again when he has moved 80 px or a hole opened or closed. Each read rebuilds the attached compounds: one per run of words on a line whose gaps are at most 1 em, not where a boundary was cut.
- **L1, the ledger:** every claim on the page's text is a character interval of a block. A grab claims its word before the prop exists, and the word's atom leaves its compound in the same call; a word that comes loose is claimed for its body in the step it breaks. An overlapping claim is refused, so an E-grab and a kick on the same word in the same step leave one owner (named test 1, both orders).
- **L2, continuity:** a compound whose attachments all break becomes dynamic in place: the same body, id, pose and velocity. Its holes open in the same step, without a layout read (`openText`), and the game draws each word on its body.
- **L3, compounds:** one fixture per word, recentred so the body's centre is its box's centre. Each word is attached on its own: it holds a blow up to `attachSpeed` (900 px/s) × its mass (with a floor at `minAreaPx2`). Cohesion is the moment a boundary between two words can carry: `cohesionSpeed` (450 px/s) × the lighter word's mass × the lower height. A loose compound splits at the boundary whose moment, from the strike or contact loads, is over its strength, one split per compound per step; the left part keeps the id.
- **L4, strikes:** a strike is a record (a path, the striker's velocity and mass, its half-size). Its impulse is `m_eff·(1 + e)·v_n` along the contact normal, with friction capped at μ, applied at the contact point, so a blow on a word's end spins it.
- **The kick:** once per kick at its first active tick, X's boot swept from the front of his body to 12 px beyond it. The boot is 20 px tall, centred 5 px above the floor (the melee's tolerance): on real pages the boot's point sits in the 9 px gap between lines, so a point would strike nothing. It reaches the word at his shin and the top of the word just ahead of his feet.
- **L5, occlusion:** the path is cast against solids, props and words; the first hit takes the strike.
- **L6, landings:** a landing is judged before it resolves. The judge strikes the line under his feet with a landing's mass (what takes the smallest word at a 270 px drop); if words come loose, their holes open, his speed drops by what they took, and he keeps falling (no landed event, no air-jump refill), at most 3 times a step.
- **Ledge catches (architect, ruling 1 on P1 under the laws):** a hard catch is judged like a landing, at the 8 px under the hands at the ledge's edge (either side); the drop counts from his hands, not his feet. If the word breaks, he doesn't catch it and keeps falling, looking again for a ledge or floor below (at most 3 tries a step). The drop tracker resets on respawn, a teleport (a jump of more than 64 px in one step) and a level change, so a fall never carries over. A word whose source changed on the page since it was read isn't admissible, so the break never commits (see atomic fracture below), and the next read rebuilds it. Tests: `sim/test/pieces.test.ts` (judged ledge catches and collapses), `extension/test/pieces-laws.test.ts` (the changed-text refusal), each planted.
- **P1 contact convergence (preview):** impacts share the same outward normal, relative contact velocity, effective inverse mass, restitution and friction calculation. Jay's feet and hands load the exact moving support once through this calculation when containment preview is enabled. The existing controller still determines movement and support, and the legacy build retains its tuned centre push. Static attached support uses the established fall-height calibration; moving support uses actual velocity and the target's velocity at the contact point. A receding support receives no impulse. Planck resolves physical body pairs; supplemental swept sensor strikes can load attached material only, so an ordinary prop contact cannot receive a second scripted impulse. Contact reactions use incoming step velocity as well as the current contact-point velocity to avoid losing the hit when a solver step has already consumed the closing speed. No change to healing, permissions, saved data or rendering limits.
- **Thrown props** strike along their path from the step's start pose and velocity, with their own half-size; the struck prop or word takes the impulse, the thrower the reaction. A prop in the hand never strikes; a gently placed prop breaks nothing.
- **L7, epochs:** only a rescan (resize, the root's size, an image or the fonts loading, appearance, a content change) starts an epoch. It drops the attached compounds and heals every loose piece nobody holds; held ones stay (named test 7). Scrolling doesn't.
- **L8, healing (integrity amendment):** no timer and no passive cap healing. The gate measures dynamic bodies, drawn atoms (including pending ordinary props), and pooled rectangles. When a direct strike would otherwise fracture an admitted source but is blocked by capacity, select enough entirely sleeping, safe cohorts to cover the shortage, or restore nothing. Reclamation does not replay the blocked strike. All shared-mask owners restore together; the next strike sees refreshed geometry. A new ordinary grab cannot exceed the same body/draw budgets; re-grabbing existing debris needs no new slot. The cached per-atom rectangle reservation remains conservative for shared image and paint masks; reclamation counts actual pooled rectangles returned once per mask. Incidental impacts cannot reclaim debris. Existing ordinary-prop healing and real layout-epoch restoration remain unchanged.
- **Drawn props (architect, ruling 3):** each loose word is its own element in the document layer until pieces share one pooled canvas. Until then, no new loose piece breaks off past 30 drawn props. The element budget is unchanged. **Amended (P3 A3, ruling 2):** 60 drawn props, counted per view (the view plus one screen on each side); dormant pieces out there release their elements and take no slot; nothing heals to make room (the L8 reclaim on a refused strike is removed).
- **Atomic fracture (decision record after #161, findings 1 and 6; A1):** a break commits only if all of it can. Before each step and strike, the game hands the engine a `FractureGate`, as data: the admissible atoms and a budget (loose bodies left under the 30 drawn props). A word is admissible when its exact text nodes are still in the page and still its ranges' containers, no range collapsed, its text unchanged code unit for code unit, its geometry generation current (it moves on with every mutation, resize, font or style change the game sees), its interval unclaimed, and our sheet is there (`lib/source.ts`). Matching text alone never authorizes a break. The engine plans the blow on a copy of the attachments and commits only if every compound that would come off is admissible and in the budget; otherwise the strike lands as on a solid (nothing cracks, cuts or comes off, and a judged landing sees support). A split takes one body from the budget. Publishing a break opens all its masks or none (`lib/fracture.ts`); a body that still can't be published, or one split off a refused parent, is welded back home (`physics.reattach`). By construction that never happens: it's the guard, and what failure injection exercises (`aborted` in the debug status). **Sheet loss fails closed:** if the site drops our sheet, every hidden word shows again, so every piece not held or stood on goes home at once; a held one is let go, a stood-on one goes once he's off it; nothing new breaks off until the next game. Tests: `sim/test/pieces.test.ts` (A1), `extension/test/pieces-laws.test.ts` (A1), `extension/test/source.test.ts`, `e2e/source.spec.ts`, `e2e/pieces.spec.ts` (the dropped sheet), each planted.
- **Ephemeral:** a piece is never an item, never in the hand's Store record, the bag or a ghost run.
- **Cap:** `maxDynamicProps` is 150 (the budget ruling); pieces count against it.

### Body budget (P1 report)

Frame-budget gate, United States, local Chromium (not the reference machine), zone widened to the whole view for the measurement:

| Live words | Bodies kept | fps | game frame p95 / p99 |
|---|---|---|---|
| 60 (shipping default) | asleep (normal) | 60 | 2.0 / 3.3 ms |
| 60 | all awake (worst case) | 59 | 2.4 / 3.7 ms |
| 150 | all awake | 59–61 | 2.2–3.0 / 3.5–5.4 ms |
| 241 (zone-limited) | asleep | 60 | 2.5 / 3.6 ms |

Every run held the gate's limits (≥ 50 fps, p95 ≤ 5, p99 ≤ 8, ≤ 5 steps). Two of about 15 runs with the widened zone counted one forced layout from game.js (the gate fails on any); neither reproduced in 14 reruns with the stack captured, and none of 7 runs at the shipping zone had one. Before P3 widens the zone, that has to be found. Words at rest sleep, so their cost is near zero until something strikes them. **Proposed budget: 150 live bodies** (headroom at the worst case); P1 ships 60 for the zone it needs.

## P2 A1: the matter seams and the transaction record (2026-12-22)

- **The split (no behavior change):** `extension/lib/props.ts` is the API the game uses; its code lives in `lib/props/`: `host.ts` (the state every module shares), `admission.ts` (grab, arrival, the grant's publication), `carry.ts` (hand, throw, settle), `contact.ts` (strikes, hitters, surfaces, a landing's push), `publication.ts` (broken words become drawn pieces), `retirement.ts` (heal, reclaim, the dropped sheet, restoration). `sim/src/physics.ts` likewise, in `sim/src/physics/`: `host.ts`, `statics.ts`, `admission.ts`, `publication.ts`, `retirement.ts`, `contact.ts`, `bodies.ts`, and `structure.ts` (the preview support and containment kinds). Every call between modules goes through the host; the initializers run in their original order after every module installs, so bodies are created in the same order. Seeded replay traces are byte-identical with the code before the split.
- **The transaction record (#206):** every matter transaction reports one record at its commit or refusal (`lib/props/transactions.ts`): a grant (granted, refused, or late: its prop gone, released unpublished), a publication (from a grant or a fracture; committed, or refused with the reason: a stale witness, a mask, the ledger, capacity), a release (ok, stale, failed), a restoration (committed or waiting, with its cause and the occupancy that decided it: the wizard, props in hand, props at rest, the spots), and a layout epoch. Each publication carries the layout epoch at its witness and at its commit. Sources are projected as they stand after the transaction: span, the ledger's owner, whether the page masks it, and how the extension draws it. Records are data only: no DOM objects, no page text. The host counts them (`status().transactions`); a harness passes its own observer through the same `transactions` option. Invariants 2a, 5/7, 6 and 8 are checked in `extension/test/support/tx-invariants.ts` (planted records and a planted missing release prove each check); a fuzzer can drive `createProps` and use the same checks.

## P2 A2, step 1: Jay's weight at his feet (2026-12-22)

ADR-029's decision 5 comes first, with T9 (the lever), ahead of the rest of the contract.

- **Load.** `loadOf(world, massKg)` in `world.ts` reads the prop the controller found him standing on in the last step. It gives the two points where the part of his feet over that prop meets its top. With no prop under him, it returns null.
- **Force.** `physics.bear(load)` holds the load for the next step only. The step applies `massKg × g` downward, half at each point, before Planck steps. Planck clears it afterwards. A held prop or matter that isn't dynamic gets nothing.
- **Mass.** It comes from `DEFAULT_JAY_MATTER.jayMassKg` (70) in `packages/content`.
- **The solver's range (a build decision).** On a body lighter than a tenth of him, the weight is capped at 10× that body's own mass (`LOAD_RATIO` in `physics/bodies.ts`). At the full 70 kg on a 0.5 kg word resting on another word (about 150:1), the solver shoves the stack apart. CI caught it in `pieces.spec`, and `jay-weight.test.ts` now covers it. For the architect: confirm the cap or rule on another remedy, such as a density floor for props or a lighter jayMassKg.
- **Why it tips.** The force sits off the prop's centre of mass, so it turns the prop. A rule across a support tips toward the end he stands on and back when he walks to the other end. That is T9 in `packages/sim/test/jay-weight.test.ts`. A plant that moves the force to the centre of mass, which is all the landing push ever did, leaves the rule still and fails T9.
- **Still interim.** The landing push (`PUSH_SHARE`) stays until decision 7 replaces it (it is gone in step 2). The equal split becomes a split by normal impulse once the solver reports Jay's contacts (decision 4).
- **Open: the support angle.** Decision 5's angle (normal·up ≥ cos 40°) is stricter than the controller's `MAX_SLOPE` of 50°. Until the report exists, the controller's 50° decides where he stands. Which angle wins is for the architect to settle when T1 is built. (Settled: one 50°, by the rulings at the end of step 2.)

## P2 A2, step 2: the controller–solver contract (2026-12-22)

The rest of ADR-029, with T1–T8 in `packages/sim/test/jay-contract.test.ts`. The architect's rulings on this section's open questions (2026-12-22) are at its end.

- **His body.** `physics.setJay(jayBodyOf(wizard))` places a kinematic box with his size and velocity before each step (`physics/jay.ts`). Its friction is 0. It meets only dynamic props (`GROUP_JAY`, mask `GROUP_PROP`): statics, attached pieces and what he holds never touch it.
- **Order.** play: bear → setJay → props step → surfaces, `world.contacts = jayContacts()` → `step` (decision 3). The controller reads the contacts as step 3b, before horizontal motion.
- **Report.** One entry per touching contact, sorted by key (`fixtureAtom`, or `prop:<id>`). It gives the normal from the other body into him, the normal impulse (0 on a disabled contact), the body's velocity at the step's start and after it, the relative velocity, the mass and the state (decision 4).
- **Support.** Contacts he stands on (−n·up ≥ cos `maxSlopeDeg`, 50°; resting, or the surface at the contact coming at him slower than supportSpeed, since Checkpoint A) are disabled in pre-solve. The controller and his weight own support, so a landing gives the prop no impulse and asks the judge nothing new.
- **Resistance (decision 6).** A body he walks into caps his speed at walkSpeed·min(1, pushMassKg/M). Above strainFactor·pushMassKg he stops and `strain` fires once per body. The strain lasts through short gaps (15 steps), because the one-step lag makes the contact touch only on the steps he moves. Pre-solve disables that contact while the heavy body isn't coming at him, so he never shoves it (T3).
- **The pushed chain (decision 6, amended; as built 2026-12-30).** `M` is the chain's mass: `physics/jay.ts` walks it from the body he touches, in matter-key order, after each solve. It adds a dynamic body a member presses on in the push direction (normal within 45°, same sign) and a body riding on a member. Static matter ahead, a held body ahead or a 33rd body make it Infinity. The report carries it as `JayContact.pushKg`, and the controller uses it for the cap and the strain. The next steps' pre-solve uses it too (for 15 steps after a report saw it), so a blocked or heavy chain that touches him only now and then gets no free shove when the contact comes back. Sensor and disabled contacts don't count. A sleeping (not dormant) body counts like an awake one, since the solve wakes it. Dormant islands are woken by `wakeNear` within 24 px of an awake body before the solve, so a chain meets their bodies, which carry the recorded mass. A capped push holds for `pushGraceSteps` (6, `content/props.ts`) in `world.pushing`. It ends on a turn, a stop, a jump, leaving the ground, or once the body's upper edge is more than 4 px further ahead than when they touched. The first touch still sends the body off at his speed (decision 3's lag), and it slides ahead for about 0.3 s. Jay's gait reads a speed that rises with his and falls over 0.1 s (`render/jay/driver.ts`). Tests: `sim/test/push-chain.test.ts` (T3b, T3c, T4b, T4c from 0.5 s after first contact, T4d). The lab's strain room reads the push's speed and its largest step-to-step change.
- **Blocked matter (a build decision).** A light body pinned against a wall moves on at less than half his speed. He then goes no faster than it gives way. Without this, his kinematic body drives it into the static (T8, seed 6: 6 px inside him and the wall).
- **Being pushed (decision 7).** Δv = J/jayMassKg, scaled by the share of the closing speed that the other body's own approach makes. So walking into a resting crate gives him no knockback (T5). Standing, he takes no downward Δv. Above hitImpulse, `knocked` fires. play doesn't react to `strain` or `knocked` yet.
- **Playtest α.** The five values have sliders in the playtest tuning panel (backquote), after the movement values. They change live, reset with the rest, and are copied as `matter` in the panel's JSON.
- **Let go over, in or under him.** A prop dropped or thrown from his hands can start inside his body, or overhead, where it falls onto him. Until it is beside him, its mask leaves him out (`leftHands`), as a held prop never met him. A contact disabled in pre-solve isn't enough: Planck's time-of-impact pass still drove the prop through the floor (e2e: ghost, prop-text, fracture-census).
- **Knocked loose inside him.** A word that comes loose overlapping his box (one he kicks at his boot) is treated the same way: it meets him once it is beside him (`bornInJay`). Met at once, his kinematic body pushed it out the shortest way, down through the line it lay on, where it fell through or the line caught it back every step, awake for ever (fracture-census failed in about 15% of runs after A2). A body leaning on him isn't a blow either: he moves for a contact only when the body comes at him faster than 1 px/s, so a resting one can sleep and he doesn't drift.
- **Sleep.** setJay teleports his body only when he is somewhere else. Planck wakes a body it teleports, and a prop resting against an awake body never sleeps. Below Planck's linear sleep tolerance (0.01 m/s) his body's speed is zero: the controller can report a hair of speed (0.002 px/s) while he stands still on a prop, and given to his body the solver moved it, setJay teleported it back each step, and a piece leaning on him never slept. His weight wakes the prop under him only when it is new or changed (another prop, his mass, or his feet moved over 0.5 px): woken by the same weight each time it fell asleep, it never stayed resting. Both showed as the B4 preview-body settle test failing in about one run in six.
- **Surface fix found by T8.** A box tilted a hair has an upper edge that ends on its steep side. A foot whose middle was past the top corner read that side and fell through. Feet that reach over the corner now stand on it (`footing`; two cases in `surfaces.test.ts`).

### Rulings (the architect, 2026-12-22)

- **T2: two capacities.** A material has an impact strength (an impulse: `attachmentSpeed` × mass, for blows) and a load capacity (a sustained impulse per step, F·dt, for weight: `loadCapacity`, N·s). Standing on attached matter, his weight per step (jayMassKg × g × dt) is shared between the attached atoms under his feet by the width of him each carries (`physics/load.ts`). An attachment breaks under weight only when its share passes its load capacity for `loadBreakSteps` (6) steps in a row; then it cracks, and what has no attachment left falls loose (L3), as after a strike. Ordinary text holds at least twice his weight per step: `loadCapacity` 200 N·s against 70 × 68.75 / 60 ≈ 80 N·s, so walking breaks nothing. Values in `packages/content` (`PiecePhysics`). T2 uses a fragile material fixture (a two-word ledge holding a quarter of his weight each). Built: T2's three cases, each planted.
- **Support angle: one constant.** 50°, `MAX_SLOPE_DEG` in content. It reaches the controller as `tuning.maxSlopeDeg` (not a slider) and the solver's support as `createPhysics({ maxSlopeDeg })`, which the type requires whenever Jay has a body. `supportAngleDeg` is gone from `JayMatter`, so the panel has five values. Test: on a 45° face the controller stands him and the solver treats his landing as support (with the old 40° in the solver, the landing gave the crate 346 N·s).
- **hitImpulse.** 200 N·s, provisional: the owner tunes it in α.
- **The heavy-body disable.** Accepted as built: a falling or thrown heavy body still pushes him.
- **Solver softness.** Keep the 10× load cap, and bound T6: the loaded corner sinks ≤ 6 px. **Not met (back to the architect).** Measured at the crate's lower corners against the rule's top line, the corner sinks up to 51 px (the 17 px above was a looser measure). The crate turns up to 0.3 rad more than the rule under it. Tried: load ratio 5 → 52 px, 2 → 14 px; iterations 20/10 → 36 px, 40/20 → 37 px; solver sub-steps 2 → 11.6 px, 4 → 11.4 px, 8 → 9.3 px. None reaches 6 px, so T6 has no bound yet. **Met at Checkpoint A (below).**


## P2 A3: one geometry query (2026-12-22)

`apps/extension/lib/geometry.ts` is the one query the host asks "what is here?" through. It has three parts:

- **Static, per layout epoch.** The level's grid (`platformsIn`, `solidsIn`), plus the reading's block extents. The extents are measured once and now indexed in 256 px bands, so `near` looks only at the blocks of its bands. It reports how many it looked at (`examined`).
- **The hole overlay.** A grid of the open holes' rectangles, paint aside. It is rebuilt after a hole opens, heals or moves. `holes.contains` and `taken` read it.
- **Moving bodies.** Planck's broadphase (`physics.bodiesIn`, via `queryAABB`, then the exact bounds).

The consumers go through it:

- **The grab outline:** `anchorFrom` on the extents; a resting prop under the point by the broadphase.
- **`holes.blocked`:** `geometry.holeBlocked` asks the broadphase for the bodies in the hole, measured by their fixtures' bounds. This is what reclaim already used; the healing check used to use the upright box.
- **Targeting:** solids come from the level's grid by their `source` element. The page's solids are no longer all measured.
- **The live zone:** the level's grid and the overlay.
- **Link touches:** by the broadphase.
- **Smaller fixes:** the ghost's nearest line is a ring search on the level's grid. The caret-to-span lookup, an image's holding block and "is this text in the reading" use per-reading maps or an ancestor walk.

Still a full search, by ruling 4 on #203: `anchorAt`, for a grab and for saved anchors (S11 holds the preview and the grab equal). Loops over props are bounded by `maxDynamicProps` (150), so they aren't block scans.

## P2 A5: force fields (2026-12-22)

- **Data:** `packages/content/src/fields.ts` declares the three kinds, with no code (rule 7). Each is an acceleration in document px/s², so a field moves light and heavy matter alike:
  - **uniform:** `ax`, `ay`.
  - **radial:** toward `(x, y)` at a constant `strength` (negative pushes away), with nothing within `core` px.
  - **swirl:** around `(x, y)`, clockwise on screen when positive, with nothing within `core` px.

  Each can be confined to a `box` (x ≤ px < x + w). At most `MAX_FIELDS` (8). The hand-written guard is `isForceField` in `sim` (Zod stays out of game.js).
- **Gravity is the first field.** The uniform fields with no box sum into the solver's own gravity, so the default field (`gravityField(gravity)`, the wizard's) steps bit for bit as before. The game passes it explicitly. Every other field is a force of mass × acceleration, given before each step to each awake dynamic body at its centre: props, then loose compounds, each in id order, one force per body. A loose compound is also a prop, which is why the pass checks each body only once. A sleeping body isn't woken. Cost: one pass over the fields per awake body, whatever the page's size.
- **Jay** feels the fields beyond gravity through ADR-029's external velocity. The caller sets `world.field` from `physics.fieldAt` at his centre; it is absent with no such field. The controller adds `field × dt` after the speed cap, beside the solver's report. What he stands on holds him against a pull down, so nothing builds up while he stands. His gravity stays the controller's own (Tuning.gravity, fall multiplier).
- **No spell or key yet.** `setFields` exists for M3 spells. Invalid fields are refused and change nothing.
- **Tests** (`packages/sim/test/fields.test.ts`):
  - The default field reproduces the five-throw trace exactly, also when set mid-run. Any other field changes the trace.
  - A loose word thrown at circular speed in a radial field orbits for three turns within 5% of its radius, and two runs are identical.
  - Sleeping props stay put under a push past friction.
  - Jay is pushed in the air, and stands still with vy 0 under a pull down.
  - Plants that fail these tests: a double force on loose words, waking sleepers, swapped gravity axes, no grounded guard, the box's far edge inclusive, no core, the swirl's sign.

## P2 A4: ordinary props on the matter path (2026-12-22)

One ownership path: a grabbed or thrown prop and a loose piece go through the same ledger, keys and publication.

- **Owner.** The ledger's owner is the prop's object id for both kinds (`ledger.ts`). A grab claims for its `l:pN` before the room answers. A loose body claims for its piece's `l:wN` (`pieceObj`). Before, a piece claimed for `piece:N` and its prop was `l:wN`, so a fracture commit named an owner that was not one of its objects. That broke invariant 2a, and no test saw it: nothing fed a real fracture's records to the invariants.
- **Keys.** Matter is keyed by its source's start (`sourceKey`: block and start), for a live word, a loose piece and a grabbed word alike. Only a prop with no source on this page uses `prop:<obj>`: an arrival from another page, or a grab outside the article. The solver refuses a duplicate matter key, which becomes a second guard of L1: a source held by a prop can't also be live.
- **Publication.** Both kinds publish in one `publishMatter` transaction (hole, body, view, each undone in reverse on a refusal), and both record a `publish` transaction with their sources. The room's grant (ADR-011) stays the one extra step for an ordinary prop, because it is a saved item; a piece is ephemeral and never asks.
- **Test.** E2e builds keep the transaction records (`transactions` hook, at most 5,000). The kick test in `pieces.spec.ts` checks a real fracture's records against every invariant (#206). A plant that puts back the `piece:N` owner fails the test with "owned by piece:15, not l:w15".

## P2 A6, step 1: planes in the solver (2026-12-22)

ADR-031's planes for matter: `physics/planes.ts`. Jay's limbs (PL1, PL4, PL5), Back (PL6), and the depth cues and dismissal with Fore or Back matter (PL8) come in later steps.

- **The plane is the filter.** Every prop records its `plane` (`PropState.plane`), and its fixtures carry that plane's category. Play keeps the page's own groups: attached pieces are sensors that meet props, loose matter meets all of Play, his torso meets props. `leftHands`, `bornInJay`, `MASK_CARRIED` and `maskOf` are gone, and no collision module reads `mode === "carried"` (`apps/extension/test/adr-031-removed.test.ts`).
- **Transitions.** Pick up: Play → Near (`carry`). Let go and throw: Near → Play at once if the spot is clear, or else after the solver once it is (`letGo`, `settlePlanes`, in id order). Knocked toward the camera: matter that comes loose inside his torso goes to Fore; once at rest (slower than 5 px/s) with its spot clear, it settles back into Play.
- **A clear spot** is inside no Play body that moves (his torso or loose matter): more than 1 px of box overlap both ways, and the true shapes overlap. Attached text and the Level don't block it.
- **I12.** `physics.planeViolations()` checks every prop, every attached compound and his torso after a step. T8's 32 seeded sequences check it at every step (PL9).
- **Tests.** PL2 (let go inside him: in Near on the floor, never meeting him, enters Play once he walks clear, then he pushes it), PL3 (a throw enters Play at release and hits a crate), PL7 (a word knocked loose inside him: Fore, never meets him, rests on its line, settles back once he walks off). Plants: let go always entering Play, never entering at release, settling without the spot check, no Fore, Fore settling without the spot check, a carried check in his pre-solve. Each fails its test.

**Builder decisions, for the architect:**

- **Fore, Near and Far meet the Level's lines and walls; Back doesn't.** Decision 2 says each plane meets "itself only". Read that way, an item let go inside him falls through the floor while it waits for a clear spot, and PL2 can't hold. So the page's frame is a stage for every plane in front of it. The ADR's decision 2 needs that sentence if it's accepted.
- **What launches into Fore today:** matter that comes loose inside his torso. That's the old `bornInJay` case (the fracture-census flake), with no exception left.
- **A carried hollow shell** takes the loose matter whose centre is in its box into Near at each carry step, so cargo rides in it and can spill. Spilled cargo returns to Play once its spot is clear.
- **Behaviour change:** an item let go above his head, with its spot clear, now enters Play and lands on him. Before, it fell through him to the floor. ADR-029's let-go test lost that case.
- **E2e: `prop-text`'s copy check.** Its `dropCarried` (e2e builds only) lets go in place, and that place is the carry pose above his head. With its spot clear, the word now rests on his head (the behaviour change above, kept by the architect's ruling) and falls when he steps away. The test now copies the word where it rests after he moves, not where it was dropped. Real put-downs go to a chosen spot, and throws leave with speed.

## P2 A6, step 2: the kick's boot (2026-12-22)

The architect's ruling 3, as built:

- **The boot is a body.** For the kick's active steps only (`GROUND_KICK.startupTicks` to `startupTicks + activeTicks − 1`), a kinematic box in Play meets loose matter through the solver. It reaches from the front of his body to the sweep's reach (`reachBeyondBodyPx + kickReachPx`), from his foot's tolerance above the floor down to 1 px above it (`BOOT_CLEAR_PX`), and moves at the sweep's velocity (`kickSpeed` plus his own, lifted by `kickLift`). Its category is his (GROUP_JAY), so only loose Play matter meets it: held items in Near, Fore matter and attached pieces never do.
- **Posed in sim, never by the extension.** The pure function `bootOf(wizard, melee, pieces)` poses the boot. The extension passes only the kick's state, through `physics.setKick(wizard, melee)`, before each step. Outside the active steps, `setKick` destroys the body.
- **The sweep loads attached material only.** `kickRecord` carries `attachedOnly`, and the strike skips loose props as targets. The support exclusion (`ignoreProp`) is gone: the 1 px clearance keeps the boot off what he stands on. With no lift, a boot that dips 2 px into his support drags it, and the new zero-lift case of the "does not propel the rule" test catches that.
- **Timing data.** The ruling puts the kick's timing data in content, but sim may import content for types only. So the window comes from `GROUND_KICK` (sim's melee data, also the controller's timing), and the reach, speed, lift, friction and restitution come from content's `PiecePhysics`. This is a builder decision: moving `GROUND_KICK` into content means passing it into sim, the way the support angle arrives.
- **Tests.**
  - PL4: the boot exists in the active steps only, from his front, facing both ways. No boot body survives the strike (the body count is unchanged). It shoves a loose word, the sweep passes loose matter, and the sweep breaks an attached word.
  - PL1 and PL5: carrying low, at his shins, he walks into a word and a crate, turns, and walks back. The held item stays in Near, with no contact across planes (`crossPlaneContacts`), no contact with him, and I12 clean.
  - Plants, all caught: the boot is never destroyed; the sweep hits loose props; the window is one step long; Near and Play meet both ways; the boot has no velocity; the boot dips 2 px into his support.
- **For the owner in α.** A kinematic boot shoves loose matter of any mass at boot speed; before, the kick struck as 2 kg. The boot's body also keeps his support awake for a moment after a kick (no motion).

## P2 A6, step 3: Back, and seeing the planes (2026-12-23)

- **Fall through (Play → Back).** After each step, a loose Play body moves to Back if both:
  - its centre crossed a holed line going down;
  - its whole box (its fixtures' AABB) lies inside one of that line's holes, meaning the line's span minus its pieces.

  It goes into its block's pocket. One that doesn't fit never crosses: the line's pieces hold it, at the hole's edge, in Play. Before the planes, a word that fell through a hole landed on the next line in Play. The two hole tests now expect Back.
- **Pockets (decision 7).**
  - A pocket is the block's box behind the page, from the scan's own lines and solids, with no new reads. It has three static edges in Back: two walls and a floor.
  - The floor is the last line plus the block's median line spacing, or the lowest solid's bottom. A one-line block uses 1.5 em.
  - A pocket is made when matter first falls into it and released when no Back matter is left in it. A new level clears them.
  - The resource census counts pockets, and a plant that never releases one is caught.
  - Back meets only Back; the Level's statics skip Back bodies.
- **I12** also checks that pocket fixtures are in Back.
- **I12 between steps (group Q3, 2026-12-30).** A plane change made after the solver (`settlePlanes`, a split piece in Fore) disables, at once, every contact of the body that its new filter forbids. Planck would end them only at the next step's collide, so for one step a touching contact across planes stayed in the list. No impulse crossed (the contact was solved while both were in one plane), but readers between steps saw it. Found by the audit's combined scene (§6.4), `sim/test/q3-combined.test.ts`: a 96 kg four-letter throw into a pushed Play row against stone, mirrored, reversed, with room for one body and for none, seeded offsets and tilt, plus a Near prop where the wall was (it holds nothing). Every tick checks stone depth (ruling 4's bound), I12 and cross-plane contacts, the measured impulse through each blocked contact (none; followup triage ruling 5, with seed 11 and its mirror), every letter once, splits within the room and one per compound, Jay's advance after a blocked contact, and equal launch energy; one seed replays bit for bit. A dormant row member is not in the scene yet.
- **Seeing the planes (decision 5),** values in content's `PLANE_LOOK`:
  - Render's `createPlaneStage` marks each view with its plane.
  - Near draws over his body, Far a little darker.
  - Fore draws over everything in the layer at 1.08× with a soft wide shadow.
  - Back views move into a container drawn first. It is clipped to the open holes' rectangles (paint holes aside), so Back is seen only through the page. Its views are 0.94× and dimmed to 70%.
  - The preview-only debris canvas paints Play atoms only.
- **Tests.**
  - PL6 (sim): a word that fits goes to Back and rests on its pocket's floor, and the next one rests on it. One too big rests on the hole's edge in Play, one that misses lands on the line, and one that falls off the line's end stays in Play.
  - PL6 (render): a Back view sits behind every other view, clipped exactly to the holes. With no hole open, nothing of Back shows.
  - PL8 (e2e, `planes.spec.ts`): with a word in Back, dismissing restores the page byte-identical. Kicks often put a word in Back, and sometimes in Fore. When they don't reach Back, the test opens a long word's hole and drops the narrowest prop through it.
  - Plants, all caught: no fit check; the pocket floor at the last line; Back meeting the Level; the pocket in Play; a pocket never released; the Back container left on the page.
- **For the owner in α.**
  - A word knocked through a hole now vanishes behind the page and stays visible only through holes, until it heals home.
  - Whether Jay can follow it into Back stays the owner's decision (ADR-031).

## Checkpoint A: T6's bound (2026-12-23)

The architect's ruling: find why T6 regressed from 17 px to 51 px, cap what his weight delivers to a light support at 4× its own weight, report on a density floor, and hold the bound at 6 px. **T6 now holds at 3.3 px**, asserted every step at both lower corners.

- **Not a regression.** The same scene was measured both ways at every merge on `group/p2-a` from #215 (where T6 began) to #225. The results were identical at every merge: the loaded corner 50.9 px, the crate's centre 16.6 px. The "17 px" was the centre measure, and the 51 px was the corner measure, of one unchanged behaviour.
- **Root cause.** Support turned off when the body under him moved faster than `supportSpeed`, measured at its centre. As the rule tips, the crate's centre rises at about 35 px/s (it sits right of the pivot), while the surface under his feet drops away. So the contact between his kinematic body and the crate switched on. His body, with infinite mass, then drove the crate into the rule; more iterations can't fix an infinite-mass push (20/20 gave 14.9 px).
- **The fixes:**
  - Support is now judged by how fast the surface comes at him: its velocity at the contact points, along the normal into him (ADR-029 decision 5, amended). His own motion is left out, so landing on a still body is still support.
  - The 4× cap: the lightest dynamic body in the stack under the prop he stands on takes at most 4× its own mass of his weight (`SUPPORT_RATIO` in `physics/bodies.ts`). It works alongside the 10× load cap on the prop itself.

| Support judged by | Load cap | Corner sink |
| --- | --- | --- |
| Centre speed (before) | 10× | 52.0 px |
| Centre speed | 10× and 4× under | 13.9 px |
| Surface speed at contact | 10× | 15.6 px |
| Surface speed at contact | 10× and 4× under | **3.3 px** |

- **Density floor: not needed.** With the old support rule, counting the thin rule as 20, 30 or 40 px thick took the corner from 13.9 px to only 11.9, 10.8 and 10.0 px. With the new rule the bound holds with no floor.
- **The rule still tips:** the cap leaves him enough weight. Below 2.5× the rule's own weight he can't tip it, and T6 fails.
- **Tests:** T6 asserts ≤ 6 px every step. A new decision 5 test flings the crate he stands on up into his feet: it meets him as a body.
- **Plants, all caught:** no 4× cap; support by centre speed (T6 catches both); every contact under him treated as support (the new test).

## P2 B1: letter atoms (2026-12-23)

- **Letters in release.** Inside the live zone a word becomes a compound of its letters (`apps/extension/lib/pieces/letters.ts`), in release builds as well as preview. Which scripts split, and where, is content's data (`packages/content/src/letters.ts`), read by adapters' `letterPlan`:
  - split into letters: Latin, Greek, Cyrillic, Hebrew, Armenian, Georgian, the CJK scripts and Hangul;
  - split by grapheme cluster: Devanagari, except across a virama or a joiner;
  - kept whole: cursive and shaped scripts, unlisted scripts, words mixing directions, and words with a ligature (ffi, ffl, ff, fi, fl).
- **Measuring.**
  - Each letter's box is measured in the read after the frame. A box that leaves the word's line or box, or overlaps the letter before it in reading order (right to left for Hebrew), keeps the word whole; so does a transformed word.
  - One read measures at most `measuresPerRead` (160) letters. A word past that waits for a later read, and the zone is read again.
  - A word's letters are cached by layout generation and scroll.
- **The page holds the word, not the letter (architect's ruling on the drop chip, L3).**
  - **What happened before the ruling:** each letter was attached by itself, with an area floor a sixth of a word's. A word let go from his hand chipped a letter of the "Types" heading on every drop.
  - **The ruling, as built:**
    - letters carry their word as `group`;
    - a group's attachment is its attached letters' masses summed, at least the material floor (`groupAttachment` in `sim/src/matter.ts`);
    - a strike on a letter meets its word's attachment. Over it, the whole word's attachment goes at once and the rest of the blow runs along the bonds; under it, nothing breaks;
    - a letter leaves its word only when its own bond breaks, at the material's strength;
    - his weight on letters (T2) is shared per word, against one load capacity, and a word's letters crack together.
  - **What changed in content:** `LETTER_PIECE_PHYSICS` no longer lowers the area floor. Preview rules and paint keep their U3 calibration through `SURFACE_AREA_FLOOR_PX2`, its own constant.
- **Tests.**
  - Grapheme and script plans: `apps/extension/test/letter-plan.test.ts`.
  - Letter measuring: `apps/extension/test/letters.test.ts` covers right-to-left order, words kept whole without measuring, transforms, and the budget.
  - Group attachment: `packages/sim/test/letter-groups.test.ts`. It checks the sum, that a blow that would crack a lone letter cracks nothing in its word, and that over the word's attachment the whole word cracks and only the bonds beside the struck letter are cut.
  - T2 with letters: a word of letters gives way under his weight on the same step as the whole word, all its letters at once.
  - The named B2 e2e test (`e2e/letters.spec.ts`): a word let go from his hand onto the "Types" heading breaks nothing, three drops of three. `reactions.spec` is unchanged: one drop, one reaction.
- **Plants, each caught:**
  - attachment per letter, not per group;
  - only the struck letter cracking;
  - per-letter load;
  - no group, with the sixth back: both e2e tests fail.

## P2 B2: letter bonds, hinges and rope (2026-12-23)

- **Peeling leaves a hinge (the architect's ruling, as built).**
  - A word's attachment is the sum of its letters' attachment edges. A blow that beats it peels them from the blow's end.
  - With `weldBreaksTo: "hinge"` in the material, the last edge, the farthest from the blow, becomes a revolute joint to the page at that letter's outer edge (`sim/src/physics/hinges.ts`).
  - Its strength is that edge's share of the word's attachment, not the letter bond. Over it, the hinge lets go: the word drops whole and the cut between that letter and the page is reported.
  - Letter bonds stay their own (L3): a hanging word can shed a letter. The hinge goes with the part that holds its letter, at the same pivot.
  - Taken in his hand, or put somewhere other than its pivot, the word comes off its hinge with the cut. Healed or removed, the hinge goes with no cut.
  - `LETTER_PIECE_PHYSICS` turns it on, with `hingeFriction: 0.03`: a motor held at rest whose torque is that share of the body's own weight about the pivot, so a swing dies out and the word comes to rest hanging.
- **Rope: authored data only (the architect's ruling).**
  - `MatterAssembly.rope = { atom, lengthPx, strength }`. Once loose, the assembly hangs by that atom's centre from its home on the page, on a Planck rope joint: a maximum distance, no stiffness.
  - It shares the hinge's record and its rules: over its strength, taken in his hand or a split, it behaves as a hinge does. Put down within its length it stays on the rope; further away, it comes off with the cut.
  - Nothing on the page creates one: no adapter sets `rope`. `validMatterAssembly` refuses a negative or non-finite length and a strength that isn't positive.
- **Tests.**
  - `packages/sim/test/hinges.test.ts`: the far-end pivot (and mirrored); the strength is the edge's share; no hinge without the material rule; it holds the word's weight; the pendulum period, 2π√(I/(m·g·d)) about the pivot, within 10% below 15°, measured frictionless; over its share, the cut; put down or taken, the cut; healed, no cut; friction brings the swing to rest; a hanging word sheds a letter and the hinge follows its part.
  - `packages/sim/test/friction-slide.test.ts`: a loose word slid along a line stops after v²/(2·μ·g) within 10%, where μ = √(μ_word · μ_line), for friction 0.6 and 0.15 (measured 28.8 px for 31.3 px, and 60.0 px for 62.5 px), and the same distance mirrored.
  - `packages/sim/test/rope.test.ts`: never past its length and taut at rest; slack until taut; over its strength, the cut; put down within its length or beyond; no rope without the data; invalid ropes refused.
  - Already covered elsewhere: a kick breaks the word at the boot (`pieces.test.ts`), a gently tilted word sheds at its loaded end and mirrors (`pieces.test.ts`), and walking breaks nothing (T2, `jay-contract.test.ts`).
- **Plants, each caught:** the material's friction ignored by the bodies; a rope twice its length; the rope never tied; a rope cut when put down within its length.
- **In play, the Hinges room (2026-12-24).** A kick there didn't free "Swing". Two causes:
  - **Fixed: the floor took the kick.** The boot reaches 5 px below his feet, to the line he stands on. In the room he stands on a painted shelf, a solid, and the sweep met it at its very start, so no word on a solid he stood on could be kicked. The kick's record now carries his feet (`floor`), and its sweep passes a solid whose top is there or lower; a solid rising above his feet, a kerb or a wall, still takes it (`pieces.test.ts`, planted: a slack that swallows a 3 px kerb).
  - **Open, for the architect: the kick splits the word before the hinge holds it.** The hinge tests strike with mass 1, level. The real kick (mass 2, lift 0.35) splits a six-letter word on a line at 350, 500 and 700 px/s: one part hangs, the other flies, and one hinge is cut. In the room, "Swing" breaks into two or three pieces and none hangs. "Hangs whole" holds only for the gentler blow, at 700 px/s. It's a tuning question (the kick, the letter bonds, or the room's text), not a bug.

## P2 B3: strain (2026-12-23)

- **What strains.** Two cases:
  - **A push:** a body he walks into over ADR-029's push limit (`strainFactor × pushMassKg`, 96 kg). The sim already raised `strain`, and `world.straining` holds it during a short grace period.
  - **A lift:** a heading, link or word whose box, at its own density, is over his carry limit. This is new: until now only images had a carry limit.
  - The carry limit is `IMAGE_MATERIAL.carryLimitKg`, 96 kg, the same number as the push limit, so what he can't push he can't lift. `liftable` in `lib/image-weight.ts` is that one limit. At heading density it takes about 82,000 px², e.g. a 150 px title. Words are lifted one at a time and never reach it.
- **How it shows** (`render/src/strain.ts`, one canvas in the document layer):
  - a hairline crack from the top edge at its weakest point, with a light lip and one short branch;
  - a slight bow, a faint sag along the body's top and bottom edges towards the crack.
  - Page text is never moved or redrawn (rule 1), so the flex is drawn, not applied to the page's letters.
  - There are no keys, bars or labels. A heavy heading gives no toast; a heavy image keeps its existing toast.
  - It comes in over 80 ms and fades out over 250 ms from wherever it reached. It's drawn only while something strains.
- **Where it cracks:**
  - **A pushed body:** the gap between letters nearest its middle, where bending is largest; a body in one piece, at its middle.
  - **A refused lift:** where his hand is, the grab point.
- **How long:**
  - **A lift** strains while E is held, at least 200 ms so a click shows it too. Nothing moves.
  - **A push** strains while the sim holds it.
- **Builds:** every build since the owner's 2026-12-24 decision (P2.md); until then preview only. `e2e/strain.spec.ts` proves it in the player build on a real article (below).
- **Tests:**
  - `render/test/strain.test.ts`: the timing, with fully gone within 300 ms of letting go; the crack stays inside the body and keeps its shape; one canvas, removed on destroy.
  - The lab's "Too heavy" room and `e2e/playtest.spec.ts`: STONE (521 × 165 px, about 101 kg) strains while E is held, doesn't move, and is clear within 300 ms of release (measured 259 ms).
- **Plants, each caught:** the heavy-text rule switched off; a 450 ms fade; a lift that never stops straining.
- **Not yet tested end to end:** the push path, Jay walking into a loose body over 96 kg. It's wired from the sim's existing `strain` (T3 covers the sim side).
- **For the architect:**
  - A carry limit for text is new. It uses the same 96 kg as images and the push limit.
  - The "flex" is drawn rather than bending page text.

## P2 B5a: dormancy in the sim (ADR-030) (2026-12-23)

- **What it does.** `packages/sim/src/physics/dormancy.ts`; off until the host calls `setDormancy`.
  - A whole island of sleeping loose matter gives up its bodies when four things hold:
    - every body has slept `dormantAfterMs` (1,000 ms, counted in steps);
    - nothing in it touches something awake, or holds up a body outside it;
    - Jay isn't touching it;
    - it's outside the live zone (`setActiveRegion`), unless bodies are under pressure.
  - Its compounds keep their ids, atoms, bonds and ledger entries. `atoms`, `matterAt` (phase "settled") and `compounds` report them from the recorded pose, so the ledger is identical (D1).
  - Events: `dormant` and `woken`, each with the compound ids.
- **Waking.** An island wakes when:
  - Jay's box, or an awake body's box, comes within `wakeMarginPx` (24) of it, checked before the statics so its floor exists that step;
  - or the host calls `wakeIn(box)`, for a strike, a grab or a changed source.
  - The whole island wakes, and `woken` lists it bottom up.
- **No pop: three findings, each measured.**
  - **Contact impulses.** Fresh contacts start with no impulse, so a woken stack sags while the solver finds its weight again: D3 measured 13.8 px/s. The record keeps each touching pair's impulses, keyed by matter (or the static's kind and id), and hands them back in the first `pre-solve` after the wake.
  - **Bullets.** Loose matter is a bullet, and Planck's time-of-impact pass treats a re-created bullet's resting contacts as impacts. A 5-high stack twisted a milliradian per step and wobbled at up to 39 px/s for 2 s. Woken bodies stay ordinary until they move faster than `hitSpeedMin`, checked before each solve. `placeProp` already leaves bodies non-bullet the same way.
    - I couldn't make this guard fail in a test: a 4 px piece falling at 1,700 px/s didn't tunnel without it.
  - **Statics.** Waking ran after `syncStatics`, so a woken pile had no floor for one step and fell 0.67 px. Waking now runs first.
- **Reclamation order** (`dormantReclaimOrder`): oldest, then farthest from Jay, then matter key. `dropDormant(island)` is for the host's L8 restore. An island never supports active matter: one that did couldn't go dormant, and anything active near it wakes it.
- **Tests (`sim/test/dormancy.test.ts`).**
  - **D1:** 40 words; bodies go to 0; the ledger is identical to 1e-6 px.
  - **D2:** Jay walking in wakes the pile before contact; no atom moves 0.5 px.
  - **D3:** a 5-high stack stays under 0.32 px/s for 10 steps.
  - **D4:** both cases: something awake rests on it, and inside the live zone.
  - **D5:** reclamation order.
  - **D7:** the sim side: a box wakes only the islands it meets.
  - **Determinism.**
  - **D9, the sim's side:** 200 seeds of piles, strikes, throws, wakes and Jay passes. The ledger never changes, a dormant compound never has a body, and runs replay exactly.
- **Plants.**
  - **Caught:**
    - no warm start;
    - bullets on wake;
    - wake after the statics;
    - no wake margin;
    - nearest-first reclamation.
  - **Not caught, by design or by limit:**
    - **The awake-neighbour check:** the support check holds D4 on its own.
    - **The pose fallback in `atomBox`:** Planck keeps a destroyed body's transform.
    - **Rebullet:** see above.
- **For the architect:**
  - **The record is not in typed arrays.** It keeps the compound objects the matter graph already had; dormancy adds per island a pose and list index per body, plus the contact impulses. D6's measurement belongs with the extension (B5b).
  - **"Each body created only after the bodies it rests on".** It's met in effect, since all exist before the next solve. The creation order doesn't change the result.
- **B5b, the extension:** the next section.

## P2 B5b: dormancy in the extension (ADR-030) (2026-12-23)

- **On in every build** since the owner's 2026-12-24 decision (P2.md); until then preview only. `ensurePhysics` calls `setDormancy` with the owner's cap, **2,000** dormant atoms (`DORMANT_ATOM_CAP`).
- **Each step.**
  - Before it: the live zone around Jay is the active region. Bodies count as under pressure from four fifths of the body room.
  - After it: past the cap, the oldest dormant island (then the farthest) goes home whole by cohort, through `restoreMatter(…, "cap")`.
  - While the drawn cap is 30, dormant atoms can't reach 2,000 in play. The e2e hook `setDormantCap` lowers it to test the path.
- **What the host sees of dormant matter (sim).**
  - `prop` answers from the record (`resting`, `sleeping`, `dormant: true`); so do `bounds`, `mass` and `bodiesIn`. So clearance and restore blocking (I6) still see it.
  - `carry`, `throwProp`, `placeProp` and `reattach` wake its island first.
  - `removeProp` forgets the compound from its island without waking the rest.
  - A grab of attached text wakes dormant islands within `wakeMarginPx` of the taken words (`takeAtoms`, decision 6).
- **At a cap (L8).** `pickAtCap` takes eligible dormant compounds first: oldest, then farthest, as before. Restoring a dormant one frees drawn atoms and rects, not bodies.
- **Status.** `props.dormancy` reports bodies, dormant compounds, dormant atoms and islands; each prop reports `dormant`.
- **Two findings from the browser.**
  - **Attached text is a sensor.** Loose words rest on the level's platforms, never on attached compounds. The pile on attached text in the sim tests lies on the floor through it. A grab is the only change that wakes nothing on its own, hence the wake in `takeAtoms`.
  - **Hinges.** A piece still hanging from the page by a hinge (B2) keeps its body, as decided.
- **Tests.**
  - **`e2e/dormancy.spec.ts`,** in the `e2e` project (the player build) and the `preview` project (the e2e-mode preview build), both in the PR and nightly jobs. On the Toaster fixture:
    - words broken and left go dormant, still drawn (one view per hidden range);
    - Jay dropped on one wakes its island;
    - a dismiss with dormant matter restores the page byte for byte (**D8**);
    - with the cap at 1, the oldest dormant words go home and what stays is still drawn.
  - **`cap-heal.test.ts`:** dormant first at a cap.
  - **`sim/test/dormancy.test.ts`:**
    - reads, wake on move, forget on remove;
    - the page's text changing by dormant matter (strike, take);
    - the **D9** fuzz now has a shelf of attached text with takes and strikes on it. Its invariant: no island that was dormant is still dormant within the margin of a word just taken.
  - The extension's unit tests run as a preview build, so the transaction tests (Layer 1) run with dormancy on.
- **Plants, each caught:**
  - no cap loop (3 atoms left against a cap of 1);
  - `removeProp` not forgetting dormant matter (crash at the cap);
  - `pickAtCap` ignoring dormancy;
  - no wake on a take (both the unit test and the fuzz).
- **Not done.**
  - **Drawing through the pooled renderer (decision 4).** It waits on B4's renderer choice (ADR-028); dormant words stay drawn by their own views.
  - **D6 memory** needs 2,000 dormant atoms, so it waits with it.
  - **D7 in the extension.** A layout epoch sends every loose piece nobody holds home through the same `restoreMatter` path the cap test covers. There's no dedicated layout-change test with dormant matter yet.

## Two load flakes, fixed (2026-12-23)

`grab.spec.ts:88` and PL8 (`planes.spec.ts`) failed about one run in four at 4 Playwright workers, before any dormancy work.

- **A real bug: one-way verdicts survived a put-down.** `propOnTop` judges once, when a contact begins, whether a prop is above a one-way line, and `host.onTop` keeps that verdict. `placeProp` moves a body with `setTransform`, and its contacts outlive the move. A heading as tall as the line spacing (26 px) rested on the upper line and was then put down on the lower one, with its top grazing the upper line. The upper contact kept "on top", pressed it from above, and Planck's time-of-impact pass woke it about 20 times a step, so it never slept, never settled and never healed. Under load it had reached the upper line before the put-down; without load it hadn't. `placeProp` now forgets the moved body's verdicts, which are judged again at the next pre-solve. A sim test reproduces it (`physics.test.ts`).
- **PL8's fallback assumed things the game doesn't promise.** The prop was put down inside Jay, so it stayed in Fore (I6) and passed the hole's line. The grab ran on the last step's ground state after a teleport. Sixteen kicks could fill the 30-drawn cap, so the fallback's grab was refused. The test now moves Jay aside before the drop, waits for steps after a teleport, and stops kicking with room left. Its check is unchanged.
- Both pass 80/80 at 4 workers (10/40 failed before).

## B4's measurement lane, ready for the reference machine (2026-12-24)
B4 measures at 30, 60, 120 and 200 drawn letters. The lane is built and run once on a 4-core cloud runner; the decision waits on the reference machine.

- **Run it:** `WEBWIZ_REFERENCE=1 pnpm --filter @webwiz/extension bench:letters`, twice (one run's game-frame p95 varies by up to half on the runner). About 7 minutes a run. The one-page report lands in `apps/extension/test-results/letters-benchmark/letters-report.md`, with each renderer's JSON beside it.
- **What it does** (`e2e/bench/letters.bench.ts`, a measurement lane, never a gate): the longest fixture at 1280 × 800, three renderers in turn: the release DOM renderer, and one preview build with the debris canvas off and on (ADR-028). After a warm-up visit to every paragraph, the drawn cap goes up through the four loads. At each, Jay kicks along five neighbouring paragraphs until the loose letters reach 90% of it (real kicks; no scripted breaks), then 20 more kicks are measured: frames between paints, the game frame, our layer's elements, and heap and DOM nodes after a collection. Dismissing must restore the page byte-identical.
- **Two limits are raised for it, in its builds only.** The physics body limit (150) and the pooled-hole budget (120 rectangles, `MAX_POOLED_HOLE_RECTS`) would cap the load near 120. `WEBWIZ_BENCH_CAPACITY=200` raises both through a compile-time `__BENCH_CAPACITY__`, 0 in every other build and refused outside e2e builds.
- **Kicks stay within about 1,500 px.** In the release build, loose letters go home when the live zone moves far away; kicking across the whole page sent 30 to 57 home at once.
- **The recommendation** (`letters-report.ts`, unit-tested and planted): a load holds only if it was reached and meets the proposed large-page targets (≥ 55 fps, game frame p95 ≤ 4 ms, no gap over 100 ms), and a renderer holds up to its first miss. The proposal is the highest load any renderer holds, ties to the release DOM renderer; nothing holding 30 keeps the cap at 30. The owner decides.
- **The cloud run (not the reference machine, so it decides nothing):** every renderer held 30. Fps stayed at 57–60 even at 200; the game frame's p95 passed 4 ms between 60 and 120 letters for all three.

## C2's large-page lane, ready for the reference machine (2026-12-24)
C2 needs the large-page targets measured on the reference machine. The lane makes that one command, beside B4's.

- **Run it:** `WEBWIZ_REFERENCE=1 pnpm --filter @webwiz/extension bench:large-page`, twice. The report lands in `apps/extension/test-results/large-page-benchmark/large-page-report.md`, with each fixture's JSON beside it.
- **What it measures** (`e2e/bench/large-page.bench.ts`, a measurement lane, never a gate): the release (p1) game on the three longest legacy fixtures at 1280 × 800.
  - Summon to playable, the median of five summons.
  - After a warm-up pass, two measured windows: a **tour** (he's placed on twelve paragraphs spread from the top of the page to the bottom, and runs and jumps on each, with the view following) and **damage** (B4's real-kick driver, 60 kicks, at the release drawn cap).
  - Each window: frames between paints, the game frame (`gameFrames`) and the pre-paint layout cost (`layoutFrames`) for the frames it covered, the longest gap, loose atoms and our layer's elements.
  - Dismissing after the damage must restore the page byte-identical.
- **The report** (`large-page-report.ts`, unit-tested, planted twice): every window against every proposed target (≥ 55 fps, game p95 ≤ 4 ms, pre-paint p95 ≤ 4 ms, longest gap ≤ 100 ms) and every fixture's start-up against 500 ms, each miss named. It decides nothing: the targets are the owner's to approve, and P3 A3 makes them gates.
- **The cloud run (4 cores, not the reference machine, so it decides nothing):** start-up met on all three (302–475 ms). Fps 57.7–59.9 and pre-paint p95 at most 4.0 ms everywhere. The game frame's p95 was 4.1 ms in two damage windows, and the longest gap 133–183 ms in four of the six. Each window includes his placement on a far paragraph with the view jumping there, as a player dragging the scrollbar would; those frames are kept, not filtered.

## P2 exit: strain and dormancy in the player build (2026-12-24)

- **The owner's decision 2 (P2.md):** B1–B5 are in `p1`. Letters and bonds (B1, B2) already were; this moves strain (B3) and dormancy (B5).
  - **Strain:** `createStrain` in every build, and `heavyText`: a word or heading too heavy to lift strains instead of lifting.
  - **Dormancy:** `setDormancy` with the 2,000-atom cap, the live zone as the active region, and reclaim past the cap.
- **Still preview only:** rules, images, paint, frames, structures and containment, the CSSOM watch, the debris canvas, and the `body` and `bake` piece renderers.

## The lab in every playtest build (owner, 2026-12-26)

- **Where:** every playtest ZIP, the player build (`p1`) included, carries the lab as the extension's options page. Release and e2e builds never do (`wxt.config.ts`).
- **Opening it:** the toolbar button on any tab that isn't Wikipedia opens it (`openLab` in `lib/sw/listeners.ts`; no new listener or permission). The keyboard shortcut stays the game's.
- **Rooms:** a `p1` build shows only the rooms whose matter is in it: kicking words, kicking letters, hanging words, letting go, falling, lifting, tidy up. A preview build shows all thirteen (`chambersFor` in `lib/lab-chambers.ts`). Since the redesign (`docs/plans/lab.md`), each room is its own page.
- **Checks:** each room has two or three named checks, each judged yes or no. The verdicts ride in the lab's own URL (`?results=words.1:y,…`), so they survive a room change and nothing is saved (rule 6). "Copy report" puts the build and every check's verdict on the clipboard.
- **The release-marker gate** (`tools/gates/physics-preview.ts`) still passes: none of the moved code carries a preview marker.
- **Tests in the player build:**
  - `e2e/strain.spec.ts` (new): on the Toaster fixture, a test-owned heading too heavy to lift strains while E is held, doesn't move, the strain is gone within 300 ms of letting go, and a dismiss restores the page byte for byte.
  - `e2e/dormancy.spec.ts`: its B5b tests now run in the `e2e` project too; the `bake` test runs in `preview` only.
- **Plants, each caught:** the strain gate put back (the strain test fails: no lift strain); the dormancy gate put back (the dormancy test fails: nothing goes dormant).

## Hanging words go dormant (ADR-030 amended, option A, 2026-12-30)

- **The architect's ruling (#279):** a hinge no longer bars dormancy. A word hanging by its hinge goes dormant once it has slept for `dormantAfterMs`, like any body.
- **As built (`sim/src/physics/dormancy.ts`):**
  - `mayRest` no longer checks for a hinge.
  - Going dormant, the island's record keeps each hinged body's hinge: the atom it holds by (the anchor's matter key) and 24 bytes in a `Float32Array`. Those are the anchor in the body's own frame (px), the angle its stops are measured from, its stop (NaN for none), its strength and a rope's length (NaN for a hinge). The hinge's static anchor goes with the body.
  - Waking, each body is rebuilt and its hinge re-made from the record (`host.rehang`, `hinges.ts`) before the island's first awake step. It keeps the same pivot, angle, stops and strength. The friction torque is recomputed from the body's mass.
  - While dormant, `physics.hinge(id)` reads the record, so the word still reports as hinged.
- **Tests (`sim/test/dormancy-hinges.test.ts`):**
  - D10: it goes dormant, one body fewer, its atoms where they were, still on its hinge.
  - D11: it wakes at the same pivot (within 0.5 px) and angle (0.5°), with no pop (D3's bound). Its strength holds and it still stops at 170°.
  - D12: a word on a hanging word (held level by a stiff hinge) goes dormant with it and wakes after it, bottom up.
  - D13: reclaimed at a cap, it drops whole with no hinge left.
  - Loose words: on a support, he stands on a loose word's end and walks across it, and it holds (`seesaw.test.ts`). In `sim/test/pieces.test.ts`, a tilted word set down on the floor holds; dropped from 60 px it sheds the same letters as P2 calibrated.
  - Planted: waking without re-making the hinge fails D11 and D12.
- **The lab, Hanging words, check 5:** "Left alone, it goes dormant, and still hangs when Jay comes back". It reads the bodies just before and after it went dormant, and when it wakes, how far its pivot moved and how far it turned. The pivot is the hinge instrument, so it reads only in a preview build. A `p1` build shows "?" for it.

## P3 A1 step 1: strike zones (2026-12-31)

- **What it does.** Beside Jay's live zone, each fast body (at most 2, at 60 px/s or faster) gets a zone: its 0.3 s sweep plus 24 px. Words in it are attached matter, so a blow far from him meets the words it would meet beside him. Code: `apps/extension/lib/pieces/strike-zones.ts`; tuning `DEFAULT_STRIKE_ZONES` in `content` (not in `PiecePhysics`). The record is in `docs/plans/P3.md`, "A1 as built".
- **The solver's capacity.** `maxPieces` in the solver stays the attached-atom capacity (T2). The extension now passes it his zone's cap plus every strike zone's (`awakeCapacity`, 108), and keeps 60 as his zone's own cap. The sim is unchanged.
- **Tests.** Unit: `apps/extension/test/strike-zones.test.ts`. End to end: `e2e/matter-everywhere.spec.ts`, with a plant (`strikeZones: 0` makes the far throw break nothing).

## P3 A1 step 2: the page's matter record (2026-12-31)

- **What it does.** `apps/extension/lib/pieces/matter-index.ts` holds every plain word on the article's text lines (box, block, start, end, line; 32 B a word). It is built a 2 ms slice at a time after the frame, once he is playing, and zone reads take recorded lines from it. Full record in `docs/plans/P3.md`, "A1 as built".
- **Measured.** United States: 21,708 words on 3,866 lines, 741 KB, about 300 ms over about 150 slices. The budget is 4 MB. The start-up and frame-budget gates pass.
- **The sim is unchanged.** The record holds attached matter with no bodies. Bodies still wake only in his zone and strike zones (step 1).

## P3 A2: L7 stage 2, local reconciliation (2026-12-31)

- **What changes.** A layout epoch no longer restores every loose piece. A block whose lines all moved together (a late image above it) is rigid: its breakage stays, and its loose pieces at rest move with it, re-stamped to the new layout. Everything else is restored by cohort, as at stage 1. Full record in `docs/plans/P3.md`, "A2 as built".
- **Sim.** `PropState.pocket`: the block whose pocket holds a Back piece, so the epoch knows what it rests on. Nothing else in sim changes.
- **Counters.** `props.epochs.reasons` says why each piece was restored; `stale` counts loose pieces whose sources no longer check.

## P3 B1: rules as matter (2026-12-31)

- **What it is.** A horizontal rule (an `<hr>`, or one painted top or bottom border) is a row of segments along its painted length: about 24 px each, 2 to 16 (`RULE_MATERIAL` in content). The preview's three fixed thirds are gone.
- **The laws, no rule code.** The segments are one group, as a word's letters (L3): the page holds the whole rule, and the segments weld to each other. It is progressive matter, so a blow that beats the attachment peels it, and the hinge rule (P2 B2) hangs it from the edge farthest from the blow. The sim has no rule branch.
- **Thickness sets mass and strength.** Mass and attachment go by area. A weld goes by its segments' mass times their thickness, so it grows with the square of the thickness.
- **Materials (owner, 2026-12-31: "very flexible, very brittle, break in three parts, break in two").** Each rule is made of one material, picked by a stable hash of its element, so the same rule is always the same material. The shares on a page go by `weight`:
  - **Glass** (3): brittle. Its crack runs on, so a thin rule shatters into 5 to 8 uneven pieces.
  - **Wood** (5): tough. It snaps in one or two places, so 2 to 4 pieces, and a thick one holds and hangs.
  - **Wire** (2): flexible. It snaps at most once; from 2 px it comes off whole and hangs.
- **Each material has three numbers:**
  - `cohesionSpeed`: weld strength, on the run's bending scale (load × px of lever).
  - `crackCarry`: brittleness, the share of the load that runs on past a break, levered from the break. This is a new, optional `MatterMaterial` field. Absent (words, every other kind) means 0, and the first break on a side ends the crack, as before.
  - `flaw`: each weld is up to this share weaker or stronger, by a hash of its place on the rule, so breaks land where the rule is weak, not at equal parts.
- **Calibrated on Jay's kick** (`apps/extension/test/rules-matter.test.ts`, through `measureRule` and `matterOf`):
  - The materials come in their shares and never change for a given rule.
  - On the same thin rule, glass makes more pieces than wood, and wire at most two.
  - Glass's crack runs on; with `crackCarry` 0 it breaks once, next to the boot.
  - Wood rules break in different places; without flaws they all break alike.
  - For every material, a thicker rule makes no more pieces, and 4 px wire hangs whole.
  - Without flaws, a mirrored kick mirrors the result.
  - Planted: a crack that never runs on, 2 tests fail; no flaws, 1 fails; one material for every rule, 5 fail.
- **Bending.** A flexible rule that hangs from its hinge is still one rigid body. A bend between segments needs a joint between bodies, which the laws don't have yet. That is the next step and needs its own ruling.
- **Still preview.** Rules stay behind `__PHYSICS_PREVIEW__` until their mask passes the five-point proof, which is its own PR.

## P3 B2: the seesaw (2026-12-31)

- **No seesaw code.** A B1 rule that came off the page whole is one rigid body of welded segments. Put across a narrow support, it tips under Jay's weight (ADR-029, decision 5) and under what rests on it.
- **What it took: three fixes to the laws, none for seesaws.**
  - **His weight counts in a loose body's fracture (L3).** The fracture balances the impulses on a body in a step, but his weight is a force, not a contact. It saw the support push up against him with nothing pressing down, and bent the rule apart. Now his weight is one of its loads, where his feet press.
  - **A bond fails by bending or by impact, never by steady contact under load (architect, on #327).** The letters' axial yield (`looseAxialSpeed`, glyphs that slide apart along a word, P2) loads a weld only from an impact: a contact that begins closing at `hitSpeedMin` or more (its speed at begin-contact, before the step's forces; pre-solve's velocities already carry his weight), or a strike. The support's friction under him had pulled a rule's welds apart at 8× their bending load, and split a loose word under him.
  - **Loose words under him (architect, on #327, solver rebound).** Three changes, all to the laws:
    - A steady load spreads over the atoms touching the support, by contact width × the load above each atom. Touch is read from the shapes, because a compound is often one fixture and its manifold gives one point at an end. Impacts keep their real points.
    - An impact needs a real gap: the two bodies were more than `impactGapPx` (4 px, content) apart within `impactGapSteps` (8) steps before the contact begins. Otherwise the contact is steady and can't make the letters' axial yield. The solver's rebound under his weight re-touches within a pixel or two.
    - His weight ramps on over 6 steps (ADR-029, decision 5, as built). A sleeping loose body isn't checked for bending under him, because its support's push isn't solved while it sleeps.
  - **Word planks stay brittle (the architect's fallback (c)): seesaws are rules only.** On the 40 px support, with him at one end for 1 s, pieces after:

    | Letters | 8 | 12 | 16 | 24 |
    | --- | --- | --- | --- | --- |
    | 10 × 18 | 1 (doesn't tip) | 5 | 4 | 8 |
    | 14 × 24 | 3 | 4 | 6 | 4 |
    | 20 × 32 | 4 | 6 | 6 | 10 |
    | 26 × 44 | 4 | 6 | 6 | 9 |

    They fail by bending: a word over a fulcrum is a lever, and P2's letter tuning stays. A dropped crate splits every word plank, as an impact.
  - **A rule's weld fails by bending only.** Rules don't take the letters' axial yield even for impacts: a tipping rule's end meets the floor faster than `hitSpeedMin`, and that number was never calibrated for rules (restored, 4 seesaw tests fail).
  - **A solid that a prop lies over isn't between him and the prop.** On a slope, his flat-bottomed box dips a pixel or two under the surface on its low side. Beside the support's corner, that made the support a wall. Over the corner, the no-crushing clamp stood him on the support and let the rule go, and he fell through it. Now he rises onto the corner instead of stopping, and he stays on the rule while the support holds his box out of itself. The box never overlaps a solid (B4-01/B4-02).
- **Tests.**
  - `apps/extension/test/seesaw.test.ts`, on a rule made as the game makes it (`measureRule`, then `matterOf`):
    - T9 for rules: it tips toward his end within 0.5 s, and back when he walks past the fulcrum.
    - Without his weight, it stays level.
    - Wood and wire of every thickness, and 4 px glass, hold him whole and tip.
    - Glass of 1 to 3 px snaps under him.
    - Three crates on an end lift the other end; over the support, they don't.
    - A 16-letter word on a wide support holds itself, and him at its middle and at one end. A body-text word across the 40 px support snaps under him.
    - Landing on the high end from 200 px throws a word off the low end, more than 60 px up, identically twice; without his weight, nothing is thrown.
  - `packages/sim/test/jay-weight.test.ts`: on a 4 px prop tipped over the support, he walks across the fulcrum without stopping or letting go, and the other end goes down.
  - Planted:
    - no weight in the fracture: the thin-glass test fails;
    - the letters' axial yield on rules: 4 fail;
    - steady contact shearing a bond (the old path): the loose-word test and the set-down case fail;
    - the side wall: 2 fail;
    - the clamp letting go: 2 fail.
    - `impactGapPx` 0: the 16-letter word under him fails.

### #271: resting bullets and Jay's rest (as built, 2026-12-31, in group Q)

- **A slow body is no bullet.** After each step a loose body slower than `hitSpeedMin` stops being a bullet (`restIslands`). Pressed into another body, a resting bullet got a time-of-impact event every step, and Planck 1.5's `setAwake(true)` resets the sleep timer even on an awake body, so it never slept. Sim test `rest-bullet.test.ts`: a letter under five words (6 high) sleeps within 2 s of coming to rest, with 170 timer resets in 5 s; keeping the bullet flag gives 635 resets, and the stack never comes to rest within 8 s.
- **Made fast, a bullet again before the move.** As before, `rebullet()` runs before each solve. New: a body struck in the solve itself, by one already touching it, is made fast and moved in that same step. Planck reports post-solve between the island solve and its time-of-impact pass, so it becomes a bullet there (`rebulletStruck`), and that step's continuous collision stops it. Tests: a resting 4 px "l" struck at the throw cap, 10 px from a 2 px loose post, never ends up wholly past it, whether struck from 30 px or by a body touching it. Without the post-solve hook, the touching case passes through; without either, both do. Against a 2 px stone wall it stops at the wall (Planck's continuous collision with static bodies doesn't depend on bullets). `pnpm test:tunneling` passes.
- **Jay's rest, as data:** `PropPhysics.jayRestSpeedPx` (1 px/s) and `jaySamePlacePx` (0.05 px), in content.
- **Not done (Architect, P3 A2):** the 1-in-56 hinged pile that jitters against an attached word. It gets its own rest test in P3 A2; until then, watch the nightly.
- A 10-high tower of words, which slept as bullets, now leans a little more each second and topples after about 10 s. That's real motion, not timer resets (none after 6 s): bullets had stiffened it.

## P3 B3: borders and frames (2026-12-31)

- **A frame is one compound of side segments.** Each border side is a row of segments, as a rule is (`ruleSegmentCount` along it). A horizontal side owns its corners, in its end segments; a vertical side lies between them. The segments bond where their edges touch (`paintBonds`): along each side, and at a corner where two sides meet. Unrelated edges never bond: a top and a bottom border share nothing.
- **Held by the page, side by side.** Each side is its own attachment group. One material for the element (`ruleMaterialOf`), its thickness setting strength, as for rules.
- **Hinges by material.** A new `hinges` field on `RuleMaterialSpec`: wood and wire leave what broke off hanging at its break (P2 B2's hinge, one per blow); glass snaps clean. This applies to rules too, so a glass rule no longer hangs.
- **Masks.** The nine-slice image grows from 3 × 3 to (across + 2) × (down + 2), one pixel per segment, so a hole covers only the part of a side that left. One-sided borders use it too, behind the same CSP probe; without the image, borders stay page.
- **Collision.** A segment's hole cuts only its span: `rule-span` for thin horizontal sides, the new `solid-span` for the others (the level cuts the solid along its long axis).
- **Removed:** U3.3's support network for frames (`frame-support.ts`). Corner bonds and the page's hold do its work now.
- **Refused (stay page):** dashed or dotted sides, rounded corners, box shadows, border images, sides painted unlike the rest, and table cells (merged borders).
- **Measured, Jay's kick into the middle of the left side of a 200 × 160 frame, flaw-free (`frames-matter.test.ts`):**

  | Material | 1 px | 2 px | 4 px |
  | --- | --- | --- | --- |
  | glass | the struck side shatters (8 cuts), the far side stays | 5 cuts, the far side stays | holds |
  | wood | 2 cuts, the piece hangs | 2 cuts, hangs at a corner | holds |
  | wire | 2 cuts, hangs | comes off whole | holds |

- **Plants, each failing its tests:** no corner bonds; one segment a side; `hinges` always true (glass hangs); no corner hinge, no crack carry and every corner hinging in the sim (`frame-graph.test.ts`); no span pieces (`holes.test.ts`).

## The kick's boot and a row held by stone (2026-12-31, the architect on #305)

- **What broke.** Energy test, seed 5, on the stack merged with Q. The kick's boot, a kinematic body, drove two letters at 705 px/s into a row packed against the page's right side. Two steps later the solver gave that overlap back: the row's lightest letter left at 165 px/s against a bound of about 91. That is its body velocity, not a position jump read as speed: it moved −2.7 px in the step at −163 px/s. Over 40 seeds, 3 failed (5, 34, 40).
- **The fix, at the cause.** This is triage ruling 4's rule, applied to the boot. Its pre-solve already turned its push off into a body touching stone (`heldByStone`). Now it also checks the row: when the row it would drive this step reaches stone (`rowHeldByStone`, Jay's `chainBlocked`, shared on the host), its kinematic push into the row is off for that step. The kick's L4 impulse, the strike, is unchanged. Planck's correction settings stay at their defaults.
- **Refused:** extending the boot's bound past the kick (it loosens a gate); more solver iterations plus a pinned seed set (it passes by luck).
- **Tests.**
  - Seed 5 passes the unchanged watcher, and 40 seeds pass unchanged, on group/q and on the stack merged with Q.
  - The audit's row against the wall (q3-combined, both directions) passes.
  - Planted: without the row check, seed 5 fails on the merged stack.

## An overloaded hinge gives way (as built, 2026-12-31, the architect on #305)

- **What broke.** back-forward:126 failed about half the time on P3 A with Q. A 252 px picture lay 3.04 px inside a hinged word, past Planck's position tolerance (3 linear slops, 0.48 px). The hinge held, under its strength (reaction 269 against 506). So the island's position check never passed, and the pile never slept.
- **The law (option 1).** A hinged word comes off its hinge when another dynamic body overlaps it past that tolerance for `hingeYieldSteps` steps in a row (15, `LETTER_PIECE_PHYSICS`), while the hinge is either at its limit or carrying that load. Carrying it means a reaction over 1.1 times the word's own weight per step.
  - It breaks by the normal break path: `unhook`, the cut event, no added impulse.
  - Static matter never counts, and neither does a rope.
  - Absent or 0: hinges never yield this way.
- **Refused for now:** option 2 (P3 A2).
- **Tests (`sim/test/hinge-yield.test.ts`, with the shipped tuning and a 0.3 rad stop for the shelf).**
  - A heavy picture half on a shelf word yields 15 deep steps after its first one (exactly 14 steps after the one-step setting), by one cut, and the pile sleeps.
  - Planted: with no yield, the same pile never sleeps in 1,500 steps.
  - A light picture resting within tolerance keeps its hinge, even with a one-step setting.
  - Mirrored, the same holds. The picture rests within 6 px of the mirror, since Planck is not mirror-exact.
  - A word pressed about 3 px into a stone block at its limit keeps its hinge.
  - Planted: dropping the dynamic-only check fails the stone case, and returning no yield fails the yield and mirror cases.
  - back-forward:126 passes 10 of 10.
- **Seen, not changed:** with a 0.05 rad stop, a lone shelf word can sit just past its stop, outside the joint's angular slop, and never sleep. The shipped stop is 170°, where a hanging word is never at it.
