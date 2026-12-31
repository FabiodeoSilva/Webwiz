# Grab cue: the owner's queued looks (2026-12-31)

The owner's ideas for the grab cue (the look that marks the target when he can take it), as asked, with the builder's proposals where the owner said "you tell me". Queued on #304; built after P3 A3 unless the owner says otherwise. Each one is drawn only in our layers, and no page pixels are read or copied, so "translucent" means drawn with low opacity over the text, never real refraction. No purple in our interface.

## Gems set into the target

- **When it is highlighted:** five gems press into the target's box, one at each corner and one in the middle, with a short snap and one glint each.
- **When the highlight ends:** they pop out and drop away, fading.
- **Proposal:**
  - corner gems are cut and small, about a fifth of the box's shorter side (4–10 px), and the middle one is a little larger;
  - the facets are shaded from one fixed light (top left), with a bright table and a dark pavilion;
  - colours are emerald, ruby, sapphire and topaz, never purple;
  - nothing floats while the highlight is on.

## The light bounces on its way

- The beam reaches the target after bouncing off a real word or a wall on the way: mostly once, sometimes not at all.
- **Proposal, by distance:**
  - under about 150 px: no bounce;
  - 150–500 px: one;
  - beyond 500 px: two;
  - three only on a long path with a word in reach.
- The word it bounces off is picked at random among the words near the path, and it flashes as the light leaves it.
- After that, the highlight doesn't come early: the light fills the word's container.

## A ghost that possesses the target

- Not a sheet ghost.
- **Proposal:**
  - a faceless, cold, translucent wisp: a soft head that thins into a tail, smoky inside, with a faint bright edge;
  - its outline is a few points on springs (a soft body), so it squeezes as it enters;
  - it drifts to the target, slows, stretches and seeps in through the edges;
  - while it possesses, the target gets a faint cold glow and a small shiver (on our drawing, never the page);
  - on release it breathes out and fades.

## Ice

- The target is encased in clear ice.
- **Proposal, faked like a painting** (no optics, only what the eye reads as ice):
  - a pale cool tint over the target, so the text shows through;
  - a few large facets in darker, deeper blue at low opacity, beside lighter ones;
  - sharp white highlight streaks along one diagonal (light from the top left);
  - a bright rim on the top and left edges and a darker rim at the bottom and right;
  - two or three thin internal cracks;
  - small sparkles where facets meet, drifting slowly with the light.

## As built (2026-12-31)

- **Gems:** five cut stones set in the target, one in each corner and a larger one in the middle (`gemSpots`: two fifths of the shorter side, 7 to 14 px). Emerald, ruby, sapphire and topaz, lit from the top left, sitting in a dark seat. Each snaps in with a glint and then sits still, with a glint now and then. When the highlight ends or moves on, they pop out, spin, fall and fade within 0.75 s, even while the cue itself fades.
- **Beam:** the number of bounces comes from the distance (`bouncesFor`): none under 150 px, one up to 500 px, two beyond, and three on a way over 700 px about one time in seven. It bounces off a line of text in view when some way gets there like that (the game passes the level's lines and their blocks), otherwise off the window's edges, picked at random from the good ways. The word it strikes flashes, and the light floods its block, then ebbs over 0.9 s.
- **Ghost:** a faceless, cold wisp whose outline is points on springs. It seeps into the target from where it was (the first time, from the upper left), squeezing to the target's height. Then a cold glow takes the target, our drawing shivers, and it breathes out a thin wisp every 3.2 s.
- **Ice:** a pale sheet that frosts over from the left in a quarter of a second. Lighter and darker facets, three white slanting streaks, two or three cracks, a bright top-left rim and a dark bottom-right rim, and sparkles where facets meet.
