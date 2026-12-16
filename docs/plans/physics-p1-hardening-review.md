# P1 hardening follow-up — proposed amendment, not a merged ADR

Base: P1 commit `4ce2eb0`. This branch is independent of the ongoing P1 implementation. It is a review candidate; do not merge into main before architect review, full CI and owner playtest.

## Owner ruling: restoration is exceptional

A material fragment is a physical part of the page for the lifetime of the current layout epoch. Sleeping is a physics optimization, not a resource deletion policy. Neither elapsed time, viewport position, another blocked source, nor a full loose-body budget is a reason to heal. At the cap, refuse new fractures; never evict existing material. Displacement of ordinary inventory props still follows the existing float-home policy. Current exceptions for material: dismissal/navigation, layout replacement, host revoking the game's mask, and escape beyond the page bounds when the source is clear. Layout replacement invalidates source geometry and resets the material epoch, including held material, before rebuilding. No persistent damage across layout epochs yet; future work should preserve damage by stable anchors.

## Ownership / fracture transaction

The exact DOM range or element, not the prop ID or center of its screen box, is the exclusivity key. Reserve before ordinary asynchronous grab; reject overlapping source ranges or ancestor element claims; release on rejection and consume on successful mask creation. Check current text and boundaries before committing. DOM remains read-only; CSS highlights, stylesheet and overlay catcher still implement displacement. Source-specific collision cuts affect only the line the fractured word came from. Ordinary grab cuts retain their existing behavior.

A solver page-weld overload proposes a pending break. In the post-frame task, resolve the actual word again, validate the source box, reserve it, allocate its view, cut/mask the source and promote the existing body to the prop map. If a preflight fails, cancel the pending fracture rather than destroy the word. Promotion removes only its page weld, retains unbroken neighbor bonds, changes sensor/filter/user data, and preserves its motion (linear/angular speed caps). Separate page and neighbor failure; anchors bonded directly to loose material remain active beyond the zone. Detached material is local-only, cannot enter the bag or navigate, and does not produce inventory, Authority, replay or telemetry events. Ordinary inventory acquisition/release remains Authority-controlled. This is a proposed narrow exception to the original plan's use of the grab path, not a weakening of saved/shared ownership.

## Impact model

Approximate visible glyph extent with detached Canvas TextMetrics; collision stays rectangular. Heavier approximate glyph area yields more mass and larger page-weld thresholds. No pixel-perfect ink integration, no raster readback, no new permissions. Local fragment pickup checks a provisional mass ceiling. Ordinary image/heading carry limits are not changed in P1 pending balancing.

A kick tests its forward boot reach and a clear line of sight; its own target platform is not an occluder. A hard landing needs both sufficient drop height and closing velocity at the actual contact before the controller snaps, and strikes only the contacted line (not the line beneath a prop). Reset fall tracking on respawn, teleports and level changes. The existing controller still resolves the landing before fracture is proposed; same-tick fall continuation through a collapsing surface and momentum-sensitive ledge failure require a future controller change. Prop sensor collisions use a closing normal estimate and equal/opposite impulses capped by available normal momentum, rather than transferring more momentum than the projectile loses. Rotated/complex contact normals and high-speed time-of-impact remain approximations.

## Scope and review gates

P1 plain words only; no P2 letters, P3 borders, images, or whole-page destruction. No schema/normalization/permission/telemetry changes. Tunings are provisional; playtest mass, kick targeting, cascade size, hard drop threshold, carry and the cap. Validate no idle cost, restore, bundle/frame/startup budget, latency, determinism, DOM ownership, and all existing F0–M3 checks. Added regression cases for source overlap, reservations, changed text, scoped cuts, pending/cancel/commit, capacity, bond preservation and persistence after the ordinary healing timer. Test on Chromium with real extension before release; a sparse source checkout cannot certify full CI.
