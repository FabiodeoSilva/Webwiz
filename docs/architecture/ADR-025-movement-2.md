## ADR-025: Movement 2.0, the move set and its keys

**Status:** Accepted (owner chose the keys, 2026-12-10) · **Date:** 2026-12-10 · **Deciders:** Project owner, architect
**Amends:** ADR-024 decision 1 (the key table: C no longer recenters). Plan: `docs/plans/M2.md`, track B. Read with `pnpm doc "ADR-025"`.

### Context

The owner's bar for movement: "extremely fun and addictive, like Mario: snappy, acrobatic; easy to learn, hard to master." ADR-023 sketched the moves; M2 track B builds them one at a time with a feel check after each. ADR-024 set one meaning per key, and S is drop-through only, so the new moves need their own keys.

### Decision

#### 1. Keys

| Input | Action |
|---|---|
| Shift (hold) | **Sprint**: a faster top speed while held, on the ground and in the air you jumped into at sprint speed |
| C (hold) | **Crouch**: a shorter box, slower walk; can't stand up under a line |
| C while sprinting | **Slide**: a low, fast slide that slows to a crouch |
| Toward a wall while falling | **Wall slide**: a slower fall (no key) |
| W / Space during a wall slide | **Wall jump**: away from the wall |
| Falling past a ledge | **Ledge grab**, automatic; **W** climbs up, **S** lets go |
| H | **Recenter** the camera (moved from C; also in the pause menu) |
| T | **Next target** (moved from Tab, owner change after B2: Tab is the page's while playing; Space stays jump) |
| K | **Keys card**: every key and what it does, opened and closed while playing, without pausing; a "K: controls" hint sits in the top right corner |

Everything else in ADR-024's table is unchanged. The controls card and locale texts follow.

#### 2. Walls and ledges

- **Walls** are solids' sides (images, framed boxes, the infobox frame) and the window's left and right edges. Text lines and one-way platforms aren't walls.
- **Ledges** are a solid's top corners and the ends of a line or thin rule the wizard can stand on, when the gap beside them is wider than the wizard.
- Wall jumps alternate freely: a shaft between two walls can be climbed. A short lock (tuning) stops the wizard from re-grabbing the same wall in the same instant.

#### 3. Feel rules

- **Every value is tuning** in `content/tuning.ts`, with a tuning-panel slider: sprint speed, crouch speed, slide distance and friction, wall-slide speed, wall-jump angle and lock, ledge reach, coyote time, jump buffer, acceleration and stopping.
- **Input forgiveness:** coyote time and jump buffering apply to wall jumps and ledge climbs too.
- **Double jump** (`airJumps`) defaults to 1 from B3; a wall jump or a ledge grab gives the air jump back.
- **Determinism:** all of it is `sim` code, tests first; the controller stays kinematic (ADR-007). The tunneling suite runs on every track B PR.

#### 4. Representation (adversarial review R2-05, owner rulings 2026-12-15)

The wizard's movement state is **four independent dimensions plus timers**, with a constraint table, not loose flags and not one large enumeration. Every move from B2 on is built on it; B1's and B2's flags are folded into it.

**Dimensions**

| Dimension | Values | Replaces |
|---|---|---|
| `contact` | `{ kind: "ground", surface }` · `{ kind: "wall", side, surface }` · `{ kind: "ledge", side, surface, corner }` · `{ kind: "air" }` | `onGround`, `ground`, `wall`, `wallSide`, `ledge` |
| `posture` | `"stand"` · `"crouch"` | (new, B4) |
| `locomotion` | `"walk"` · `"sprint"` · `"slide"` | `runHeld` as the speed state (B4) |
| `hands` | `"empty"` · `"carrying"` (read from props; the controller never sets it) | (read-only) |

`surface` is a stable reference to the level's surface or prop (its id), never a copy of its geometry: each step re-finds it, so reflow moves the contact with it. **Timers stay numbers beside the dimensions:** `coyote`, `wallCoyote`, `jumpBuffer`, `airJumpsLeft`, `wallLock`, `ledgeLock`, `droppingThrough`, `droppingProp`.

**One contact at a time, by precedence:** ground over ledge over wall over air. Standing against a wall is `ground`; a wall only matters in the air.

**Constraints: the only legal combinations**

| `contact` | `posture` | `locomotion` | `hands` |
|---|---|---|---|
| ground | stand | walk, sprint | either |
| ground | crouch | walk (crouch-walk), slide | either |
| wall | stand | walk | either (owner: wall jump while carrying) |
| ledge | stand | walk | either (owner: ledge grab while carrying) |
| air | stand | walk, sprint (kept from a sprinting jump) | either |
| air | crouch | walk: only until there's room to stand (B4-02, as built) | either |

Also: `slide` needs ground contact, crouch, and is entered only from `sprint` (owner: slide from a sprint). `stand` needs headroom: releasing C under a line keeps `crouch` until there's room. A test-only `assertLegal(wizard)` checks this table after every step of every `sim` test.

**Transitions**

| From `contact` | Input or event | Result |
|---|---|---|
| ground | W (go up) | Jump: `air`, coyote spent |
| ground, on a one-way line or a prop | S (go down) | Drop through that surface: `air`, `droppingThrough`/`droppingProp` set |
| ground | C (go low) | `crouch`; with `sprint`, `slide` |
| ground | Shift (go fast) held | `sprint` (stand only) |
| ground | walked off the edge | `air`, coyote starts |
| air | W | Wall jump if `wallCoyote` > 0; else air jump if `airJumpsLeft` > 0; else buffered |
| air, falling, beside a ledge in reach | (none), or toward the ledge's side | `ledge`, still, air jump restored, unless S is held or `ledgeLock` > 0 |
| air, falling, beside a ledge in reach | away from the ledge's side | stays `air`: no catch (B2-02, owner) |
| air, falling, pressing toward a wall | (none) | `wall` slide |
| air | landed | `ground`; a buffered jump fires |
| wall | W | Wall jump away: `air`, `wallLock` starts, air jump restored |
| wall | stop pressing toward it, or landed | `air` or `ground` |
| ledge | W | Climb: `ground` on the ledge's surface |
| ledge | S | Let go: `air`, `ledgeLock` starts |
| ledge | A or D away from the wall side | Nothing (no accidental let-go) |
| any | the surface named by `contact` disappears (grabbed, a hole, a rescan) | **Only that contact** clears: ground → `air` with coyote; wall or ledge → `air` without coyote. Posture and locomotion follow the constraint table (in the air, `crouch` becomes `stand` once there's room) |
| any | another surface disappears | Nothing |
| any | moved by hand, or a reflow that loses the surface | `air`, every contact and lock cleared |

**Simultaneous inputs in one step:** one action per keydown, never two. On a ledge, S beats W (letting go is the safe choice). On the ground, W beats S. During `wallLock`, horizontal input is ignored. A keydown buffered as a jump is spent once, by the first rule above that uses it.

**Chords vs. context (one key, one intention):** holding Shift ("go fast") while pressing C ("go low") is allowed because the result is both intentions at once: a slide. A combination whose result is neither key's intention isn't allowed (round 2's crouch + E = put down).

**Tests:** a pairwise `sim` test walks every legal combination × every input in the table × every surface event (its own surface disappears, another surface disappears, reflow, manual move) and checks the result row and `assertLegal`. Named cases from the review: jumping right after a wall jump; a ledge grab while carrying; crouching on a moving prop; standing up under a line; sliding over a word hole's edge; a ledge whose element is grabbed away; reversing during `wallLock`; dropping through while standing on a prop.

**Feel:** every track-B playtest build carries all earlier moves, and the owner judges the whole set each time; B5 is a full-set session.

*As built (B2, 2026-12-15):* `sim/src/world.ts` holds `contact`, `posture`, `locomotion` and `hands` on the wizard; `posture` stays `"stand"` and `locomotion` `"walk"` until B4, and the caller sets `hands` from props before each step. `groundOf`, `onGround` and `wallOf` read the contact; `detach` is "moved by hand", and a rescan keeps a ground, wall or ledge contact only if the new level has one where he is. Choices made in building it: (1) the last wall's side stays as `lastWall`, memory for `wallCoyote` and `wallLock` (by then the contact is `air`, which has no side); (2) a ledge's `corner` is the end's x and top, so a line with two ends can be told apart; (3) ~~a hole's cut edges aren't ledges~~ *superseded by B2-04, below*; (4) catching a ledge spends any coyote time, so a ledge that goes leaves him in the air without it.

*As built (B2 review rulings, PR #135):*
- **B2-01:** a fresh jump press always counts in the step it arrives, even with `jumpBuffer` 0; the buffer only extends it. This holds for every jump: ground, wall, air and the climb.
- **B2-02 (owner):** falling past a ledge while pressing away from its side doesn't catch it; pressing toward it, or neither way, catches; S still skips. A catch also needs the ledge passed during the step (its top below his top at the step's start), so a ledge he's already level with isn't caught: that's where a lost ledge leaves him.
- **B2-03 (owner):** props have no ledges in B2. A thrown or placed prop is ground to stand on (ADR-023, decision 3) but never a ledge or a wall; props as movement surfaces come in B6, after B5.
- **B2-04:** a hole at least as wide as the wizard has a ledge at each cut end, and he hangs inside the hole; a narrower one has none (it's walked over or fallen through, ADR-023). The test for "too narrow" is any other piece of a line at that height within his width of the end, the same rule as two lines end to end.
- **B2-05:** a ledge's identity is its source element and edge (`edge` on the ledge contact), not its coordinates: a text line's end is its block and the character at that end; a solid's or rule's corner is its element (`source`, a number per element that the scanner keeps across rescans and shares between the article's scanner and the rest's). A rescan finds the same element's same edge wherever the reflow put it and moves him with it, still hanging; an element that's gone, or a different element at the same coordinates, leaves him falling. A surface with no known element (a bordered box's side solids, before the scanner names them) can't be followed and drops him. Ground and walls still re-find by position: a wall is re-found from the held direction every step, and ground has the character anchor.
- **B2-06:** the hang has its own pose (`hanging` on the placeholder: arms up to the ledge's top), and a climb is drawn as an 80 ms ease (`render/climb.ts`, `CLIMB_MS`) from the hang to the top. The sim climbs in the step the press arrives, so input is never delayed; only the drawing catches up.
- *As built (B4, 2026-12-15):* Shift (either) is `sprint` and C is `crouch` in `content/bindings.ts`; the game sends `{ t: "sprint" }` and `{ t: "low" }` commands (`low`, since the existing `crouch` command is the down key that drops through). On the ground, C held crouches (the box becomes `crouchHeight` tall, feet where they were) and from a sprint faster than `crouchSpeed` it slides; letting go of C stands up only with headroom: no solid and no line between his crouched top and his standing top. Shift held sprints at `sprintSpeed`, standing only. A slide ignores steering, slows by `slideFriction` and ends as a crouch-walk at `crouchSpeed`, or at once against a wall; letting go of C or Shift doesn't end it early. A jump stands him up first, and only if no solid is in the way (a one-way line isn't: he jumps up through it); a jump from a sprint or a slide is a sprint in the air, at sprint speed until he lands. Off the ground he stands (a crouch grows upward, feet fixed) and a slide becomes a walk; walls and ledges are walk only; a sprint off an edge is kept. A hand move (`detach`) clears the sprint too. Four tuning values with sliders and labels: `sprintSpeed` 420, `crouchSpeed` 110, `crouchHeight` 26, `slideFriction` 500 (a slide of about 160 px). The placeholder draws crouched and sliding poses at the box's height. Tests: `sim/test/sprint-crouch.test.ts` (the three named cases B4 owed: crouching on a moving prop, standing up under a line, sliding over a word hole) and `sim/test/pairwise-b4.test.ts` (crouch, sprint, slide and a sprint in the air × none, W, S, C down and up, Shift down and up × the six surface events, with the box height checked each time).
- *As built (B4-01, B4-02, review of 277e4b8, 2026-12-16):* one clearance check (`clearance` in `sim/src/world.ts`) for every growth of his body: standing up, a ground or air jump from a crouch, standing up in the air, and the climb (the ledge catch uses it too, so a ledge with no room on top isn't one). A standing-height box: no solid in it, and no line across the part he grows into (lines are one-way: moving up through one is fine, growing into its underside isn't). This replaces "a jump stands him up through a line" above: crouched under a line, a jump does nothing, as under a solid. A ground jump (or a coyote jump) refused for lack of room does nothing; it never falls through to the air jump. Leaving the ground crouched with no room, he falls crouched (`air` + `crouch` + `walk`, added to the table) and stands up as soon as there's room; crouched in the air he takes no wall and catches no ledge. `assertLegal`'s setup also checks the structural invariant after every step of every sim test: his box overlaps no solid, and the part that grew crosses no line. Tests: `sim/test/b4-review.test.ts` (five named cases and 1,000 seeded random movement sequences, the invariant checked every step); each fix planted and caught.
- *As built (P3 B2, the seesaw, 2026-12-31):* on a tipped thin surface (a rule across a support), his flat box's low corner dips under it. Over a support's corner he steps onto the corner and stays on the surface (`liesOver` in `sim/src/world.ts`: a solid the surface lies over is neither a wall nor a floor for him). His box still never overlaps a solid. Test: `sim/test/jay-weight.test.ts`, "on a thin rule tipped over the support's corner, he walks across the fulcrum on it".
- **B2-07:** every tuning field has a `tuning_<field>` label in the locale file; `apps/extension/test/tuning-labels.test.ts` checks it. `assertLegal` (`sim/test/support/legal.ts`) runs after every `step` of every `sim` test, through the Vitest setup file. The pairwise test is `sim/test/pairwise.test.ts`; the named cases are `sim/test/review.test.ts`, three of them todo until B4 brings crouch and slide.

### Options considered

| Option | Why not |
|---|---|
| Mario style: hold S to crouch, S + jump to drop through | S would do two things, against ADR-024's rule |
| No sprint key, speed builds while running | Fewer keys, but less control; the owner asked for varying speeds |

### Risks

- **Windows Sticky Keys:** pressing Shift five times opens a system dialog. Holding Shift is safe; the controls card says "hold".
- **Shift with other keys** (Shift+Tab, Shift+click) keeps no extra meaning in the game.

### Action items

1. [ ] B1 wall slide and wall jump · B2 ledge grab · B3 double jump on · B4 sprint, crouch and slide · B5 snap (M2 plan, track B), each after the owner's feel check on the one before.
2. [x] The controls card, locale texts and the pause menu's recenter entry with B1.
   - **As built (B3):** the controls card lists "Double jump" on the jump keys.
   - **As built (B2):** the controls card lists "Ledge" on the jump keys.
   - **As built (B1):** H recenters (C is free until B4); the pause menu's "Bring the camera back" sits before Dismiss; the controls card lists "Wall jump" with the jump keys.
   - **As built (keys card):** K opens and closes the keys card (`render/keys-card.ts`) with the same rows as the pause menu's Controls; the game plays on underneath, and the corner hint hides while the card is open.
