# Semantic Matter Physics: proposed architecture and staged migration

Status: experimental, not a replacement for the existing architecture decisions.
S0 is the first implementation slice. No release or creative approval is implied.
The integrity branch remains the comparison baseline.

## Why refine the model?

The current preview already has material properties, stable atom keys, explicit
bonds, support networks, containment, and an exclusive source ledger. The
remaining architectural seam is that Level, the live zone, the prop system and
the source ledger each describe different parts of the same reality. Static
platforms and dynamic bodies have different contact policies; an ordinary grab
can bypass the matter graph. A new physics engine would not resolve this.

## Target

The document is the source of semantic identity and measured appearance.
A sparse matter graph describes the same source across physical activity levels.
Planck is a numerical rigid-body solver, not the owner of semantic state.

| Responsibility | Authority |
| --- | --- |
| Source identity and validity | Adapter measures source-local spans and revisions |
| Displacement ownership | Pure source-span authority, exclusive across owners |
| Geometry and material | Measured shapes, explicit material profile and constraints |
| Bonds and support | Stable atom relationships, independent of solver body IDs |
| Motion | Solver projection of active matter, deterministic fixed steps |
| Visual publication | Host source masks and snapshots, committed with displacement |
| Character contact | Shared geometry queries with explicit gameplay policies |

A body ID is a temporary solver grouping, never a semantic identity. Source
spans are half-open in source-local coordinates (UTF-16 offsets, fractional
stroke coordinates, tile indices). They are not globally persistent IDs across
arbitrary DOM edits. A source revision must invalidate stale measurements.
Unclaimed spans belong to the document. They need not allocate a physics body.

## Lifecycle and invariants

Dormant -> active attached -> suspended or detached -> carried/dynamic/settled.
Restoration returns ownership to the source and may deactivate the solver
projection. Settled does not mean restored; sleeping debris is still matter.
A crack changes an attachment; a cut changes a bond; a split changes a body
grouping. None changes source identity. Granularity changes must partition
source coverage rather than duplicate it.

1. Exclusive source coverage and unique active atom keys.
2. Admission and publication are all-or-none for each physical operation.
3. Body regrouping cannot duplicate or lose source coverage.
4. Dormant matter has no solver allocation. Budgets restrict activation, not
   the existence of matter. Refused activation changes no source ownership.
5. Geometry revision is separate from identity; stale geometry cannot authorize
   a destructive operation.
6. DOM, source masks, network authority and Planck stay behind existing
   boundaries. No remote code, new permissions or normalization changes.
7. The existing one-way platform feel is a gameplay contact policy, not a
   claim that every material is a one-way rigid body. Any new contact policy
   requires explicit design and regression tests.

## S0: source identity (this PR)

- Extract the existing exclusive interval ledger into the pure sim package;
  the extension uses it directly through its existing bridge. No second ledger.
- Validate intervals, reject overlapping subdivisions, preserve exact retries,
  roll back ownership on rejected or throwing publication, transfer exact spans.
- Add optional source spans to admitted atoms. The real extension supplies
  them for measured text, rule, image and paint atoms. Refuse duplicate keys
  or overlapping source spans across all active and detached compounds.
- Expose matterAt(key), a read projection of the existing compound records,
  not another mutable registry. Source partition includes unclaimed gaps.
  No body is allocated for dormant matter. A missing solver key is not
  evidence of destruction.
- Tests cover identity through activation, release, carry and throw, source
  transfer and restoration, and existing real grab-versus-fracture laws.

This is intentionally not a full graph replacement. Ordinary props still
use the legacy path, and unclaimed source intervals are not a complete
catalog of the document. The live-zone rebuild still reconstructs attached
compounds, and cross-representation geometry (e.g. overlapping visual
layers) is not unified by span identity. The old layout epoch policy still
applies. Admission scans the bounded compound set; measure its cost before
expanding activation limits. No new material tuning or player-facing controls.

## Subsequent slices (not implemented)

S1: one activation planner. Represent geometry/material/source revision
before solver admission. Resolve overlapping visual representations, preserve
attachment and bond damage through zone movement, and diff the active set
instead of rebuilding everything. Test reflow and activation churn.

S2: one interaction transaction. Route grab, kick, throw, support loss and
restoration through the same matter operations. Keep source ownership,
solver state, capacity reservations and visual masks atomic, including
failure injection and rollback. Migrate ordinary props incrementally.

S3: one contact query model. Static geometry and dynamic fixtures expose the
same identity-bearing surface query. Jay, props, impacts and supports use
explicit contact policies. Keep one-way movement feel and source-scoped
collision masks until an alternative passes parity tests.

S4: material and relationship laws. Generalize fracture thresholds and
support behavior by measured shape, thickness and connection geometry.
Avoid tag-based physics branches. Keep existing profiles as comparison
fixtures; do not invent universal constants without calibration.

S5: lab instrumentation and validation. Inspect source span, atom key,
solver grouping, phase, material, constraints, impulse and refusal reason.
Replay deterministic action sequences, test source edits and resource
pressure, and compare actual Jay playtests against the integrity baseline.

Each slice must be independently reviewable and reversible. Existing CI,
browser restoration, frame budget and permissions gates stay in place.
No merge until the relevant tests and owner playtest are accepted.
