# Universal Web Matter — incremental migration

Post-P4.2 direction: do not add another element-specific physics engine for
containers. Translate measured page paint to physical data. Keep the existing
Planck wrapper, bounded live zone, source/claim ledger, and reversible masking.

## U1 — material and assembly boundary

- A material is a numerical record: density, friction, restitution, attachment
  mass floor and strength rate, bond mass floor, cohesion rate and optional
  axial strength. Mass is rendered CSS area times density in game units.
- The physical attachment/bond equations take those values, not element types.
  Heterogeneous bonds use the weaker end. Planck fixtures use the same density,
  friction and restitution as the material.
- An assembly describes its fracture policy. Progressive runs retain existing
  P1/P2 behavior. Atomic shatter reserves all authored atoms before release;
  its threshold is either contact attachment strength or whole-cohort mass
  times a rate. The count is data, not hardcoded to 3, 4, 9 or 16.
- The existing prop-kind label is metadata, independent of the physical
  properties. The host compiles text, rules and image tiles with their existing
  tuning. A matching scanner solid's ID is geometry metadata, not a type check.
- The engine copies and validates materials and assembly records at admission.
  All current caps, deterministic sequencing, failure rollback, and same-step
  source masking remain in place. No new permission, persistence or protocol.

This is a behavior-preserving foundation, not a claim that arbitrary CSS is
already destructible. U1 alone used linear chains; U2 adds authored graph topology.

## U2 — explicit topology

- Every compound stores stable-key bonds. Legacy ordered text runs compile
  to chain graphs (and retain their original load equations). Atomic shatter
  cohorts retain their all-or-nothing release policy.
- An authored graph may connect non-neighbouring rectangular atoms in any
  direction. A bond has a hinge, normal, cross section and strength multiplier;
  the default hinge is the midpoint of the connected atoms. The engine copies
  and validates the data, rejects duplicate/unknown edges and disconnected
  inputs or an initially unsupported network, and bounds explicit graphs to 64 atoms and four bonds per atom.
- Attached graph impacts distribute residual impulse outward in BFS layers,
  splitting load at branches and adding the arrivals at convergent nodes.
  Same-layer connections remain alternate support paths, not recursive
  transfers. Connected components are calculated after proposed cuts; only
  those without any surviving attachment become loose. Reserve every departing
  component together before committing the cut, then publish them as one batch.
- Loose explicit graphs estimate load at each bond using the rigid body's
  translational/angular impulse and a component partition. A bridge uses the
  real cut components; a cycle approximates sharing over crossing bonds. At
  most one overloaded edge cuts per step; a redundant edge can crack without
  splitting the body. On a split, preserve the existing atom world poses,
  linear momentum and angular velocity of the parent rigid motion.
- Removing an authored graph's support is transactional: refuse before
  mutation if every newly unsupported component cannot be published.
  The legacy grab bridge still works on text chains; U3 must honor explicit
  graph extraction refusal and plan multi-atom grabs before enabling authored
  graph extraction on real pages.
- Thrown-object sensor strikes now use the current step's remaining fracture
  gate, rather than reopening an unlimited default gate for each contact.

U2 is an approximate gameplay fracture solver, not finite-element mechanics.
Authored graphs are tested in the sim, but the page adapter still emits the
existing chains and shatter groups. U3 must provide verified paint topology and
measure browser cost for the new graph path before enabling it in production.


## U3 — visual surface decomposition and containers

Use scanner ownership to distinguish painted strokes, backgrounds, textures,
glyphs and containment. Mask only the relevant paint layer; scope collision
cuts to its matching surface instead of unrelated text or links. Support
verified simple surfaces first; complex paint that cannot be reproduced and
restored stays non-destructive. Containment is separate from rigid cohesion,
so contents can slide out of a broken, tilted shell.

### U3.1 as built — flat paint preview

`WXT_PAINT_FRACTURE=1` in playtest/e2e enables the earlier physical-web
previews plus flat paint solids. Eligible blank, borderless, opaque-color
boxes partition into four tiles; an exact single-side solid stroke on a
text-bearing box partitions into three. Thin horizontal one-way strokes
remain on P3. Each cohort has authored edge-adjacency bonds and detaches
atomically through the existing material solver and source ledger. The
collision hole is scoped by original source identity, exact rectangle and
surface type; the adopted sheet masks the source without editing markup.
Paint holes do not intercept clicks or claim text. Cohort healing restores
the source once, not once per fragment.

Decisions needing playtest: provisional flat panel toughness reuses the
image mass-based threshold; stroke attachment scales with the measured
short cross section. Multi-sided frames need explicit corner ownership,
and backgrounds behind children need a selective paint mask and scanner
candidate independent of solid geometry. Neither is approximated here.
No containment/spill, attached-paint grabbing or universal carry tuning yet.
The flag is off in ordinary builds. Chromium visual and timing gates remain
a checkpoint, not asserted by the unit fixture.

### U3.2 as built — independent frame sides

`WXT_PAINT_FRAMES=1` in playtest/e2e implies the U3.1 preview. Uniform,
opaque, square-corner solid borders on text-bearing boxes are eligible;
horizontal sides own their two corners, vertical sides are shortened to
the interior span. Each side is an independent 3-fragment shatter cohort
with authored adjacency. Thin horizontal sides retain one-way collision
and use the same scoped hole/paint publication path as solid sides.

One mask per frame is synthesized as a 3×3 RGBA PNG and used as a
nine-slice border-image (no page HTML, external resource or code). This
preserves computed border widths and colors for rescans and gives the
same corner ownership to both collision and rendering. A document that
cannot decode an inline PNG does not admit multi-sided fracture. A mask
tracks all detached sides; restoring any side restores only its paint
and collider. No click catcher is added. Scanner partition is preview-only.

Provisional decisions: only uniform solid-color borders are accepted;
no table borders, styled border images, transformed/rounded frames,
empty outlined boxes, or backgrounds behind contents. Cross-side
structural bonds and contents/spill are not in this slice. Browser pixel
and timing checks are required at the preview checkpoint, including
mask decode/paint latency and CSP behavior.

### U3.3 as built — support routes and collapse

`WXT_PAINT_STRUCTURES=1` in playtest/e2e implies U3.2. A support
network is a bounded graph of complete detachable cohorts, separate from
the bonds between the atoms inside each cohort. It supplies stable keys,
rooted attachments, links, and current compound IDs (or explicit known
detachment). The solver never sees HTML or frame-side names. A rooted
node keeps its material strength; an unrooted node's strike threshold
scales with surviving immediate routes to roots, excluding itself.
A previously isolated restored node is weak, not automatically destroyed.

The first authored structure is the verified uniform frame: the base
anchors uprights; without a base uprights attach to the page; the top
has alternate load paths through the uprights. A top without uprights is
independently attached. Removing a support releases newly unsupported
cohorts under gravity. Every side still shatters into three; reserve
ALL newly loose bodies, atom identities and rectangle costs before any
mutation. All events share a batch, and publication opens all cohort masks
before rendering any fragment, rolling all masks/claims/bodies back on
refusal.

Missing geometry is **unknown**, not detached. Do not admit structural
frames unless every measured side fits the current candidate budget, or
its mask is explicitly open. Rebuild support networks on zone reads,
and refuse frame fractures while the geometry/ownership cache is dirty.
This deliberately excludes some large or partly scanned frames. The
support solver is an approximate rooted-connectivity model, not stress
analysis: no continuous deformation, hinge or bending simulation, no
newly unsupported collapse on heal alone, no contents/spill. Threshold
multipliers and the assigned frame roots are provisional playtest choices.

### U3.4a as built — real cavity and loose cargo (simulation checkpoint)

The new `release` cohort policy breaks page attachments but preserves
authored internal bonds. `setContainments` associates a release-mode
shell with independently releasable single-atom cargo groups. Registration
checks actual disjoint shell fixture rectangles, a valid cavity with
three or four continuously covered sides, non-overlapping cargo inside
the cavity, distinct compound identities, and bounded sizes. No nested
containment yet. All geometry and relationships are data, not DOM types.

A strike reserves the intact shell (one body) and each attached content
atom (one body each), including all source identities and rectangle costs.
Release is one batch; already loose cargo is never duplicated. Only the
shell receives the impact impulse. No weld, joint, artificial inward force,
parent pose or spill timer acts on the cargo: actual fixture contacts and
gravity determine whether it remains inside and where it exits. An optional
bounded continuous carry angle turns the shell through fixed simulation
steps instead of teleporting the contents. Tests exercise open and closed
shells: cargo settles, the open shell spills when inverted, and the closed
shell retains cargo under the same rotation.

Decisions/limitations: this is **simulation only**, no live-page content
extraction, masks, new controls, or active preview flag. Fixture geometry
uses actual fixture-wise Planck one-way contacts, not a filled bounding
rectangle. The legacy bounding-box wizard surface, swept platform rescue,
and thrown sensor-strike proxies are withheld for fixture-only bodies:
segmented wizard support and fixture-wise high-speed sweeps need their own
verification before those hollow shapes enter gameplay. The next adapter
slice must verify and claim real glyph ranges plus visible shell paint in
one publication transaction, including mixed-source rollback and safe
healing of multi-source/split shell cohorts.

### U3.4b as built — mixed-source live adapter (opt-in checkpoint)

`WXT_PAINT_CONTAINMENT=1` in playtest/e2e implies U3.3. A verified
uniform three-sided (open-top) or four-sided frame with transparent
background and a single direct, plain ASCII alphanumeric text node can
compile to one real shell and individually measured letter bodies.
Every non-space source character must have an exact range, a preserved
text style, distinct non-overlapping measured geometry and a free claim
inside the cavity. The shell requires all measured paint sides, actual
edge bonds, and the same verified mask capability as U3.2. Nothing
guesses geometry from the DOM tag. A partial, styled, nested, edited or
over-budget frame retains previous fracture behavior; no decorative or
unmeasured contents get copied. Cargo is bounded to 32 glyphs and all
existing live/drawn/body/rectangle caps still apply. Replace attached
side sensors only after the new shell and cargo relationship passes
simulation validation.

The same release batch can now own multiple paint-side masks and
individual text highlights. All masks open before any view is made;
a late refusal closes every opened mask and reattaches all bodies.
Healing follows shared paint hole IDs across all atoms of each body
(including linked splits), rather than only its first atom. Cap checks
include the destinations and source validity of the entire shared-mask
cohort. Text cargo remains individually healable. No new persistent
state, permissions or controls.

This is a **narrow experimental adapter**: test fixtures exercise
real DOM ranges through the extension controller using happy-dom with
mocked browser geometry/highlights, including mixed-source rollback.
Do not enable by default; real Chromium painting, carry/tilt feel,
fixture-wise wizard platforms and swept strikes are outstanding.
Attached cargo refuses ordinary grabs until its whole shell relationship
can be updated transactionally; normal grabs elsewhere are unchanged.
The next slice must finish fixture geometry support and make carry/tilt
usable without additional keybindings before proposing a playtest ZIP.

### U3.4c as built — playable fixture surfaces and physical carry

The opt-in containment preview now emits the actual upper edges of
each shell fixture (with its stable atom key and previous rotated
edge). Jay can drop into an open mouth, walk along an adjoining
tiled base, ride a moving shell and keep footing if his supporting
atom moves to another body after a split. S drops from the current
fixture level, including an adjacent seam, rather than suppressing
all floors in the compound. Ordinary box props retain their old
surface behavior. Dynamic fixtures remain one-way for Jay, as
existing props are; vertical wall/ledge grabbing on moving prop
geometry is deliberately not added in this checkpoint.

A resting or slow-moving shell can be grabbed by E/click on its
actual material; clicking the empty cavity does not pick it up.
Existing mass/throw-energy limits apply to shell mass, not its
bounding area. While carrying, the latest mouse aim around Jay
controls tilt (above = upright, sides = tipped, below = inverted).
The last angle stays when aim expires. Carry translation is
provisionally capped at 600 CSS px/s for fixture bodies only, and
the renderer follows their physical pose rather than drawing at
a teleported hand socket. R releases a shell at its current pose
and angle so independent cargo is not left behind by teleporting
the shell. E/click still throws with the normal launch semantics.
Combat's box proxy uses individual fixture bounds, not the filled
hull.

Singleton attached cargo can now be reserved for an ordinary grab:
the removed sensor makes the shell relationship unresolved until
the zone refreshes, which refuses a shell strike while the
authority owns a pending claim. This supersedes U3.4b's temporary
grab protection. No extra key or persistent state.

Remaining limitations: per-fixture high-speed one-way rescue and
thrown-shell sensor sweeps still need real geometric implementations;
moving props remain one-way (no dynamic ledge hang/wall jump). The
tilt controls and 600 px/s cap are provisional; real Chromium
visual/performance and feel have not been approved. Prioritize the
manual Physics Laboratory next, then use it to finish those gaps
and tune the complete physics preview rather than adding more
material-specific systems.

## U4 — shared material operations

Generalize lifting and throwing using material mass/capacity; migrate supported
surfaces without adding controls. Magic later applies bounded transformations,
bond changes and forces to these same objects. Keep source ownership, restoration,
resource budgets, and the engine's deterministic input/output contract.

## Private physics laboratory (playtest builds only)

Open **Options** from the Web Wizard toolbar icon's context menu
(or Extension options under the unpacked extension's details).
Jay summons automatically in a real, extension-owned page. The
same rig, controls, collider scanner, combat, source masks,
material graph and physics engine run in nine small authored
chambers. All physics-preview flags are on here; ordinary pages
retain their existing preview switches. Switch chambers or choose
Reset chamber to start from a fresh document; Dismiss Jay restores
the specimen page. Backquote opens tuning, backslash the level
inspector, and K the normal keys card. The toolbar counts live,
loose, freed, refused pieces and open source masks.

The lab has a per-summon memory-only authority sharing the real
protocol's Store decisions, no Wikipedia identity, no recording,
no telemetry, no cross-tab claim and no production inventory
access. This is a controlled fixture, not a substitute for
Wikipedia playtests. It does not grant new permissions or ship
in release/e2e builds. The image chamber uses the page's own Commons
image and may be unavailable offline. Real Chromium verification
and owner feel approval are required before the lab can serve
as evidence of the preview's visual or interaction quality.


## Integrity stabilization after the laboratory

- Source-scoped text, image, rule and paint holes preserve coincident foreign
  surfaces. Shared image masks reserve one pooled rectangle; paint masks do
  not use the pool. Thick flat horizontal rules use three solid fragments.
- The rider's transport is included in the page-wall sweep; a moving support
  cannot lift Jay through a page ceiling or push him below a solid floor.
  Real fixture ledges track atom identity across motion and body splits.
  Debris sides remain one-way as specified by ADR-023; no new wall-jump policy.
- Fast sensor impacts get a swept fallback; fixture shells use actual fixture
  paths rather than the empty hull. The same per-step fracture gate applies.
  One-way rescue also checks the shell's actual fixtures.
- Readable page CSSOM is sampled in bounded batches during physical preview.
  The game's own mask sheet is excluded. Cross-origin opaque CSS and changes
  between samples are not guaranteed detectable immediately.
- A direct physical kick uses the existing combat impact spark at its actual
  contact. Stroke attachment floors use measured stroke thickness, not the
  incidental aspect ratio of a fragment.

These are integrity fixes, not a new material-feel or animation approval.
Browser timing, high-speed stress cases, CSSOM polling cost, and creative
playtest tuning remain release gates. No new controls or permissions.
