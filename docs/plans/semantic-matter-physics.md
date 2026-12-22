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
catalog of the document. At S0 the live-zone rebuild still reconstructs attached
compounds, and cross-representation geometry (e.g. overlapping visual
layers) is not unified by span identity. The old layout epoch policy still
applies. Admission scans the bounded compound set; measure its cost before
expanding activation limits. No new material tuning or player-facing controls.

## S1: one activation planner (implemented in the next slice)

The host's layout pass now constructs a desired active set of measured text,
rules, image tiles, paint and frame cohorts in pure prepared records. Planning
does not create Planck bodies. Identity, final capacity, materials, bonds and
containment geometry are checked before publication. A container replaces
its planned sides with the same shell atoms and independent cargo in one
operation; a refusal leaves the original side plan available for support
network fallback. This also fixes the S0 CI regression where creating the
shell before removing its side bodies violated unique identity.

At commit, exact matches of atom identity, home geometry, material, attachment
flags, fracture policy and resolved bonds retain their existing solver body.
Only the active-set delta changes fixtures. Support and containment relations
are mapped from temporary planning IDs to actual body IDs. Detached bodies
are not part of the diff. The existing source generation checks and remembered
cracks/cuts remain in force; real layout epochs still reset attached matter.

This is an incremental activation layer, not a persistent full-page graph.
It still measures the live zone on refresh, and a changed run is rebuilt as a
unit. General cross-layer source identity, source revisions across arbitrary
DOM edits, incremental DOM measurement, and preservation across real layout
epochs remain open. The bounded signature/validation cost needs browser
measurement. No change to controls, tuning or persistence.

## S2: interaction publication (first migration)

Ordinary carried props now optionally carry a matter key and source span
in their existing solver record. The extension assigns a session-local key
to ordinary objects and the same canonical article-text span as the source
ledger when applicable. Direct admission and planned activation check these
records against attached and detached atoms. The existing matterAt projection
includes ordinary bodies. Returning items use the same text claim path;
if their source cannot be reclaimed, they remain transported items.

A synchronous host publication boundary stages mask, body and view resources,
with reverse-order compensation on refusal or acquisition failure. Ordinary
grabs enter this boundary only after Authority confirmation. Fracture uses
the same boundary for individual and shared masks and views; its existing
claim/reattach compensation remains the outer transaction. A failed visual
publication no longer reports a successful release to the character controller.
Both local debris and confirmed ordinary throws use one physical launch path.

This does not change Authority or inventory semantics. Source claims are
still reserved before the asynchronous grab grant, and a refused grab
re-reads the zone rather than restoring the original attached body ID.
The transaction compensates successfully acquired resources, not arbitrary
partial writes inside a throwing allocator. Unexpected cleanup failures
still go to the existing game guard. Source-less transported items and
whole-element grabs retain existing mask/element exclusion rules; canonical
cross-layer image and paint identity is not yet unified. Restoration still
uses separate timed ordinary and immediate ephemeral policies; a common
restoration transaction and full failure injection across authority latency
remain S2 follow-ups. No new gameplay tuning.

## S2b: whole-image ownership, source leases and retirement

Whole-image grabs now reserve the same source namespace as image tiles.
The full span covers all possible tile indices (up to sixteen), so changing
the grid on reflow cannot admit a duplicate while the whole image is held.
The solver permits extraction of an entire attached shatter cohort, never
a subset. The existing support and containment restrictions still apply.

Before an asynchronous grab, capture exact text-node identity and contents,
whole-element text and link target, or the image element and URL attributes.
Before publication, require the captured source to remain connected and
unchanged. Text grants also require the same cached reading revision.
An invalid page grab is refused; a transported item whose home became
invalid remains a source-less arrival. Re-measure the extraction position
at publication. A late successful grant for a reconciled-away object is
retired in the room without publishing a local object.

One synchronous retirement operation now handles ordinary float completion,
stow/reconciliation, loose pieces, epoch restoration and capacity cohorts.
It plans mask ownership before retiring bodies and views, closes only masks
with no remaining owner, then releases source claims. Existing float timing,
capacity eligibility and layout epoch policy remain distinct. A confirmed
ordinary heal waits for a resting body that supports neither Jay nor another
body and a clear destination before starting its float; recheck after the
authority round trip. No new controls or material tuning.

The operation is not a reversible transaction for arbitrary failures inside
destructors; unexpected exceptions still go to the game guard. Whole heading
and link spans, rest-of-page text, cross-layer paint/rule identity, persistent
source revisions across arbitrary edits, and exhaustive authority fault
injection remain open. Conservative text revision refusal may require a
retry after an unrelated content edit. The room protocol gains one request, `release`, so a grant that outlived its view goes home instead of staying held (ADR-011, as-built note); nothing else in it changes.

## Subsequent slices (not implemented)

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
