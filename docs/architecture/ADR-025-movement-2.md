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
   - **As built (B2):** ledges are caught only while falling, when the wizard's side is within `ledgeReach` (10 px) of the end and his top crosses its top; he hangs beside it, top level with it. A line end counts only when no other surface at its height lies within his width beside it, so a hole narrower than he is has no ledges, and one wider does: dropping into a wide hole catches its edge unless down is held. A corner with a solid on it, or with no room to hang beside it, isn't a ledge. Jump climbs (a jump buffered before the catch climbs at once; hanging counts as ground for coyote time), down lets go and no ledge is caught for `ledgeLetGoLock` (0.25 s); a ledge that goes (a hole, a rescan) lets him fall. The controls card lists "Ledge" on the jump keys.
   - **As built (B1):** H recenters (C is free until B4); the pause menu's "Bring the camera back" sits before Dismiss; the controls card lists "Wall jump" with the jump keys.
   - **As built (keys card):** K opens and closes the keys card (`render/keys-card.ts`) with the same rows as the pause menu's Controls; the game plays on underneath, and the corner hint hides while the card is open.
