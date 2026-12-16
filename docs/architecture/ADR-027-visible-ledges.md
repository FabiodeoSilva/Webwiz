## ADR-027: Ledges come from what you can see

**Status:** Accepted (owner direction, 2026-12-15) · **Date:** 2026-12-15 · **Deciders:** Project owner, architect
**Amends:** ADR-025 decisions 2 and 4 (what a ledge is); the layout scan's visible-surface rules (`adapters/wikipedia/layout.ts`, extension doc 5.5). Read with `pnpm doc "ADR-027"`.
**Creative principles:** protects "geometry follows rendered appearance, not HTML semantics" (owner, S1 round 1, 2026-12-08) and "the player predicts what the wizard can grab by looking at the page" (owner, 2026-12-15).

### Context

The owner: a ledge exists because a visible physical surface ends, not because a collision rectangle has an endpoint. Text lines, images, visible boxes, the edges of extracted holes and props all qualify; invisible HTML boundaries never do. Collision, ledges and what the player sees must come from one geometry, and the player must be able to predict a grab by looking.

The visible-surface scan (S1 round 1) already builds geometry from what's drawn, and B2 finds ledges in that same level. Five gaps remain: hole edges were excluded from ledges (PR #135); a background or border counts as drawn even when it doesn't contrast with what's behind it; surfaces covered by a sticky header or an overlay still count; a line's end can include a trailing space's box; transformed elements give bounding boxes, not their drawn shape.

### Decision

#### 1. One effective geometry

The level the adapter builds, after our own holes are cut, is the only geometry. Collision, ledges, ledge hints and the level inspector all read it. Nothing else creates a surface or an edge. A test checks that every ledge the sim can catch is one the hint function shows, and the reverse: they're the same function.

#### 2. What counts as drawn (the scan, tightened)

| Case | Rule |
|---|---|
| Text | A line's surface spans its ink: leading and trailing whitespace boxes are trimmed from its ends |
| Background | Counts only if it contrasts with the effective background behind it (the nearest ancestor that draws one, else the page's): alpha above 0.1 and a visible color difference. A white box on a white page draws nothing |
| Border | Counts only if it contrasts with the background on both sides of it, by the same test |
| Covered | A surface fully under an opaque fixed or sticky element (the header, a banner) at scan time is dropped; an end under one isn't a ledge. Checked once per scan against the few fixed or sticky boxes, not per element |
| Transformed | An element under a rotation or skew keeps its box for collision but has no ledges, until shapes are supported |
| Images | The element's box. Transparent margins inside an image are a known limit (later: alpha bounds where the image allows reading) |

#### 3. What a ledge is

A ledge is a point where a visible surface ends with open space beside it wider than the wizard:

- the last or first letter of a line;
- a solid's top corner;
- the cut ends of a hole wider than the wizard (this reverses #135's exclusion);
- a prop's top corners (step B6, owner, 2026-12-15).

Not ledges:

- an end that runs straight into something drawn (a line ending against an inline image, two boxes flush);
- a gap the scan bridges because something drawn fills it;
- anything from section 2's "draws nothing" rows.

#### 4. Seeing ledges without drawing over the page

- **Contextual hint:** while the wizard is in the air, ledges he could catch within about 0.5 s show a small glint at their corner, at most 4 at a time, fading as he moves away. Nothing is drawn while he stands still, and nothing stays on screen. With reduced motion the glint is a static mark. It counts against the element budget.
- **Hanging pose and climb:** as in B2-06, a recognizable hang and a short climb transition that never delays input.
- **Level inspector (dev):** shows every ledge with the reason for any edge rejected.

#### 5. Tests

- One fixture case per row of section 2, and per ledge and non-ledge case in section 3: white-on-white box, a line under the sticky header, a rotated element, a trailing space, a line ending at an inline image, narrow and wide holes.
- The consistency test of decision 1.
- Start-up and frame budgets hold; the contrast check uses computed style the scan already reads, and the cover check is a handful of box intersections.

### Consequences

- **Easier:** what you see is what you can grab; holes become climbing holds.
- **Harder:** collision changes too. Boxes that were invisible solids stop being solid anywhere on the page, so playtests may feel the difference. That's intended by the principle.
- **Revisit:** image alpha bounds; shapes for transformed elements; props (B6).

### Action items

1. [ ] The scan rules of section 2, with fixture tests (adapter).
2. [ ] Ledges per section 3, hole ends included (sim, in the B2 rework).
3. [ ] The contextual hint and the hang pose (render), with the consistency test.
