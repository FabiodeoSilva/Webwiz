# The glove's hand: grab, throw, cut, move between planes

## Rulings (architect, 2026-12-27)

- **G2: yes to 1–6.** The `lab-glove` holder goes through request → grant, is session-only, and
  never touches the bag or saved items. Reach: anywhere. Carry: a capped mouse joint, with its
  target arriving as a command each step. A glove-held item stays in Play and collides normally
  (Near is Jay's hands only). Release keeps the body's own velocity, never one computed from the
  mouse. Jay himself: later. Stopped time: the item follows only on steps. The joint and its
  command compile out of release builds, proven with the release-marker gate.
- **G3: a cut is a blade load, not a new cause.** The stroke applies a load above bond strength to
  the bonds it crosses, through the normal fracture path. By L3 the halves stay attached; a glove
  pull peels a half off once the joint's capped force beats its attachment. Text only; healing and
  limits as usual.
- **G4: yes, lab-only,** refused until the spot is clear (I6); added to ADR-031 as a lab-only
  transition when it's built.
- One lab step per PR: G2, then G3, then G4.
- *As built (G2):* see lab.md, "The glove as a hand". Words still in their paragraph aren't taken
  by the glove yet: a drag across one belongs to G3 (a cut, then a peel).
- *As built (G3):* `glove.cut(path)` in `sim` (playtest builds only, like the rest of the
  glove). A bond is crossed when a stroke segment crosses the line between its two atoms'
  centres; crossed bonds go through the same split as a crack (`cut` events, the zone keeps the
  pair apart on its next read), and attachment is untouched, so by L3 both halves stay on the
  page. Text only (words, links, headings); images, rules and paint aren't cut. The pieces a cut
  would free count against the capacity first: past it, nothing is cut and the lab says "No room
  for more pieces". A press on attached text is a tug: the pull, capped at the glove's force,
  loads that letter's attachment each step through `loadPath`, and once it gives the glove holds
  the piece as in G2. The tug follows its letter by key, because a zone read rebuilds a cut word
  under new compound ids. Tests: `packages/sim/test/glove-cut.test.ts`, and the G3 case in
  `e2e/playtest.spec.ts` (Words room).

Where a ruling differs from the proposal below (4: the body's own velocity, not the mouse's;
7: a load on bonds, not a third cause), the ruling wins.

## The proposal, as sent

Owner, 2026-12-27: "So can we move on with the glove? Like cutting, grabbing, throwing, etc."
The lab's glove (lab.md, L3) flags, stops time and shows the planes; the rest reaches the game,
so it waits on these rulings. Each one is a yes or no, with what I'd build. Lab only throughout:
nothing here ships in `game.js` (the playtest gate), and nothing is saved.

## G2: grab, carry, throw

The game has one hand, Jay's: a grab is a request to the authority (ADR-011), granted before
anything lifts, and only within his reach. The sim has no way to pull a body by a point.

1. **A second hand.** The glove is a holder of its own (`lab-glove`), through the same
   request → grant path as Jay's hand, with the same refusals (capacity, the 30 drawn props).
   It holds one thing at a time; Jay's hand and the glove can't hold the same thing.
   *Proposed: yes.*
2. **Reach.** The glove takes anything on screen, not only within Jay's reach: it's a bench tool.
   *Proposed: anywhere.*
3. **Carry.** A mouse joint in the sim's physics wrapper (`sim` stays pure: the point arrives as
   a command each step), with its force capped at Jay's carry strength, so heavy things lag and
   swing. The other way, moving the body directly with the mouse, ignores mass and passes
   through walls. *Proposed: the capped joint.*
4. **Throw.** Letting go keeps the body's velocity from the joint (the mouse's speed over the
   last ~80 ms), under the game's speed cap. A throw at Jay hits him through the game's own hit
   reactions, as any thrown prop does. *Proposed: yes.*
5. **Jay himself.** Can the glove pick Jay up? It would test knockback and landings, but he isn't
   a prop, and his controller would need a "held" state. *Proposed: not in G2; a later step if
   wanted.*
6. **Stopped time.** While time is stopped, a held thing follows the mouse only when a step is
   taken (one step, or time going again): the bench stays still. *Proposed: yes.*

## G3: cut

A stroke with the glove (a quick drag across, as the gestures already read it) splits what it
crosses.

7. **A new way to break.** A cut is a fracture with a cause of its own, beside the kick and the
   impact (laws L1–L8): it splits at the grapheme boundary nearest the crossing, and the two
   halves keep the source identity of the word they came from (A1). *Proposed: yes, as a third
   cause.*
8. **What can be cut.** Loose pieces, and words still in their paragraph (a cut frees the half it
   cuts off, as a kick frees letters). Not images, not rules, not paint. *Proposed: text only.*
9. **Healing and limits.** Cut pieces heal like broken ones (L8) and count against the same
   capacity; a cut past it is refused with the game's toast. *Proposed: yes.*

## G4: move between planes by hand

10. **A transition ADR-031 doesn't list.** With something in the glove, a click on a pane of the
    planes stack (or `[` and `]`) sends it to Fore, Play or Back, refused with the reason until
    its spot there is clear (I6). Near and Far stay Jay's own (decision 3). *Proposed: yes, as a
    lab-only transition, recorded in ADR-031 as one.*

## Order, once ruled

G2 (1–6) first, as one PR with tests first in `sim` (the joint, the cap, the throw velocity);
then G3 (7–9), its fracture tests first; then G4 (10).
