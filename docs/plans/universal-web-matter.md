# Universal Web Matter — incremental migration

Post-P4.2 direction: do not add another element-specific physics engine for
containers. Translate measured page paint to physical data. Keep the existing
Planck wrapper, bounded live zone, source/claim ledger, and reversible masking.

## U1 — material and assembly boundary (this PR)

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
already destructible. The current progressive solver still uses a chain and
does not infer arbitrary topology.

## U2 — explicit topology

Represent bonds by stable atom IDs, with face/contact geometry and strengths.
Migrate existing ordered runs as chain graphs and existing shatter cohorts as
atomic release groups. Permit 2-D connected components and multiple supports;
after a cut, each unsupported component becomes one rigid body. Keep one
source claim and one publication transaction per released group. No unbounded
graph or particle growth.

## U3 — visual surface decomposition and containers

Use scanner ownership to distinguish painted strokes, backgrounds, textures,
glyphs and containment. Mask only the relevant paint layer; scope collision
cuts to its matching surface instead of unrelated text or links. Support
verified simple surfaces first; complex paint that cannot be reproduced and
restored stays non-destructive. Containment is separate from rigid cohesion,
so contents can slide out of a broken, tilted shell.

## U4 — shared material operations

Generalize lifting and throwing using material mass/capacity; migrate supported
surfaces without adding controls. Magic later applies bounded transformations,
bond changes and forces to these same objects. Keep source ownership, restoration,
resource budgets, and the engine's deterministic input/output contract.
