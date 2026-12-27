# The glove's hand: grab, throw, cut, move between planes (proposal for the architect)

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
