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
- **Beacons.** A faint cream line at each section's start, rising from the foot of the page (below the sand) into the night, with the section's number and name at its foot in the sand. They are decor, so they sit on the Back plane (ADR-031: decor has no bodies), drawn with the sky behind the page; a painted box in the page around the article would be a wall (ADR-024, decision 6). The section Jay stands in is the one the list, the sheet and the readings follow.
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
3. **L3, the glove** (owner, 2026-12-27: "the gloves can do much more than just grabbing and throwing"). The mouse puts it on at its hook and hangs it back up; while it hangs, the mouse measures as before. Lab only; anything that would reach the game goes to the architect first.
   - **G1, stop time and flag.** Time at 1, ½, ¼, ⅒ or stopped, and one frame at a time while stopped (B3), through a playtest-only time scale on the game instance. Z stops and starts time, and period (.) steps one frame; the bench bar at the foot of the screen holds the scale. G (or the hook in the sky) puts the glove on; with it on, a click flags what is under it, read from playtest-only, read-only calls on the game instance (`jayAt`, `jayAngles`) and the status:
     - a part of Jay, as drawn (26 parts, from the hat's star to a foot), with the parts it is in; and the motion he is in and how far into it;
     - a piece or prop: what it is, its phase (resting, flying, carried), its speed and spin, and whether it overlaps a solid or another body (clipping);
     - an element: the section's specimen, or the point on the page.
     - the scene around him (owner, 2026-12-27: does it know he is inside the paragraph, that he kicked the letters he walks on?): the lab records Jay every step for the last two seconds, in memory only (his motion, contact, and drawn head and lean angles), and a flag keeps what his body is in, what he stands on (by kind and count), what else touches him, how long since his last kick, how far his head turned in all over those two seconds (its least and most angle, and the steps), and his motions in order. The ghost runs (ADR-021) can't do this: 10 positions a second, no pose, and off in the lab.
     A flag is a pin where it was placed, with an optional note. It carries the section, the frame, the time scale and the scene, and goes on the test sheet, in the report and in the URL (`flags=`); the lab still saves nothing.
     Flags come in two colours (owner, 2026-12-27): red, a bug to fix first (a click), and yellow, not happy with it (Shift-click). Clicking a pin opens its card: change the colour or the note, or remove it; the sheet's list has a × on each flag too. The colour rides in the URL as a ninth field (`r` or `y`; older eight-field flags read as red). While the glove is on, a hint above the bench bar says what it does, and that grabbing, throwing and cutting come next.
   - **G2, grab and throw.** The glove picks up pieces and props through the same matter path as Jay, carries them with the mouse and throws them with the mouse's speed, at Jay too; a hit on him is felt through the game's own hit reactions.
   - **G4, the planes** (owner, 2026-12-27). A depth stack outside the glass pocket, on the right edge under its lip: the six planes of ADR-031 as thin panes seen edge-on, the camera's side on top (Screen, Fore, Near, Play, Far, Back), Play a little wider as the page's own plane. Each pane has an eye switch to hide or show what is drawn in it (drawing only: the physics goes on), its name, and how many bodies are in it now; Alt-click shows that plane alone. Whatever the glove is over lights up the pane it is in, and a flag records it. With something in the glove, a click on a pane (or [ and ]) sends it to that plane, as a transition with ADR-031's rules: refused, with the reason, until its spot there is clear (I6). Near and Far are Jay's own space (decision 3), so the glove sends things only to Fore, Play and Back; moving between planes by hand is a transition the ADR doesn't list, so it goes to the architect with G3.
   - **G3, cut.** A stroke across text splits it where it crosses: a blade load on the crossed bonds (architect, 2026-12-27), so both halves stay attached (L3). A press on a word still in its paragraph pulls it, and a hard enough pull peels the letter off into the glove. As built: glove-g2-g3.md.
4. **L4, more rooms.** Throwing, falling heights, lifting by size, pictures; "Show me" on a check; a kick log (force, hold, distance).
5. **L5, motion.** A motion room with bones, onion skin and a timeline; the night wind.

### The bench's glass and its lists (owner, 2026-12-27)

- One glass at a time: pulling out the settings tray folds the pocket to its lip, and putting the tray away brings the pocket back as it was. Both put-away controls sit on top: a tab on the tray's top edge, a tab beside the pocket's own.
- Flag pins and the glove's hint are under the pocket and the tray; a pin's card is above everything.
- Windows are cut in the pocket's glass over each check box, so the paper shows through untinted; the mask follows the sheet as it scrolls.
- Each section's checks on the sky follow the camera across the section, from its beacon until just before the next one.
- No bugs or spiders in the lab unless World's "Bugs and spiders" switch is on; choices with more than four options wrap under their name.
- Decor has no bodies (ADR-031): the sky, moon, beacons and hitboxes sit before the page's body, outside what the game scans. Inside the body, the sky's svg had been read as a solid the size of the walk, and Jay, inside it, could never stand up from a crouch.

### Letters, trails and the camera (owner, 2026-12-27)

- Kicking letters has a row of single letters on the sand, one "a" in each of seven sizes (10 to 76 px), and a check that the same kick sends a small letter faster and farther than a large one.
- Trails and vectors (Look, on by default): a faint tail behind each moving piece (its last half second), a short brass arrow for its velocity, and, for the three fastest, its speed, heading (degrees above the horizontal) and acceleration in small type. They run on the game's clock: slow motion slows them, a stopped game holds them. Drawn with the decor, behind the room.
- The target's size tag is off unless switched on in Look: it covered the walk.
- Look's Camera group: where Jay sits on screen, the catch-up speed, the look-ahead in a fall and its cap, and the free edge before the camera follows sideways. Playtest builds pass them to the camera through a playtest-only call; the shipped camera keeps its values. The lab is one screen tall, so only the sideways values show there; the rest show on taller pages.

### Stop holds everything, the glove's gestures, the meter (owner, 2026-12-27)

- Stop and slow motion hold everything that moves, not only Jay and the pieces: the grab cue and the hit effects follow the lab's rate too, and one step moves them one frame.
- The kick's star was drawn with its grow as a separate scale, which scaled its place on the page too, so it swept across the screen (worse the farther right). It now grows where the boot lands. A bug facing left had the same fault and was mirrored off the page.
- Flags take a held press: a ring fills under the glove for 0.45 s, and letting go or moving first plants nothing. A quick click says "Hold to flag". Escape on a new, empty flag's card takes it back.
- Gestures, with the glove on: hold still flags; a circle flags what's inside it; a swipe right is faster (one step when stopped); a swipe left is slower, down to a stop; a double-click stops or starts time. Cut (a stroke across) and throw (a flick) reach the game and wait for the architect.
- The glove is draft 9's: the drawing made for small sizes, pointing, a fist while a press is held, and hanging by its cuff from the hook.
- The meter, at the screen's foot on the right: fps, the worst game frame in the last second, bodies and how many are asleep, how many are moving, live words, and the elements we draw. fps and the worst frame turn amber under 50 fps.
- World's Planes: what fell behind the page (the Back plane) is seen through holes, as in the game, or whole, to find it. More planes than the six of ADR-031 is the architect's to rule on.

### A faster lab, the planes stack, the card that moves (owner, 2026-12-27)

- "Something's slowing down": three costs, each measured with the CPU slowed 4× (24 fps to 40 fps in all).
  - The trails and the hitboxes asked where the arena sits every frame, after the game had moved the page: a layout of the whole page each frame (14% of the time). It's measured once, and again when the window or the page's size changes.
  - The pocket's glass measured its holes ten times a second, closed too, and wrote a new mask each time. Closed, it measures nothing; open, it writes the mask only when the holes move.
  - The twinkling stars and the wind were in the sky's one drawing (9,760 px, 2,000 shapes), so each twinkle repainted it every frame. They're in a small drawing laid over the sky, on its own layer; only stars clear of the dunes twinkle.
  - The glove named the part of Jay under it by painting him in code colours on his own canvas and reading it back from the graphics card, on every move (Chrome's `willReadFrequently` warning). It paints on a detached canvas read on the processor; his own is painted once a frame and never read.
  - The grab cue's cost is the same on or off: it wasn't the cause.
- The meter is at the top in the middle, brighter: at the foot the time bar covered it.
- The glove's card moves (drag its title) and folds (− or ?). It holds the planes stack: the five planes nearest first, how many pieces are on each and how many move, an eye to hide or show a plane's drawings, and the plane of the piece under the glove outlined. Hiding changes only what's drawn.
- A choice with worded options ("Through holes · Seen whole") takes a line of its own on the Settings sheet; beside its value it overlapped.
- A hit's spark is larger and brighter: full for the first third of its 0.3 s, then fading as it grows (at 0.2 s, fading from the start, it couldn't be seen).

### The speed test (owner, 2026-12-27: "It's still very slow. It's 30 frames per second")

- **Test speed**, in the meter, runs on the owner's own machine (the cloud machine that builds the lab has no graphics card and runs it at 60): eight passes of 2 s, each with one part of the scene off (the sky; its twinkle and wind; Jay, the words and the cue; the HUD; the panels; glows and shadows), then nothing of ours drawn. Each gives fps, the share of frames over 20 ms, and the game's own work per frame.
- The verdict: at 55 fps or more, nothing to find; slow with nothing of ours drawn, the browser or the machine holds the page there (Chrome's Energy Saver caps pages at 30 fps); else the part whose absence gains most, or a cost spread out. Copy puts the lines on the clipboard to paste back; they hold the window's size, pixel ratio and core count, nothing of a page or a person.
- It changes only what's drawn, for the test's 16 s, and puts it all back (`e2e/playtest.spec.ts`; the playtest-only `layerHosts` gives it the game's two layers).

### The pocket and the tray move (owner, 2026-12-27: "animation when the pull down and pull away")

- Pulled out, the pocket's glass unrolls down from its lip (a clip opening from the lip's corner, 0.26 s); put away, it rolls back up into the lip before folding. The Settings tray rises onto the bench as it fades in, and sinks as it's put away; while it sinks, clicks go through it. Reduced motion: both snap, as before.

### The glove as a hand (G2; the architect's rulings, 2026-12-27)

- **Gesture:** with the glove on, a press held still flags as before; a press that drags takes what was under it (a loose piece or a resting prop of ours) and carries it; letting go lets it fly on with its own speed. While it carries, the stroke is not a gesture.
- **Holder:** a second player on the same room, `lab-glove` (`LocalRoomAuthority.as("lab-glove")`, with the build's latency): a prop of ours is taken only once the room grants it, and its throw is sent to the room before the joint lets go; a piece is ours alone and held at once, as in Jay's hand. Session-only: nothing it holds goes to the bag, the Store or a saved item. Jay's hand can't take what the glove holds, and the glove can't take what's in his hand (kinematic there).
- **Physics:** `@webwiz/sim`'s `installGlove`, passed to `createPhysics` only in playtest builds: a mouse joint at the point taken, its force capped at Jay's carry limit (96 kg, lifted with a quarter to spare), its target a command applied at the next step (stopped time: nothing follows until a step). The body stays dynamic in its own plane and collides as itself. Letting go keeps the body's own velocity, never one from the mouse. Without the glove, or holding nothing, the physics steps exactly as before (a test compares the traces).
- **Release builds:** the joint and its command compile out; the gate "No physics preview in production" also fails a build that carries the glove's marker `ww-lab-glove`.
- Tests: `packages/sim/test/glove.test.ts` (8, each planted), the gate's test, and the lab e2e "the lab's glove as a hand (G2)".

## Rules this keeps

- The game reads only `.mw-parser-output`; the backdrop and the instruments sit outside it, and the instruments are appended after the game's layers so they stay on top.
- Nothing is saved: verdicts ride in the URL; no `localStorage` or `sessionStorage` (rule 6).
- No fetched fonts or images: system font stacks; the sky is drawn in code (rule 12).
- No `innerHTML`; every element is built with `createElement` or `createElementNS`.

## The report keeps everything (owner, 2026-12-27: "it does not have the stats, it does not have the flags")

- **Readings ride in the URL** (`reads=`), beside `results=` and `flags=`. They're written about once a second, and Reset or a section jump carries them. Before, they lived only in memory, and every Reset (a fresh document) blanked them while the verdicts stayed.
- **Reset keeps the flags.** It used to rebuild the URL without `flags=`.
- **A later run goes on from what a section measured.** The best (top speed, fastest piece, lowest fps) and the last (rise, fall, landing) stay until a new run beats or replaces them. Try again inside the section clears them.
- **What the report holds:**
  - under each section, a `measured:` line with every reading it took, or "nothing yet";
  - every setting, with what ships beside a changed one;
  - Stats: the flag count, the visit's lowest fps and worst frame, the most bodies, asleep, moving, live words and drawn at once, and the window size;
  - the speed test, if it ran.

## Readings that read true (part 1 of the readings plan, owner, 2026-12-27)

- **Game time, not the screen's.** The game keeps, in playtest builds only, Jay's place at every step (`labTrace`). The lab times readings by step number × 1/60 s. Slow motion reads the same speed as full speed, and stopped time adds nothing. A jump's top can no longer fall between two screen frames.
- **A set per settings.** When a setting that moves things changes (movement, the world, the density, the foes; not Jay's height, which only sets the metre), what each section measured becomes its own set. Each set is labelled with the settings it was measured under, and the readings start again. There are at most three sets a section, and they ride in the URL (`earlier=`). The report shows `measured (with …)` and `measured before (with …)`.
- Next: part 2 (a reading for every check), then part 3 (expected beside measured, every try, a trace).

## A reading for every check (part 2 of the readings plan)

Every check that had no reading now has one. They're timed by the game's own steps, ride in `reads=`, and appear in the report beside their checks and in each section's `measured:` line.

| Section | Check | Reading |
|---|---|---|
| Moving | C crouches him | crouched height (his lowest on the ground) |
| Walls | slides down the pillar | wall slide (fastest down, against a wall) |
| Walls | W kicks him off | wall kick rise (from where he left the wall to the top) |
| Walls | catches the shelf | longest hang (on the ledge) |
| Hanging words | peels off and hangs | widest swing (a hinged piece's angle) |
| Hanging words | swings to a stop | swung for (first move to rest) |
| Hanging words | a second kick drops it | off the hinge (count) |
| Falling | both checks | broken by the landing (pieces freed within 0.5 s of a landing; the most) |
| Lifting | it doesn't move | most moved (the farthest a prop went from where it was first seen) |
| Kicking letters | Arabic and Japanese stay whole | pieces by writing: Latin, Arabic, Japanese, each with the smallest piece's letters |

The game adds Jay's height and contact to its per-step trace (playtest only), and each prop's writing to its status (`lib/script.ts`, Unicode scripts).

## Expected beside measured (part 3 of the readings plan)

- **Suggested verdicts.** A check with a rule (`lib/lab-verdict.ts`, set in `lib/lab-chambers.ts`) shows what the lab suggests from its reading, next to the Pass and Fail buttons: `suggests ✓ (0.89 m of 0.89 m, ±0%)`. The owner still judges; a suggestion never sets a verdict.
  - Rules: within 5% of what the settings say (speeds and jumps); a count that must stay at zero (pieces freed, broken by the landing); a floor (lowest fps 50); something that must happen (off the hinge, refused); it stays put (most moved within 8 px); Latin breaks into single letters; Arabic and Japanese leave whole.
  - A top speed suggests nothing for the run if he went faster, toward the sprint.
  - A jump is judged on the try closest to what the settings say, so the single and the air jump both find theirs.
- **Every try.** The last five jumps, wall kicks, hangs and falls are kept (`tries=` in the URL, across a reset). The jump checks list them.
- **A trace.** The last jump's height every 0.1 s is in the report, under the section's `measured:` line.
- **The expected jump is the stepped one.** The lab used to quote v²/2g. The game steps at 60 a second, gravity first and then the move (sim `world.ts`, step 3), so a jump rises v·dt/2 less: about 4 cm at the shipped settings. The lab now quotes the stepped rise (`riseOf`, checked against a step-by-step loop). The owner's ✗ on "A held jump rises 0.94 m" (measured 0.89 m) was this: the game was right and the lab's number was wrong. The game itself is unchanged.

## Each check reads its own target (part 4 of the readings plan, owner, 2026-12-29)

The owner's review of readings3 (7014daf): fix the instruments before any physics tuning.

- **Targets.** The lab passes each section's specimen boxes to its readings (`createReadings({ boxes, words })`). A prop belongs to the specimen its centre was first seen in (the smallest box that holds it), and each specimen keeps its own reading: farthest moved, fastest, bodies off it, touched by him, and where its first loose piece was against his boot (`targets=` in the URL, across a reset). A check names its specimens (`of` in `lib/lab-chambers.ts`), and the report labels its readings with them.

| Section | Check | Now reads |
|---|---|---|
| Moving | a held jump | single jumps only |
| Moving | the air jump | the air jump's flight, in all from the takeoff, only when fired at the top (rising or falling under 120 px/s when fired); one fired early is counted as such and not read |
| Kicking words | lone word flies | fastest piece of the lone words |
| Kicking words | paragraph word moves less | fastest piece of the paragraph against the lone words |
| Kicking words | letters split near the boot | constellation's first loose piece, against his boot then, as shares of its width |
| Kicking letters | Arabic and Japanese stay whole | pieces of each against its words before the kick (a word segmenter on the section's text, as the game splits words) |
| Kicking letters | a small letter flies faster | fastest piece of the 40–76 px letters against the 10–20 px ones |
| Hanging words | (new) no hinge past its stops | widest turn from where it first hung, against the stops |
| Letting go | nothing breaks when it lands | pieces freed by a dropped prop's landing: from the step before it stopped falling to half a second after; each drop is a try |
| Falling | the block stays whole | bodies off the block, once he has touched it |
| Lifting | it doesn't move | STONE's own farthest move, once he has pulled on it (a strain) |

- **No pass on nothing.** A comparison with a 0 on either side, or two readings within 1% of each other, suggests `? (can't tell: …)`, never ✓. So does a split read at the word's middle (the whole word came off) or with his boot at its middle. A check that needs something done first (a pull, a drop, a touch, a swing) suggests nothing until it's done.
- **Stats from the sections' counters.** The report's Stats block sums or takes the worst of every section's readings, which ride in the URL across a reset: pieces freed, lowest fps, worst frame, most bodies at once and asleep, most live words against the cap (60), how long pieces took to go dormant, and the solver at the lowest frame rate (bodies, awake, asleep, touching contacts of all contacts, joints; physics preview). The meter's own peaks follow, labelled as since this page opened: they were the "0 bodies" beside 214 freed pieces, after a reset.
- **The fastest piece's mass and blow** (physics preview): beside its speed, its mass (kg) and the blow of the strike that freed it, in kg·m/s at the lab's metre, so blow ÷ mass reads against the speed. A piece the solver launched (the boot's body, another piece) has no blow.
- Older URLs (part 3's fields) still read, with the new readings unmeasured.
