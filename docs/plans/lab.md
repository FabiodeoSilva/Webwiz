# The lab redesign

The owner approved mockup draft 9 on 2026-12-27 ("Ok, lets say I approve. Lets move on to implement it."). This plan builds it in five small PRs. The lab is the options page of playtest builds only (`docs/plans/physics.md`, "The lab in every playtest build"); release and e2e builds never carry it.

## What the owner asked for

- **Feel:** minimalist, elegant, modern, tranquil; a subtle desert night; diegetic; no harsh interface, no purple.
- **Structure:** first separate rooms with a menu; since 2026-12-27, one horizontal walk toward the horizon, its sections marked by faint cream beacons that rise from below the sand, with the same list to jump to a section (see "The walk").
- **Numbers on everything:** hitboxes, weights, speeds; slow motion.
- **The glove:** the mouse puts it on at a hook, then picks up, breaks and throws with the same physics as Jay; it hangs back up. Lab only.
- **Controls:** every quality of Jay and the glove on sliders, switches and buttons (no rotary knobs).
- **Sound:** a quiet night wind, shipped inside the build (rule 12).
- **Motion tools:** bones, onion skin, trails, a timeline to scrub.
- **Later:** the same style in the game's other screens.

## The look

The owner approved draft 9, then asked to bring it closer to draft 1 (2026-12-27): mostly sky, numbers on the things, rooms named.

- **Backdrop** (`lib/lab-sky.ts`), outside the article the game reads: draft 1's night palette, a crescent moon, two small constellations each named in italics, the glove on its hook at the room's foot, two dunes with moonlit crests, a ground lighter than the sky with ripples and wind threads, a faint drafting grid, a ruler and height scale in metres on Jay's scale (`JAY_M_PER_PX`). Stars twinkle and the wind drifts unless the player prefers reduced motion. The room's walls barely show; its floor is the sand's colour.
- **Room list:** every room by number and name, always in view, with ✓ or ✗ once its checks are judged; the real article; Try again, Summon or Dismiss, and "?" for the keys.
- **Scene notes (draft 1):** the next check's hint in italic serif in the sky; dashed hitboxes round each specimen until a piece comes off it, and round each live piece (brass), turned with it, from the game's status (`lib/lab-boxes.ts`); the plinth's height under it. A Hitboxes switch in the panel turns the boxes off.
- **Tag:** what Jay is aiming at, by name, with its size in metres and px, on a small cream card under it.
- **Panel:** folding sections; a folded one says what differs from its default.
- **The grid as a measure** (`lib/lab-measure.ts`): over the room the mouse reads its place in metres along the floor from the left wall and up from the floor, and in px; a drag lays a brass tape that reads the distance, run and rise; Shift snaps to the grid's 20 cm crossings; a click clears the tape. A press on the game's own layers (the reach ring) stays the game's. Still to come on the grid: marks for Jay's jump peaks and fall heights, traces of flying pieces, and (with a room editor) specimens that snap to it.
- **One scale: Jay is 1.75 m** (owner, 2026-12-27). His 220 px drawing is his height, so the lab measures about 126 px a metre; the ruler, the grid, the tape, the tag and the plinth's note all follow it. *Jay's height* is a slider (1.50 to 2.10 m) that rescales them all live. The physics keeps its own 32 px a metre inside and converts what it shows (B2).
- **Defaults** (owner, 2026-12-27): a section of the panel where each setting (grab cue, hitboxes, quiet, Jay's height) can be given a new default. A proposal changes nothing now. The report lists *Settings in use* and *Proposed defaults* ("Grab cue: All in one → Fireflies"), and the builder makes them the shipped defaults in a PR. Nothing is saved: the URL carries `set=` and `defaults=` through a room change (rule 6). Every new setting joins this list.
- **Quiet** (on by default, toward draft 1): the panel waits past the right edge behind a brass hairline, and the room list keeps only the room you're in; the mouse or keyboard focus brings either back. A Quiet switch in the panel turns it off, and the URL carries the choice (`quiet=0`) through a room change.
- **Checks line:** the room's number and name, "Checks n / m", progress dots, the next check, Yes and No; ▴ opens the room's whole list and Copy report.
- **Type:** serif for names, sans for controls, monospace for numbers; three sizes.

## The walk (owner, 2026-12-27)

This replaces the rooms, the panel, the checks line and the Defaults section above; what is not named here stays as described.

- **One walk.** Every section stands side by side on one floor (`lib/lab-chambers.ts`: `ROOM.width` 1000 px a section, `sectionX`, `sectionAt`, `renderWalk`). There are no walls; the camera follows Jay along it. Movement comes first: *Moving* (open sand, a low stone to crouch under, a low and a high step) and *Walls and ledges* (a pillar, a high step, a shelf to catch).
- **Beacons.** A faint cream line at each section's start, rising from the foot of the page (below the sand) into the night, with the section's number and name at its foot in the sand. The section Jay stands in is the one the list, the sheet and the readings follow.
- **The sky.** One night over the whole walk, one constellation over each section; the moon is in its own layer, fixed to the screen, because it is far away.
- **Checks on the sky.** Each section's checks are written in its sky in the sky's own italic hand: the next step's method, then each check with its reading and *Pass* / *Fail* to click. A judged check is struck through and shows its verdict. The list is clipped where the section list ends.
- **Measured checks.** Each check is a statement with its pass mark, and the marks that come from settings are quoted from the settings in use ("He walks at 1.75 m/s, and runs at 2.31 m/s once D is held for 0.40 s"; "A held jump rises 0.94 m", from jump speed²/2g on Jay's scale). What the owner describes rather than passes or fails is marked as a question (`?`). Each section has a hypothesis (`labHyp_<id>`).
- **Readings** (`lib/lab-readings.ts`, pure, tested): from what the game reports every frame, kept per section: top speed on the ground, a jump's rise and the fall after it, the landing speed, the fastest piece, pieces freed, refusals, the lowest frame rate. A frame that moves something faster than 8,000 px/s is a jump in place (a respawn, a rescan), not a speed. A check shows the readings it takes, and so does the report.
- **The glass pocket.** At the top right, dark glass holds a sheet of laid paper slipped in from the top: cream where it shows above the lip, moonlit ash-blue under the glass. Collapsed, only the paper's head shows ("No. 01 of 15", "1 of 5 judged", *Pull out*). Open, the *Test sheet*: the section's hypothesis, method, the checks with boxes to tick, its readings, and Copy report; *All tests* lists every section.
- **The settings sheet** (`lib/lab-catalogue.ts`): its tab slides it out onto a wide glass tray, leaving Jay in view at the left. Index tabs: Jay (body, moving, jumping, falling, walls and ledges, health; Jay's height is one of his body's settings), World (gravity; pages), Look (grab cue, hitboxes), Lab (quiet). Movement values come from the game's tuning with its S1 ranges and go to the game at once (a playtest-only `setTuning` on the game instance). Each rail has a notch at the shipped value; a changed value shows "ships as …"; ◆ proposes the value in use as the new default. The report lists *Settings in use* and *Proposed defaults*, and the URL carries `set=`, `defaults=` and `results=` through a reload (rule 6). Put away slides it back (Escape stays the game's pause menu). Still to come: creatures and matter tabs, and a search line.

## The lab as a science bench (owner, 2026-12-27)

The owner: every new feature, wherever it lands, gets a lab scene to test it in a controlled way, like a mock version of real science, with precise instruments and a report written for him.

- **An experiment per feature.** Each room is an experiment card: a *hypothesis* (what the feature should do, in one line), a *method* (the steps to try, two to four), the *instruments* it turns on, and *checks* that are the hypothesis made testable. Every PR that adds or changes behaviour adds or updates its experiment; the PR description names the room.
- **Precise instruments, the mouse first.** The mouse is the measuring tool: the tape and crosshair (built), and a probe that reads any body under it, with a click to pin it. Readings come from the solver, not from the page: m and px on one scale, two decimals.
- **Everything that can show, shows.** Hitboxes are the bodies' real collision shapes, drawn as boxes (Jay's too). Everything that moves carries a velocity arrow with its speed. Contacts show their normals. Force fields show as vector maps. Asleep, dormant and carried read at a glance. Time can be slowed, paused and stepped, so a reading can be taken at the right moment.
- **The report writes itself.** The owner judges each check Pass or Fail with a click and never types. The report is composed automatically: build, room, hypothesis, each check's verdict, and what the instruments recorded during the run (peak speeds, jump peaks, fall heights, tape readings, frame rate, refusals, pieces freed). One click copies it for the owner to paste back to the builder. The extension cannot send it anywhere itself: no server, the telemetry list is closed, and the permissions are frozen (rules 10 and 11).

The stages below carry this out; B1 to B3 come before L2's sliders.

1. **B1, experiment cards and the automatic report.** Hypothesis, method and checks per room; an instrument log recorded while the room runs; Copy report with all of it.
2. **B2, the solver's view.** A lab-only, read-only view of the physics on the game instance (playtest builds only; the "No playtest tools in production" gate covers it): each body's shapes, velocity, angle, spin, sleep and plane; contacts and their normals; field vectors. Drawn as boxes, arrows and maps, each on its own switch.
3. **B3, the probe and time.** Hover reads a body; click pins it; time at 1, ½, ¼, ⅒, paused, and step one frame.

## Stages

1. **L1, the look and the rooms (this PR).** One room per page; the backdrop; the room list; the tag; the panel with the grab cue and the readout; named checks in the URL; the keys card; every word in the locale file. A new first room, "Kicking words": lone words on the sand and a paragraph on a plinth.
2. **L2, Jay's controls.** His tuning on sliders (five ticks, the default notch in the groove, double-click or 0 to reset, a hint on hover), wired through a lab-only `tune` on the game instance; the time scale as a detent slider (1, ½, ¼, ⅒, paused); tags on specimens ("breaks at 57 N").
3. **L3, the glove.** Mouse physics through the same matter path as Jay, lab only. If any of it would reach the game, it goes to the architect first.
4. **L4, more rooms.** Throwing, falling heights, lifting by size, pictures; "Show me" on a check; a kick log (force, hold, distance).
5. **L5, motion.** A motion room with bones, onion skin and a timeline; the night wind.

## Rules this keeps

- The game reads only `.mw-parser-output`; the backdrop and the instruments sit outside it, and the instruments are appended after the game's layers so they stay on top.
- Nothing is saved: verdicts ride in the URL; no `localStorage` or `sessionStorage` (rule 6).
- No fetched fonts or images: system font stacks; the sky is drawn in code (rule 12).
- No `innerHTML`; every element is built with `createElement` or `createElementNS`.
