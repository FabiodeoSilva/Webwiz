# WEB WIZARD
## The Physical Web — design, architecture and implementation RFC

**Revision:** 1.0 · Proposed for owner and architect review · 16 December 2026  
**Scope:** Season 0, Wikipedia-first, single-player desktop extension  
**Audience:** Creative director/product owner, architect, builder, QA and future maintainers  
**Status:** Design proposal, not an approved ADR, merged implementation or replacement for existing architectural decisions.

---

## Executive decision

Web Wizard should move from treating real web pages as static platformer levels with detachable props to treating them as **a visually derived, locally destructible material world**. The internet is not merely the backdrop, nor the source of randomly arranged obstacles. Its typography, rules, borders, images, boxes and other visible marks become material with weight, cohesion, resistance, inertia and failure behavior. The player discovers how the visible webpage behaves by touching it, jumping on it, pulling it, kicking it, breaking it, carrying its fragments and using them to solve physical problems.

This new direction changes the emphasis of M3. Conventional enemy combat, spells and health can remain in the project; they should not define its core. The recommended next engineering investment is a dedicated **D-track (Destructible World)** that first proves a single breakable paragraph is enjoyable. Enemies, traversal challenges and eventually puzzles should exploit the same physical laws, not require separate scripted interactions. Do not indefinitely postpone a playable release in pursuit of a complete physics sandbox.

The proposed technical design deliberately preserves the current extension's most valuable decisions: on-demand injection, two game drawing layers, no destructive modification of host-page structure, visual-first collision, deterministic fixed-step gameplay, data-only tuning, stable semantic anchors, service-worker-owned storage, request/confirm/reject for persistent inventory, page-action safety, and the existing CI gates. It introduces a visual-material model and source ownership ledger inside the existing simulation architecture; it does not introduce a competing physics engine, inventory or page scanner.

### Product promise

> What you see is what you can play with. Size, weight, construction and movement matter. Every mark belongs somewhere. If something breaks, its pieces remain understandable and useful. It is your temporary, magical physical interpretation of the internet; the real page is never damaged.

### The first proof, not the final product

A player summons Jay on a small article or controlled fixture. They can walk and jump normally across the same familiar typography. They spot a weak underline or a line of text, strike it, see and hear a physical reaction; part of it detaches and the original support disappears. A strong drop can tear a letter away during a ledge grab. A detached text line can tilt, loosen and spill readable characters. Jay can stand on, pick up, put down or throw its loose parts. The player can dismiss the extension and see the original page restored. No extra combat vocabulary or page permissions are required.

For the initial proof, support only the text fracture and compound behavior that can be made safe. The underline and other non-text examples are target experiences after the relevant masking capability is demonstrated. No milestone is entitled to claim a feature works merely because it looks good in a mockup.

---

## Table of contents

1. Design opportunity, critique and non-goals
2. Existing architecture and compatibility baseline
3. Player experience, controls and learning
4. Physical grammar: primitives, matter and bonds
5. Mass, strength, stiffness, cohesion and friction
6. Detailed feature catalog and emergent combinations
7. Procedural topology and fragmentation
8. The tilting text compound and spilling letters
9. Unified impacts, structural movement and melee
10. Visual acquisition and source identity
11. Source ownership, persistence and restoration
12. Collision and simulation contracts
13. Rendering, animation, sound and accessibility
14. Architecture boundaries, data and integration contracts
15. Performance and deterministic degradation
16. Lifecycle, reflow, navigation and the open web
17. Testing, quality gates and playtest methodology
18. Revised roadmap and delivery increments
19. Risk register, proposed ADRs and owner decisions
20. Definition of done and implementation handoff

---

# 1. Design opportunity, critique and non-goals

## 1.1 Why this route is different

Web Wizard's value is the overlap of game space and ordinary internet space. A traditional platformer has handcrafted worlds and carefully placed enemies. Here, the website supplies its own visible arrangement of matter, and the browser supplies the context. A newspaper headline, a scientific equation, a photo gallery, a dense article, a navigation bar and a minimalist portfolio can all produce different natural play spaces without requiring bespoke levels. Visual design itself becomes level design. This is also the strongest connection to the animated series' fiction: Jay treats web concepts as physical objects and enters conceptual planes. The player's real browser is one of those planes.

The early web animation tradition, where a digital interface becomes physically confrontable, is an inspiration for the concept—not a specification to reproduce another creator's characters, assets, scenes, sequences or exact mechanics. Web Wizard should establish its own visual material rules, character motion, interaction grammar, narrative and art direction.

A well-designed sandbox invites the cycle: observe, form a hypothesis, act, watch the consequence, improvise, repeat. A player who breaks an underline can use the result as a new tool. A player who misunderstands a fragile ledge learns to approach it at a different speed. The next page presents different arrangements of the same rules. This kind of curiosity and mastery is more valuable than a page that merely respawns enemies.

## 1.2 Hard critique of the idea

- **More physics is not automatically more fun.** If every landing damages something, there is no stable floor and the player learns to fear ordinary movement. The default traversal must remain reliable; failure should be surprising the first time and predictable thereafter.
- **A real website is not a designed mechanical structure.** HTML nesting is not a beam network. Most whitespace is not a solid object. Treating layout ancestors as solid containers creates invisible walls and inexplicable collapses.
- **Realism can make interaction unresponsive.** An object may be too heavy to lift, but the response must be instantaneous and expressive. Avoid lengthy simulations of effort, obscure thresholds and control lockouts.
- **If all destruction is permanent, the page becomes exhausting and traversal collapses.** The player needs reversibility, reliable escape and stable world areas. If healing is automatic and immediate, the debris looks fake. Neither extreme is desirable.
- **A player's sense of cause and effect is fragile.** Needing to wait for the next frame to cut a collision, seeing an invisible collider, or picking up a fragment that reappears in the same location will ruin the illusion disproportionately.
- **Website damage must not become website interference.** Browsing, selection, clicking controls outside the game's active interaction scope, accessibility, navigation and page restoration are engineering constraints, not afterthoughts.
- **A giant system can kill the project.** The full internet contains arbitrary CSS, fonts, SVG, shadow roots, canvases, dynamic ads, cross-origin media and sticky surfaces. An incremental capability ladder is essential. Visual-first is a design law, not a claim that arbitrary browser paint is separable with current extension capabilities.
- **An impressive technical demo can still lack a game.** Each new property must create a choice, a consequence, a readable discovery or a new technique. D0–D5 must not turn into a multiyear simulation project. Keep the existing basic play loop working at every checkpoint.

## 1.3 Design pillars, in priority order

1. **Fun and control responsiveness:** Jay remains a joyful acrobatic character. Ordinary movement survives the new system.
2. **Visual causality:** the shape, thickness, size and movement of an object explain its physical behavior. No invisible obstacles pretending to be visible matter.
3. **Consistent material intuition:** similar visible constructions have similar behavior independent of HTML tag names. Visually different objects may share a material family while differing in mass or geometry.
4. **Emergence over special cases:** one impact system, one source ledger, one contact geometry, several composable material laws.
5. **Reversible play:** original host content and control behavior are preserved, all temporary alterations have a safe restoration path.
6. **Locality and scale:** complexity is activated near the player and actual moving fragments, not everywhere on a long page.
7. **Teaching through curiosity:** inspection explains what the player actually contacted; visual physics remains distinct from facts about browser construction.

## 1.4 Non-goals for Season 0 D-track

No general FEM/soft-body engine, computational fluid dynamics, per-pixel runtime collision, real-time font outline decomposition for every character, destruction of the real DOM, page-content uploads, screenshots as a substitute for safe hiding, automatic button/form activation, editable content manipulation, persistent cross-page rubble, arbitrary iframe access, multiplayer world synchronization, sandbox scripting by the player, or guaranteed arbitrary CSS paint decomposition.

Do not simulate every element at rest. Do not create procedural fractures that are purely cosmetic but claim they affect physics. Do not retire M1/M2 features to make the prototype easier. Do not secretly add permissions, analytics, keybindings, inventory schemas or a changed normalization algorithm. Do not prescribe universal numerical values before playtesting.

---

# 2. Existing architecture and compatibility baseline

## 2.1 Context and evidence

This proposal builds on the owner's supplied project brief, design discussion and the available local review excerpts of the Webwiz project, including `packages/sim/src/level.ts`, `packages/sim/src/world.ts`, `apps/extension/lib/props.ts`, `docs/plans/M3.md` and `docs/plans/M3-portal-kick-review.md`. The local view is partial and may not match current main or the latest branch. Before implementation, the architect and builder must reconcile this proposal against main, all relevant ADRs (especially ADR-023–026), the actual test suite, current PR status, Planck integration, current controller, and source extraction/restoration contracts. This is not a full repository audit.

The reviewed Level is already the common geometry source for the controller and static physics bodies, storing line platforms and rectangular solids in a spatial grid. It supports incremental scans and rectangular holes; its platform `piecesOf` exposes uncut spans, and its holes version tells physics when to update geometry. The reviewed movement controller distinguishes ground, wall, ledge and air contact; it detects landing and ledge transitions and treats airborne/carrying/locomotion separately. The existing props manager performs extraction, snapshotting, rendering, restoration, and Authority-governed persistence. The portal-kick review explicitly treats a link kick as an action pose that does not automatically damage enemies or change geometry. These are foundations worth keeping.

## 2.2 Non-negotiables carried forward

- No changes to host DOM structure; no wrappers around individual glyphs; no replacement text nodes, inline host edits or canvas screenshot overlays. Only the existing authorized game layers and reversible visibility mechanisms. Existing Custom Highlights and approved image masking must be reviewed before extension to further paint types. Restore the host to the same state it would have without the game, allowing for legitimate page changes by the page itself; maintain the existing byte-identical restoration gate in controlled fixtures.
- Nothing active on an unsummoned page; no persistent page observers, material cataloguing, preloads or scripts added merely for future play.
- Pure strict TypeScript simulation and protocol: no DOM, real clock, unseeded randomness, storage, networking or effects. Fixed timestep and stable ordering.
- One geometry and source authority per active session. Movement, props, hits, ledge selection and enemies consume the same effective surfaces; no competing damage-map collision world.
- Service worker alone writes persistence. Existing inventory Authority, revision checks, latency tests and existing stable item identities remain authoritative. Temporary fractures are simulation state, not persistent saves.
- Keep normalization v5 frozen and wire schema unchanged in initial D-track. Semantic text anchors remain source identity, not visual pixel positions. No new permission without documented review; no hidden `all_urls`, screenshot or debugger capabilities.
- Use existing page-action allowlist. Real link traversal is deliberate and revalidated. A collision or fracture never activates hyperlinks, toggles controls, plays media, submits a form or navigates by itself.
- Only opt-in anonymous counters allowed through existing closed telemetry schema; no text, font names from pages, URLs, page titles, source IDs, DOM excerpts, images, screenshots or detailed traces. Debug output stays local; any new counter needs explicit approval and gate update.
- Assets ship with extension; site images use existing permitted page image handling. No remote code, external runtime fonts or unapproved network requests. String resources locale files; no Wikipedia logos or marks.
- Existing startup, frame-time, restore, package import, zero-idle, bundle-size (≤400 KB gzip), latency, permissions, normalization goldens and 360-layout anchor invariance gates remain green. Do not weaken a gate to fit the new feature.

## 2.3 Existing features that must remain intact

Movement (including wall jump/slide, ledge hang/climb, double jump, sprint/crouch/slide when present), navigation (F/V, Back/Forward, supported sections), targeting and reach, E ordinary element grabs/throws, R drop, Q inspect, Tab target cycling, I inventory, race-safe saved items, pause, link props, echo/ghost position replay, resize/reflow safety, on-demand page eligibility, accessibility and one active wizard across tabs.

The D-track should extend common contact and extraction abstractions instead of splitting the game into old and new modes with different behavior. A development feature flag may isolate risky experiments, but should be local packaged data with a documented default, and must not change permission or telemetry behavior. The owner can use a fixture to playtest before wide enablement.

---

# 3. Player experience, controls and learning

## 3.1 Core loop

1. **Read the world:** see a narrow platform, thick heading, heavy image, loose edge or promising gap.
2. **Touch it:** normal contact is reliable; subtle movement, sound or resistance gives an immediate physical hint.
3. **Experiment:** kick, pull, jump, drop, land, hang, place or throw. No material-selection menus.
4. **Interpret the result:** wobble, crack, detach, tip, spill, ricochet or remain intact. Failure to lift is also a readable response.
5. **Improvise:** use a loose piece as a step, shield-like barrier, projectile, lever or bridge where supported. Use a broken edge for traversal. Find an alternate route rather than being required to smash everything.
6. **Move on or reset:** leave temporary damage behind, safely heal when eligible, or dismiss. The page remains the page.

The desired payoff is for a player to discover a combination not explicitly authored by the developer. Examples: use a heavy dot to knock a stack of letters over, slide under a tilting panel, throw a thin fragment into a weak line, or create a temporary foothold from a word. Not every example is in the first release; the laws should make them possible later.

## 3.2 Input budget: no new destruction keys

| Existing action | Destruction interpretation | Guardrail |
|---|---|---|
| Walk, jump, wall jump | Normal traversal, collision feedback | Standard traversal forces below ordinary support-failure threshold |
| Sprint, slide, crouch | Greater momentum or smaller clearance | Momentum alone does not automatically break everything; preserve posture rules |
| Drop through (S) | Pass through permitted one-way platform | Does not secretly punch or intentionally fracture it; collision only if another surface is struck |
| E / near mouse | Grab eligible original or loose fragment; throw held one | Existing reach, target and single-purpose stateful action; no extra action chord |
| R | Place/drop held piece | Stable release and gravity; never duplicates the source |
| Current deliberate melee key (X in the reviewed prototype branch) | Kick/strike can produce material impulse | Reconcile with approved binding; no new key added here |
| F | Follow valid touched link, or existing allowed contextual action | Link-opening kick remains an explicit navigation gesture, not generic enemy damage or incidental fracture |
| V | Travel through a valid held link | Only existing legitimate link object; arbitrary rubble cannot synthesize navigation |
| Q | Inspect selected surface or fragment | Show what it is, why its game physics behaves that way, and factual HTML/CSS context |
| Tab | Cycle inspect/grab targets per existing contract | Stable candidate ordering; no hundreds of tiny hidden targets |
| I | Open existing inventory | Original supported props usable per existing rules; prototype rubble not baggable |
| Esc | Existing pause menu | Add a clearly labelled local restore/reset option only after owner approves; no default destructive reset hotkey |

If the player presses E on a piece too massive to hold, Jay reaches and strains, the object may move imperceptibly or produce a small reaction if it is loose, and the game returns immediately to control. It must neither fail silently nor claim that something has been carried. Prefer single taps and existing targeting. A later hold-to-tug gesture is optional research and requires control review; do not introduce it in D0–D3.

When F opens a real link through a kick, the action remains distinguishable from fracture: the deliberate link action validates the same target, authorization and page eligibility. A stray X, falling letter, moving fragment or foot impact never navigates. No damage system may route directly to the page action allowlist. Avoid new chords and combinations; if current approved sprint/crouch behavior already combines independently held states, it remains as-is.

## 3.3 Feedback before consequences

Player-facing material state is communicated through bending, shifting, a temporary separation line, a meaningful hit sound, restrained particles or body language. Telegraph failure during sustained load where possible. A sudden high-energy impact may fracture immediately, but trajectory and speed already telegraph the event. Avoid permanent health bars, rainbow material coding, arbitrary crack decals on transparent space and numerous text popups. A brief cue should be visible without obscuring the original page.

Inspect is a learnable aid, not a compulsory tutorial. Example: “This underline is a thin painted stroke. It is easy to bend in Web Wizard. CSS can draw it without a separate HTML element.” For text, use “These are glyphs—the visible shapes of type. Several code points may form one visible cluster.” The game never implies real CSS has mass, gravity or breakage. Provide optional concise help for unfamiliar reactions, progressive hints, and an accessible text equivalent.

---

# 4. Physical grammar: primitives, matter and bonds

## 4.1 The visual-material interpretation

The browser's visible layout is the input, not a complete physical representation. The adapter extracts supported paint primitives in document CSS pixels. The material model interprets each primitive into one of a small number of simulation types. Semantics may be retained for inspect, source identity, page action and safety; never determine material only from tag name. A border-left on a paragraph, the same stroke on a div and a visually equivalent horizontal/vertical rule should share a stroke material law after accounting for orientation and thickness.

| Family | Examples | Default physical proxy | Initially eligible? |
|---|---|---|---|
| Glyph/cluster | Visible type, punctuation, icon font if supported | Existing line span attached; group/box or simple convex proxy loose | Text only, after safe range mapping |
| Stroke/beam | Plain rules, underlines, simple borders | One-way top if horizontal, narrow solid if appropriate | D6 after masking feasibility; existing geometry intact before then |
| Sheet/slab | Images, solid backgrounds | Existing solid proxy or capped polygon | D6; image fragments only if reversible concealment/render proven |
| Edge/corner | Border sections, visible rounded corners | Thin beam, arc-like low-vertex shape | D6+; no automatic invisible box |
| Panel/compound | Visible filled surfaces with constituent components | Solid panel; supported children attached when evidence is clear | Later capability tier |
| Decorative/nonphysical | Text shadow, box shadow, glow, gradient without usable surface, transparent whitespace | None by default | No collision or fracture until explicit visual justification |
| Unsupported or protected | Complex paint, form fields, editable text, hidden/occluded content, cross-origin subdocuments | Existing safe static behavior if appropriate; otherwise no interaction | No destructive capability |

Visual primacy does not mean pixel-perfect geometry. A word can use its established one-way line support rather than a contour of every hole in every glyph. After detachment, smaller pieces can use appropriate simple convex approximations. Mass may estimate painted area separately from the volume used for stable collision. The original visible page should still be instantly readable. Do not turn empty layout cells or unpainted paragraph rectangles into new solids because they contain text.

## 4.2 Atoms, compounds and bonds

An **atom** is the smallest currently supported, claimable portion of a source. For text, it may be a visible grapheme/shaping cluster, not a Unicode code unit or necessarily one Unicode code point. For a stroke it could be a segment of a single side, subdivided later only under a deterministic rule. For an image it is initially the whole visible image; later it may become a finite set of non-overlapping crop regions. An atom is an ownership and material unit, not necessarily a currently instantiated rigid body.

A **compound** is a collection of atoms treated as one body or locally constrained group for simulation. Intact text line, intact word, detached line with loose characters, detached word, border beam and panel with attached content are examples. Compounds may be hierarchical in a lightweight latent description, but a leaf belongs to exactly one active physical ownership group at any moment. Do not instantiate the whole hierarchy globally.

A **bond** joins source parts or attaches a part to a page support. The minimum types are:

- `attachment`: piece ↔ fixed webpage anchor; detach removes a piece from its original place.
- `cohesion`: part ↔ adjacent part within a compound; failure splits a connected material group.
- `support`: physical contact/temporary structural relationship; if load capacity is exceeded, a real surface yields or fails.

Internal cohesion can be latent until interaction; geometry must not pretend a bond itself is a collidable invisible wall. Fixed attachment is a game abstraction of page location, not a claim about actual CSS. Support comes from contact between real visible surfaces; normal DOM parent-child relationships must not automatically create physical bonds between an unrelated background, text, image and decorative stroke.

Example: a text line is held to the page by distributed attachment; a force applied to its end can detach a local cluster or a longer cohesive portion. Once detached, its words may remain together. A later collision causes a cohesion split. The unsupported remainder stays anchored locally unless another explicitly represented bond fails. No whole-article avalanche merely because an HTML paragraph contains the rest of the article.

## 4.3 Visual scale and world units

Use the current world coordinate convention: CSS pixels in document coordinates, with current camera rendering transform applied afterward. Do not use physical monitor pixels, `devicePixelRatio`, canvas backing-store resolution or raw viewport coordinates to compute mass. A high-DPR display must not make the same visible CSS-sized element heavier. Browser zoom and responsive layout may change sampled CSS geometry or apparent scale; a detached object keeps the mass, dimensions and source membership frozen at detachment until it is restored or intentionally subdivided. An attached object's next visual snapshot can legitimately yield new geometry after layout change.

For tuning express reference quantities relative to a known in-game wizard mass, baseline 16 CSS pixel glyph and reference impact speed. The current controller already has em-related scale concepts; explicitly decide how wizard scale affects reference mass/speed normalization so different Wiki skins and font sizes do not wildly change ordinary traversal risk. Avoid mixing CSS pixel mass with Planck units or frame time directly. Use one conversion in the physics wrapper, with dimensional tests.

# 5. Material laws and initial tuning strategy

## 5.1 Mass is not collider volume

Use a dimensionless calibrated game mass:

```
A_visible = estimated covered area in CSS px²
m_raw = density(material) * A_visible / A_ref
m = clamp(m_raw, minimum_sim_mass, maximum_sim_mass)
```

`A_ref` is a packaged reference area. `density` defaults to the same order of magnitude for comparable visual matter. The total mass of a compound equals the sum of its atomic weights; where a physical proxy requires a numerical minimum mass or cap, retain the original logical weights and scale compound physics values consistently. Never independently clamp and renormalize each child on split so that tiny particles multiply mass or repeated merging loses weight. Very small approximations should be documented. Cap derived velocities/energy and numeric ranges; oversized objects can remain static/ineligible rather than receiving absurd physics mass. Reject nonfinite or negative dimensions and out-of-range material data at boundaries.

Estimation paths:

| Visible construction | Area proxy | Explicit limitation |
|---|---|---|
| Text | Measured range width × measured ink/line height × estimated coverage, using available font metrics/cached text measurements | Font ink coverage is approximate. Kerning, shaping, emoji, ligatures, variable fonts and decorations may affect appearance. Do not load fonts, trace a remote bitmap or perform cross-origin pixel readback. |
| Rule/stroke | Visible length × effective painted thickness, accounting for clipped portions where reliably measured | Fractional thickness can exist; do not round all thin lines to one value. Dash gaps are not mass. Geometry and thickness determine strength separately. |
| Opaque image | Visible displayed width × height, adjusted for known clipping or letterboxing if supported | No alpha analysis required in MVP. Transparent padding is an approximation; don't pretend pixels were read. Ignore natural image resolution for mass. |
| Filled panel | Measured painted region area, with safe treatment for simple cutouts | Transparent containers have no fullness mass. Do not double-count a separately represented edge or painted overlap as part of two atoms. |
| Mixed compound | Sum of owned visible components | Physical adjacency/bonds are explicit; nested layout alone is insufficient. |

A 64px heading glyph with comparable coverage is approximately four times the area of a 32px glyph. If density and shape are similar, it is correspondingly heavier, not twice as heavy. A 1px by 200px stroke contains roughly 200 CSS px²; a 2px by 200px stroke contains roughly 400 CSS px². Their tensile, bending and breakage behavior need not be proportional to that mass. A thin, long piece has leverage and limited stiffness; a thick, short piece can resist larger bending moments. Text glyph coverage should distinguish a narrow `i` from a broad `W`, while keeping font-specific estimates coherent across style and size. Don't model all line-height whitespace as ink.

Mass affects grabbing, holding, acceleration, angular inertia, collisions, throwing range, how much other bodies are displaced and how much load a support experiences. It does **not** imply resistance to fracture. A large fragile photo may shatter, a small thick stroke may be difficult to snap. The owner specifically wants large font and image sizes to limit pickup; mass is the shared mechanism, not an independent hardcoded font-size switch. The gameplay model should let a medium heading with sparse ink be easier than a very dense heading of the same font size, within clear usability bounds.

## 5.2 Strength, stiffness and toughness

Use separate parameters rather than one "material HP". Each material profile includes density/coverage policy, attachment toughness, cohesion toughness, support load capacity, deformation threshold, stiffness proxy, damping, static/dynamic friction, restitution, minimum fracture size and maximum permitted fragment count. Individual geometry modifies these properties.

Start with normalized impact energy and stress against finite capacities. A bond's resistance is a function of material, local cross section, orientation, intact span, existing strain, and whether it is attachment or cohesion. Thin strokes have lower resistance to bending; increasing thickness improves capacity and stiffness. For an ideal rectangular beam perpendicular to a bending axis, stiffness often scales with thickness cubed; in this game use only a **bounded, monotone** geometry law inspired by that relationship, not literal beam engineering or an obligation to solve physical equations. Choose the exponent/caps by playtest. A 2px stroke should visibly survive some deliberate tests that a matching 1px stroke cannot, but a 1px stroke is not automatically unsafe during an ordinary jump.

```
normalizedImpact = boundedImpactEnergy / referenceImpactEnergy
stressRatio = relevantDemand / localCapacity
```

A small impact produces no permanent damage; a stronger but subcritical load produces recoverable strain; a critical impact can fail a bond. For sustained load, use a bounded accumulation/recovery term only if needed. Do not add an independent global durability system or silently accumulate damage from harmless footsteps. Avoid per-bond healing timers running on every element on the page. Give strained/scarred active pieces a sparse state that can cool down or be restored.

Five distinct events: (1) safe contact, (2) visible elastic response, (3) visible strain/fatigue, (4) attachment failure, (5) internal fracture. A contact can do more than one at high energies if the evaluation is bounded and atom ownership is conserved. Each event carries the contact region, cause and material response, never a raw DOM reference.

## 5.3 Friction, restitution and inertia

Separate loose material interactions from attached line-platform pass-through rules. Friction is not derived from arbitrary color, brand, font family popularity or HTML tag. Default typography has moderate grip; simple smooth panels have lower grip when loose; beams can slide. Make variation visually legible rather than assigning dozens of special friction values. Restitution should give tactile low rebounds for hard small fragments, damp heavy pieces, and avoid uncontrollable bouncing. A heavy piece should move sluggishly under the same impulse and maintain believable angular inertia. Holding a very small and a near-limit heavy prop cannot feel identical.

The center of mass is computed approximately from the constituent weights and offsets. It changes after a piece is split or characters spill. Torque is driven by contact point relative to center of mass, not a random spin. Use existing Planck wrapper capacity for angular motion; don't fork an independent rigid-body solver. Collision proxy approximations may be softened for stable play.

## 5.4 Carry tiers and hysteresis

Base carrying on logical mass and safe reach/envelope, not an arbitrary `fontSize > N` if mass already captures it. Proposed tuning bands (ratios relative to a calibrated maximum carry mass `C`, not final numbers):

| Ratio | Reaction | Scope |
|---|---|---|
| well below C (e.g. up to 0.35 C) | Immediately grab, throw responsively | MVP |
| moderate (e.g. 0.35–0.75 C) | Stable pickup, lower acceleration/throw speed, visible weight | MVP after existing carry behavior review |
| near limit (e.g. 0.75–1.0 C) | Noticeable effort, grounded carry only if approved, short throw | Playtest; never introduce invisible movement penalty without feedback |
| above C | Refuse lift with an immediate strain cue; can still fracture or collide | MVP |

Don't convert a body into a persistent prop to test whether it can be carried. Preflight weight, reach, ownership and mask capability first. Heavy but loose objects may be displaceable through ordinary collisions or melee rather than E, once safe pushing is supported. If the game supports a two-handed carry pose later, it is an animation state derived from carry tier and not a new key. Do not silently change existing inventory item sizing or carry eligibility; the architect must reconcile ordinary legacy grabs before integrating mass limits broadly.

Freeze mass on extraction; use deterministic maximums/minimums and a small carry/deny hysteresis if state would flicker around a threshold. A carried item should not be dropped by a minor font reflow. If carrying limits would make existing saved items unusable, keep legacy behavior or explicitly migrate only after owner approval.

## 5.5 Initial calibration procedure

First build a reference lab containing 8/12/16/24/32/48/64px text, regular and heavy fonts, narrow/wide glyphs, short and long words, light/heavy display images, and simple 1/2/4/8px strokes. Use repeatable low, medium and high impact commands instead of relying on manually precise jumping. Debug panel shows local estimated area, logical mass relative to Jay, material profile, bond thresholds, normal speed, effective impulse/energy, capacity, reason for refusal, source/surface epoch and active budget. Debug strings are local; not telemetry. Display basic player cues separately.

Tune in this order: stable ordinary traversal, deliberate melee on ordinary glyphs, strong fall damage, thin/thick contrast, lift/readability, compound spill, restoration, combinations. Do not optimize against real-world Newtons or kilograms. Calibrate relative to the existing wizard acceleration, normal jump apex, fall speed cap, landing motion and kick profile. The owner should be able to compare A/B variants without arbitrary interruption of the current game. Physical values are packaged data; no remote tuning or eval. Any temporary lab sliders remain dev-only unless explicitly approved.

---

# 6. Detailed feature catalog and emergent interactions

All examples in this section are proposed behaviors. **Core** means target for D1–D5, **later** means requires additional safety/geometry/animation work. Do not deliver fake effects without disclosing that they are cosmetic. The owner can cut or reorder features after the first proof.

## 6.1 Typography

| Feature | Atomic rule | Player opportunity | Phase |
|---|---|---|---|
| Character tear | Local attachment of a visible glyph cluster fails | Remove a step, collect a projectile, expose a gap | D2 |
| Word break | Adjacent clusters remain in a coherent compound until their bonds fail | Intuitive pickup, heavy word, throw, then split | D2–D3 |
| Line peel | Distributed page-attachment bonds fail across a contiguous line section | Turn part of the level into a portable object; create a wider passage | D2–D3 |
| Spill | Loosened text clusters slide inside a rotating composite and release at an open end | Tilt by impact, uneven placement, torque or throw; create a letter cascade | D3 |
| Punctuation | Smaller, low-mass readable glyphs detach as compact pieces; dot-like proxies may roll | Light, quick improvised projectiles; small footholds if size qualifies | D3–D5 |
| Massive heading | Large area pushes mass above carry limit; attachment and cohesion separate | Can't lift whole title, can hit or fragment safe sections to make usable pieces | D1–D5 |
| Long line as lever | A larger rigid compound has inertia and a contact-dependent torque | Shift a line, strike an edge, dislodge pieces across a gap | D3–D5 test |
| Outline or angular glyph shape | Simple low-vertex proxy with shape-dependent contact | Wedges, arches or rotating platforms | Later; no requirement for exact contour collision |
| Glyph sub-fracture | Divide a single glyph into painted regions | Fine destruction details and silhouette change | Deferred until safe masking/shape generation; not needed for educational MVP |

A text line remains visually in normal layout before its material fails. Removing a letter leaves a gap at the original position, not CSS reflow that closes the gap. Original spacing remains. Existing minimum useful hole rules determine whether Jay fits; a one-character hole can be visibly meaningful without letting the entire wizard fall through. A targeted ledge can break even if the resulting gap is too small for the whole wizard—Jay loses *that grip* but may contact another legitimate surface later in the same motion. Small decorative clusters should not become tiny ledges if the current controller excludes them. A detached text object retains original font appearance as closely as safe rendering allows, and remains legible through movement. Don't promise text selection for shattered/rotated fragments before reviewing the existing prop-renderer contract; ordinary text props keep current semantics.

## 6.2 Rules, borders and other structural marks

A thin horizontal rule can be a one-way platform in its attached state, and a narrow beam when detached. A vertical rule can be a narrow obstacle or handhold only where current movement allows, not a broad invisible wall. The same visible stroke should act consistently regardless of whether produced by `hr`, a border, pseudo-element or another supported simple paint source. Orientation changes leverage; the thickness used by the strength law is the painted cross-section, not element height or full paragraph box.

- Bend/deflect under a marginal collision; snap around the actual applied contact or weakest eligible bond when a sufficiently strong load is delivered. Don't invent a random break location far from contact.
- A broken segment rotates and falls; long pieces can rest against another visible surface and, if their narrow collision proxy is safe, become a bridge or slanted step. Using them as a moving platform needs support checks and a controller contract.
- A border on one side of a paragraph or image is an independent visual stroke if safe mask and source identity exist. It can detach while the text and remaining sides stay put. HTML construction does not dictate physical grouping. A border corner can remain joined or separate depending on the connection and load, not a random button-state change.
- Dashed/dotted rules contain separate painted segments. If their gaps are smaller than a usable foot contact, the current support may still be approximated by a continuous one-way line; communicate that approximation, don't allow unrealistic invisible footholds across large decorative spaces.
- Rounded corners and curves are later-tier simple shape approximations. A border fragment of the same thickness is not heavier merely because its source element contains more text.

D6 capability gate: do not spawn an authentic lifted border as a duplicate over an intact host paint. Do not globally paint opaque masks over unrelated content to simulate holes. A reversible, clipped, paint-order-correct hiding technique needs an explicit decision and adversarial fixture proof. For unsupported borders, keep intact geometry and contact reaction only. Visual-first means *eventual target eligibility*, not ignoring browser limitations.

## 6.3 Images, panels and mixed compounds

Image weight derives from displayed visible area and density, not file size, pixel resolution, ALT text length or URL. A huge photo may act like a slab that normal Jay cannot carry; striking it might only wobble, or safely fracture a region once supported. A tiny thumbnail is a candidate for ordinary pickup. Existing extracted image behavior must remain valid. Image slicing, when approved, uses original authorized image references and bounded crop/transform metadata; source tile ownership is disjoint, and the visual remains the actual page image, not random replacement art. Do not fetch arbitrary additional images, take a screenshot, infer alpha through cross-origin image reads or store raw pixels. A failed image load leaves the original intact; it must not become an invisible collider or a hole with no object.

Later lightweight panel system: explicit painted area and associated visible marks can form a composite only where strong evidence exists. An empty transparent parent is not a solid. If a visible box cracks, detach its supported panel or a marked edge, not every DOM descendant. Text on a panel may be attached to it under a documented local rule, or remain independently fixed; overlapping z-orders or nested markup alone do not establish glue. For large irregular painted regions, keep a conservative static proxy or declared unsupported material until the safe representation exists.

Possible later behaviors: a flat slab landing on several eligible glyphs spreads load across a capped contact set; a rigid piece can become a barrier to bugs, a heavier loose object kicks a lighter one away, a tilted panel can act as a slide, an object trapped between two visible supports can transmit an impact locally. A visually marked, moveable bumper might bounce a thrown glyph. Each requires supported surfaces, bounds, validation and feedback. No extra interaction menus, and no page controls activated by collision.

## 6.4 Structural movement and world surprises

- **Hard landing:** normal jump landing stays supported; deliberate/high-speed fall has enough normal energy to tear out a fragile local section. Player continues falling or lands on a stronger surface. Ground-pound as a new explicit move is not approved and is not required.
- **Momentum-sensitive ledge:** a controlled grab succeeds; a fast falling grab overloads a fragile edge. The edge breaks where Jay touches, the lost grip is not treated as a successful catch, no air jump is refilled, and Jay continues falling. Another sound/pose makes failure distinct from simply missing a ledge.
- **Weak edge under hanging load:** later, a prolonged high-load grip may strain a visibly weak bond before failing. Ordinary ledge hang must remain safe and readable; no surprise timer demanding frantic climbing. Do not make every word edge unsafe.
- **Wall interactions:** an ordinary wall jump should not shred solid geometry; a deliberate high-momentum impact can break a safely represented weak part. Never attach Jay to an unpainted wall or semi-transparent mask-only region.
- **Throwing and collisions:** same impacts apply to existing thrown props and new loose fragments. A projectile can hit a structure, transfer momentum, detach a smaller cluster, ricochet or stop. An object can be a temporary standing surface only under existing supported geometry/rotation tolerances. No auto-teleport to its top.
- **Cascades:** one fracture can create a moving body that causes an independent later impact and fracture. Limit chain propagation per tick; the world reaction follows physical motion rather than a scripted instant explosion traversing the entire paragraph.

## 6.5 What this enables later, after proof

A bug may lose its footing when Jay breaks the exact supporting line. Spider silk could become an interactable material using the same stress logic; existing silk-cut behavior remains stable before integration. A player could throw debris at enemies or use a fallen beam as cover. A magical bolt can later deliver a normal impulse into the same material evaluator rather than introduce a separate damage model. Destruction can form temporary routes, puzzles or player-authored challenges. Some page arrangements become naturally different playgrounds: dense typesetting favors small pieces, big headings favor immovable slabs, photo grids favor heavier objects, web design with thick separators favors stronger supports. Avoid designing every page around a compulsory destruction puzzle; the actual internet must remain recognizable.

Do not promise every image/line/glyph outline interaction in Season 0. The physically consistent reusable laws are more valuable than a giant list of partly functioning features.

---

# 7. Procedural topology and fracture rules

## 7.1 Atomization on demand

The existing scanner builds coarse surfaces incrementally. During activation near Jay, adapter work resolves supported source portions and local paint attributes for the surfaces he might interact with. The material simulation gets serializable atom/compound/bond descriptions and eligibility—not DOM nodes. Use deterministic chunk boundaries based on measured text ranges, visual runs, painted component IDs and layout epoch. Avoid a character-per-frame scan or enumerating every descendant. Prewarm coarse material summaries in a bounded near-contact region; exact decomposition can be deferred until a surface is eligible for damage. If a fast impact arrives before material data is ready, provide ordinary collision and cue, not unverified destruction or a surprise delayed break after the player has left. Record a local diagnostic of why the material was not ready; improve locality, not permission scope.

Text decomposes along safe shaped clusters and original word/line segments. In plain Latin fixtures, word and cluster grouping may be straightforward. In Arabic, Indic scripts, emoji sequences, ligatures and mixed direction, a safe coarse run may be the minimum detachable unit. If a cluster cannot be individually masked without changing visual shaping or identity, upgrade the atom to a verified shaped run or forbid that fracture in the current capability tier. Never split UTF-16 surrogate pairs or assume a JS string index maps to a glyph. Keep combining marks and ZWJ sequences attached. Use existing frozen normalization and grapheme helper contracts; an improved scanner may add ephemeral source mapping without changing protocol normalization v5.

Stroke beam subdivision later uses deterministic normalized arc/span boundaries where supported. For visible corners, model an explicit joint. Image regions use deterministic tile or crop partitions, chosen by contact proximity and a cap; no arbitrary polygon fracture that requires a new renderer/source masking system. Never split invisible portions into collectible objects.

## 7.2 Topology and cut selection

On an accepted localized demand, evaluate the nearest eligible attachments/cohesion bonds in deterministic order. For initial rules choose a contiguous region around contact (a cluster, word or bounded line segment) rather than random distant breakage. Compute remaining connected components; only unanchored portions become loose. Preserve the surviving attachment and cohesion graph. Rebuild compound geometry and mass from ownership. If the event targets an already loose piece, fracture its cohesion, not page attachment; no second source hole. A body that is split produces children with disjoint membership and inherited provenance. Use the original contact, center-of-mass shift and fracture energy bounds to determine child velocities, not a new random explosion. Seeded variation can enhance particles, not determine surprising structural outcomes in MVP.

A deterministic plan contains ordered element/atom membership, per-surface interval cuts, typed bond removals, new compound specifications, initial pose/linear/angular velocity, supported mask handles, budget reservations and rollback information. Source generation and geometry epoch are validated at commit. Plan failure has no structural effect. A single transaction may create a grouped loose compound instead of many children when budget is insufficient. If the grouped representation would violate geometry or source ownership, fail with an intact response. Do not hide the original and hope a body can be created later.

## 7.3 Conservation and topology invariants

- Union of source atoms before and after a split is equal. Active child groups are pairwise disjoint.
- Every source atom has one canonical owner. A compound can not contain another compound and its child atoms as separate owners.
- Logical mass of children approximates the parent within documented numeric tolerance. Material composition and frozen visual source stay fixed until restoration.
- Source support and original visibility are removed only for the exact committed slices; parent-level masking must not hide intact siblings.
- Momentum is transferred/inherited consistently under the model's clamps, constraints and restitution; do not assert exact conservation when the kinematic player, damping or fixed page anchor exchanges momentum. No explosion injects arbitrary energy.
- Repeated collisions on the same body/fracture ID are idempotent. Splits never spawn a second copy of already loose source material.
- A render frame never intentionally presents a detached source and its original as two independent collectible objects.

---

# 8. The tilting text compound: signature feature

The owner's proposed image of characters spilling from a tilted text line is the signature D3 experiment. It should feel physical and funny: a normal sentence suddenly behaves as a loose collection of type. Use a constrained internal model rather than global soft-body simulation.

## 8.1 State and transitions

- **Attached:** source line has its familiar static support. Page attachments hold it and word/cluster cohesion is latent.
- **Detached, cohesive:** a validated contiguous segment converts into one dynamic compound. It can move/rotate due to a physical hit or the existing carry/place/throw affordance; its source support is cut. Glyphs retain relative positions and original appearance. A latent baseline or temporary material trace indicates the carrier when necessary, but no invisible permanent solid is created.
- **Loosened:** sufficient torque, impact or cohesion break releases eligible internal group bonds. Remaining pieces are arranged on an explicitly represented local guide or support; open end(s) are determined by failed/absent end retention. An initial implementation may use one open end per detached tray only after owner review and a clear visual cue. It must look natural rather than an invisible sealed box.
- **Sliding:** local gravity component along guide, friction, occupied intervals and end limits determine positions. Simulate glyph clusters/groups with scalar coordinate `s` and velocity `v_s`; one-dimensional ordering along the guide avoids hundreds of rigid-body contacts. Never reorder characters by accident on first detach; physical movement can later alter order if a genuine collision permits it.
- **Release:** if a loose group reaches the open edge and body budget allows, it becomes an independent body at its current world transform with continuous linear/angular motion. If individual release would exceed budget, use a truthful grouped release or retain pieces physically at the edge under a bounded queue with visible bunching. Do not teleport, hide or delete them.
- **Empty:** no visible guide/material remains if it was only latent cohesion and no real carrier exists. If a carrier is a separately represented physical object, it remains with its own mass and appearance; otherwise retire the empty proxy immediately. No ghost tray remains to stand on. A restored group returns only through the ledger.

## 8.2 Internal simulation

Given the compound pose (x, y, angle), rotate gravity into local coordinates. Tangential component along the baseline is approximately `g * sin(angle)` with sign according to the coordinate convention. Normal component and a bounded friction law determine whether a cluster stays in place or slides; if the carrier is nearly upside down, the simplified model must release or stop treating clusters as supported rather than let them hang magnetically from an invisible tray. Begin with an explicit permitted angular range and a release rule; document it as approximation. Add angular acceleration/inertial terms only if needed for convincing motion and safe deterministic bounds. At a fixed step, project ordered local intervals to avoid overlap; carry momentum or damp with predictable friction. The local guide is not an additional full-world collider for every atom.

For release use world pose of center plus rotated local offset. Velocity includes carrier center velocity, local sliding velocity transformed to world, and angular tangential velocity (`omega × r`). Bound numeric values with existing physics limits; inherit mass and appearance. Recompute parent compound mass properties and remaining occupancy from the exact atom set before next visible frame. Exchanging mass and momentum with the carrier may require an approximation when physically constrained or held; do not claim perfect physical conservation. Ensure a released letter is not still drawn in the compound.

## 8.3 Player control and prototype scope

No tilt key. Use impacts off-center, resting on uneven supported surfaces, throw rotation or collision torque to turn the object. Existing hold poses may constrain orientation; release first if needed rather than introduce a new control. A directly carried compound should not block the player's normal input or spawn inaccessible pieces inside him. A line whose letters remain perfectly glued while rolling is incomplete; a line whose letters explode on every throw is equally wrong. Tuning must allow a deliberate player to cause and stop a spill. A local support trace or transient magical outline may make the physical abstraction understandable; its style needs owner approval and must not be mistaken for actual HTML paint.

D3 success: an intact segment can detach without exploding; side impact rotates it; a visibly loosened section at sufficient tilt moves toward the open end; letters leave one by one or in coherent groups when safe; remaining center of mass and contact response update; fragments are readable and can settle or interact; original source has one coherent hole; player controls and camera stay usable; dismiss restores the source. Test both slope directions, both facings, blocked ends, full fragment budget, upside-down release, paused/frozen world, reflow, and no invisible carrier after last glyph.

# 9. Unified impacts, structural movement and melee

## 9.1 One impact contract

All force-producing actions feed one material evaluation interface. Do not implement a separate `breakOnPunch`, `breakOnDrop`, `breakOnLedge` and `breakOnThrow` with contradictory thresholds. Different sources generate truthful contact geometry and effective demand; all share eligibility, bond response, source claims and fracture planning. A melee hit may intentionally impart an impulse, while a landing derives force from relative speed. Passing through a one-way platform on command does not create an impact on that platform.

Illustrative strict data shape (interfaces are proposed, not a drop-in implementation):

```ts
type ImpactCause = 'landing' | 'ledge' | 'wall' | 'melee' | 'prop-contact' | 'spell';
type ImpactCandidate = Readonly<{
  tick: number;
  serial: number;
  cause: ImpactCause;
  actor: BodyId | 'wizard';
  target: SurfaceRef;
  point: Vec2;
  normal: Vec2;          // oriented to the target face by one documented convention
  relativeVelocity: Vec2; // captured BEFORE velocity is clamped or contact established
  effectiveMass: number; // bounded gameplay proxy, not arbitrary infinite static mass
  leverArm?: Vec2;
  actionId?: number;     // for deliberate hits; one hit policy per action
  layoutEpoch: number;
}>;
```

Define a normal-direction convention once: for example, normal points from target into arriving actor, so approach speed `max(0, -dot(v_actor - v_surface, n))`. This ensures sprinting horizontally over a platform does not count as destructive vertical landing energy. Use a bounded effective mass and normalized normal energy `0.5 * m_eff * v_n²`, plus a separate context-appropriate lever/shear demand. Ledge catch overload can incorporate downward movement, edge position and grip demand; do not add arbitrary total speed to every bond. A moving platform's velocity matters: Jay landing gently on a falling letter is not equivalent to striking a fixed beam at the same world velocity. Validate actors/targets and finite values. For melee, declared action profile and hit volume deliver a bounded effective impulse at contact; holding X or repeated contact notifications may not multiply the same strike.

Use a common material response result: `hold` (maybe feedback), `strain`, `fracture(plan)`, or `unavailable(reason)`. The material evaluator itself is pure; it can be tested in Node without the page or renderer. Final commit checks current tick/epoch and ownership reservation. Ordinary support capacity is tuned with a safety margin above reference normal jump/hang demand. High damage is intentional, contextual or a recognizable hazard, not a permanent tax for moving. Give low-speed re-contact grace where needed to prevent rapid accidental successive fractures; don't blanket invulnerable all thin material.

## 9.2 Landing breakage: time-of-contact evaluation

The reviewed `world.ts` emits events such as `landed`, `landedOnProp` and `jumped`; ledge acquisition sets contact and refills air jump. Those are useful effects but too late for evaluating failure if they follow position snaps and velocity resets. Introduce a pre-resolution contact evaluation at the existing collision candidate point. Use swept movement/earliest valid hit for fast motion, with deterministic tie ordering favoring existing controller rules where possible. Do not replace established AABB movement with a different rigid-body implementation merely to support destruction.

1. Controller predicts the swept movement and earliest candidate surface with pre-impact velocity.
2. Resolve the actual surface piece and contact interval, not the whole source block.
3. Evaluate capability, demands, budget and source ownership. If no accepted fracture, apply current landing behavior (snap, contact state, normal events) and optionally strain feedback.
4. If the landing support fails, cut only the committed effective support. Do not snap Jay to it, zero velocity, refill air jumps, play a successful landing or set `grounded` on removed geometry.
5. Advance remaining motion using the remaining time of impact and new geometry; check subsequent eligible surfaces with bounded iterations. Preserve velocity except for an explicit bounded momentum exchange; do not teleport past an intact surface below. At a retry cap, conservatively resolve safe remaining contact/motion rather than allow tunneling or repeated fracture storms.
6. Queue final damage/render/audio events after a coherent simulation commit. No falling out of the world without the existing recovery/respawn path.

### Ledge failure

Use the selected ledge's exact contact region, side, existing logical/geometry edge identity and pre-grab downward/relative velocity. Map the edge to a frangible atom or safe cohesive group. If the edge is unknown or unsupported, preserve existing grab. In the failure case, remove the eligible edge region, apply the expected velocity loss only if intentionally calibrated, and do not establish a hanging contact. Do not grant the ledge's air-jump refill, climbing, stationary pose or successful ledge event. A specific failed source edge should be excluded from immediate same-tick reacquisition; a distinct valid ledge later along the sweep may be caught. Preserve letting-go lock, held direction and crouch rules. If hanging later becomes invalid due to another body's fracture, existing ledge revalidation should release Jay cleanly with an appropriate continuation, not teleport him to the next character. Initially leave hanging static-load failure off unless owner approves the telegraph/readability.

### Melee/environmental strike

Use the approved action state, hit time, facing/projection and hit-volume bounds. It contacts the nearest eligible visible face under existing reach constraints; no hits through unrelated solid surfaces. Reuse action IDs/hit deduplication, hit stop only if already intentional and compatible with responsiveness, and draw physical hit cues at actual contact. A kick can make a line shake without detaching; a direct kick to a light group can release it. Ordinary footstep/walk contacts must not accidentally become attack hits. A single kick may push a loose object and overload its own internal bonds, but only through ordered, conserved resolution. Distinguish the contextual F navigation pose from X material strike. Enemy attacks later use this same entry point if they affect matter; no collision may invoke page action for them.

## 9.3 Rigid-body contact integration

Existing Planck wrapper remains the rigid-body solver for props and loose pieces. The wizard controller stays its existing kinematic/custom mover. Static geometry is shared through Level. Record contacts and impulses during the physics step as plain data; do **not** destroy/add fixtures or call external effects inside the solver contact callback. Resolve queued material consequences after the solver exits at an explicitly defined safe boundary (or at the next fixed tick, if required by wrapper contract). The adapter must expose this one-tick scheduling distinction in tests and avoid a visible duplicate or repeated hit; deduplicate stale/expired candidates. Update the relevant static collider representation before the next solver contact pass. A wizard contact that fails pre-resolution immediately sees its cut within the controller's same timestep. Show no frame to the player in which a detached platform still supports Jay. Do not run the physics solver reentrantly from collision handling. If solver synchronization requires a different current step order, propose and approve it with regression tests, not silently reorder a proven movement loop.

## 9.4 Failure and fun calibration examples

| Controlled comparison | Desired result |
|---|---|
| Ordinary jump vs same surface from deliberately high fall | First lands reliably, second may fracture; contrast discoverable |
| Identical ledge at slow vs high downward approach | First hangs/climbs; second can tear cluster and continue downward |
| Fast horizontal sprint across text vs hard downward collision | Sprint alone does not trigger downward damage; deliberate strike still can |
| Strike very large letter vs small ordinary letter | Large one resists pickup; response determined by bond capacity, not a blanket invincibility |
| Repeated same hit callback within a tick | Single demand/commit |
| Hard fall at budget cap / unsupported mask | Existing collision safely holds, tactile hit cue; no invisible detached region |
| Fractured piece lands on another fractured piece | Shared physics, limited cascading, no duplicated source |

---

# 10. Visual acquisition and source identity

## 10.1 Acquisition pipeline

```
Real browser page → existing eligibility and layout scan
 → coarse Level surfaces + visual-source handles
 → near-contact material sampling / granularity resolution
 → pure visual snapshot + local eligibility table
 → Level effective surfaces and material-world overlay
 → impact/interaction planning and commit
 → existing prop/fragment physics + renderer + reversible masking
```

Measure only supported visible paint. Use existing layout scan and adapter boundaries; common visual interpretation can be extracted when it is sufficiently generic, not create a second full scan. Read style/range metrics in bounded batches; group reads before writes, do not alternate layout forcing with masking every glyph. Clip to known visible parts and eligible page regions, preserve existing scanner's incremental behavior and startup priority. Exclude hidden, zero-area, occluded/unsupported, editable, protected, or safety-ineligible portions. CSS transforms, complex clipping, pseudo-elements, bidirectional shaping, SVG, nested shadow roots and iframes may be unsupported initially. No new DOM traversal into protected, closed or inaccessible content. A gradient or shadow does not create a physics beam merely because visible pixels exist.

The scanner retains a source lookup (DOM/ranges/style cache) in adapter/effects only. The simulation sees immutable plain geometry, IDs, material measurements, paint ordinal and capability flags. Use a generation-scoped cache so repeated hits do not remeasure the whole page. A capability is based on what can be safely and faithfully detached at that grain—not just what can be detected. Distinguish `visible` from `collidable` from `fracturable` from `liftable` from `navigable`; these are not identical sets. A huge image may be collidable, fracturable later, and not liftable. A link may be navigable and optionally a material target; navigation authority never comes from visual material classification.

## 10.2 Identity layers

1. **Semantic source anchor:** existing normalized block/source identity and character offsets (v5 protocol), or adapter-managed element reference for supported non-text. This is the provenance used to reconcile source ownership. Text identity is anchored to text rather than visual line number.
2. **Visual instance:** one or more measured line/paint slices in a `layoutEpoch`. A text block can wrap into different visual lines; a source range may cross runs. Visual instance IDs are local and ephemeral.
3. **Canonical atom/source slice:** non-overlapping eligible portion of a source, defined by stable normalized offsets mapped through existing normalization or a deterministic local non-text partition. A mapping record connects canonical membership to visual instances and exact host-mask handles. No mutation of v5 normalization.
4. **Physical body/compound ID:** deterministic session-local allocation, not a browser DOM identity, not an item ID, not a server ID. Child IDs derive from a bounded monotonic allocator or deterministic split ordering. Never persist ephemeral IDs as saved item identity.
5. **Persistent item ID:** existing Authority-generated/managed ID, unchanged. Only admitted ordinary props or future explicitly approved conversion can use it.

Use stable sorting and deterministic ordering of IDs within a snapshot. A rescanned layout may change `SurfaceId`; never assume it denotes the same source across epochs. A grip or source hold needs logical anchor and current geometry revalidation. Preserve all existing anchor invariance tests; material fragments are ephemeral, and consistent original anchors do not imply consistent world geometry between different layouts. A new destructive replay format or server synchronization requires a future ADR, not a silent extension of current ghosts.

## 10.3 Supported capability matrix (initial)

| Capability | Plain supported text | Existing whole image | Simple rule/border | Complex paint/embedded content |
|---|---|---|---|---|
| Existing normal collision | Yes, according to current adapter | Yes, per current adapter | Existing implementation only | Existing safe behavior |
| Area estimate | Yes | Yes | If reliably measurable | Optional coarse estimate, no new promise |
| Original ordinary grab | Existing eligibility | Existing eligibility | Existing behavior only | No expansion |
| Procedural detach | D2, eligible safe clusters/groups | Whole object existing; split D6 | D6 after proof | No |
| Hide exact detached source | Supported highlight range after proof | Existing approved mask; partial crop separate review | Not assumed | Not assumed |
| Preserve truthful representation | Supported text style renderer | Existing image prop mechanism | After matching paint proof | No |
| Restore | Source ledger + existing effect teardown | Existing + approved extension | Must prove before enabling | No new effect |

Masking is the gate, not an afterthought. A visible feature can remain a material surface with impact feedback even when exact fracture is unavailable. Do not advertise universal destruction until capability coverage is meaningful.

---

# 11. Source ownership, persistence and restoration

## 11.1 One ledger across original props and new matter

The system MUST not introduce separate competing claims for original E-grabs and new material fractures. Existing extraction already checks taken sources/holes, creates prop snapshots and coordinates Authority. Reuse or adapt that claim mechanism to a unified source ledger (or expose one interfaces-backed ledger over current state); do not simply add a second `taken` set in the material package. Canonical text slices may intersect an existing ordinary prop claim. Reservation must support interval overlap and source generation, not rectangle intersection alone: parts of the same line can be distinct; visual bounding boxes may overlap. For text, represent half-open normalized source intervals with exact mask mapping. For non-text, claim a single component or approved disjoint region. Reject overlap with reserved/held/detached or pending ordinary source. Body visual geometry may move but source membership is immutable until a split/restore.

Suggested ephemeral ownership state machine:

```
ATTACHED → RESERVED(planId) → DETACHED(compoundId) ↔ HELD(compoundId)
                   │                │                        │
                   └── reject ──────┘                        │
                                     └──── RESTORE_PENDING ←─┘ (only when eligible)
                                                 │
                                      ATTACHED + body retired

Existing ordinary prop reservation → Authority request/confirm/reject →
existing item ownership/bag/link flow (same canonical source claims).
```

The diagram is conceptual: a held fragment normally must be released/dismissed to restore; it is never silently recalled from Jay's hand. `RESERVED` exposes no gameplay-visible removal. On reject return to attached/original owner exactly. On successful fracture the atom moves ownership once, masks and cuts are derived from current ledger, and no persistent item is minted. Split changes compound ownership atomically, not original attachment; it must not re-extract source. `RESTORE_PENDING` blocks competing grabs until coherent retirement/restore. Include plan/epoch IDs in effect acknowledgments to ignore stale/duplicated completions.

## 11.2 Fracture transaction and effect boundary

A plan must preflight all conditions prior to commit: source epoch and ownership, exact mask eligibility prepared by effects/adapter, collision cut representability, visual fragment appearance availability, numeric validity, deterministic body capacity and local session state. No effect layer can dictate material logic with ad hoc DOM access from sim. In a fixed-step boundary, reserve source claims and body/cut allocations, apply the pure ledger and effective geometry change coherently, register/spawn bodies according to the physics wrapper boundary, and publish the corresponding reversible mask/draw delta. Stage/publish via a single coordinated version, rather than several independent asynchronous mutations. For wizard pre-contact breaks, the collision cut must be effective before continued movement in that tick. Planck cannot be mutated in its callbacks; reconcile at safe boundary before new contacts. Rollback on preflight failure yields intact geometry with permitted reaction.

Host mask applies in effects, before first rendered frame showing detach. Synchronous reversible capabilities are preferred, prepared in advance. If a mask unexpectedly fails after a local commit, do not render duplicate material or continue with a known phantom support: pause/prevent publication, revert or safely teardown the ephemeral session (including corresponding source/collider/body state and any applied masks) at a coherent replayable boundary. Do not blindly rewind persistent Authority operations. Prefer fail-safe dismissal if coherent rollback is impossible. A typed failure event may be injected as a deterministic session command when continuing; host-effect success itself is not simulated by reading DOM state in the pure engine. Record local debug reason, never content in telemetry. Avoid promising that arbitrary browser side effects are part of pure deterministic physics; determinism applies to the same input command/capability/geometry stream.

## 11.3 Persistent saves and Authority boundary

Season 0 ephemeral fractures are page-session local. They can be held, put down and thrown using the ordinary interaction vocabulary once supported; they are not added to I or persisted through navigation/restart. The first D track keeps `PropSnapshot` admitted kinds and v5 protocol unchanged, and does not create a new persistent item type `rubble`, `border`, `glyph fragment` or `crop`. Do not serialize raw page imagery, DOM handles or fragment snapshots into storage. A transient source claim may overlap with a persistent ordinary prop, so the ledger blocks that conflict. Existing Authority handles request/confirm/reject, revisions, latency, inventory, loss/duplication and navigation. Do not overload persistent `request/confirm/reject` with per-frame ephemeral body contacts; the material simulator evaluates local transactions, and persistent mutations still use the Authority. If a persistent request is pending over 250ms and a fracture targets its reserved source, refuse or preserve it until resolved; no stealing material from a pending transaction. If an existing persistent item is returned/restored, no stale material mask can override the current source state.

Future conversion of a stable material fragment into a persistent item requires a separate ADR covering schema version, exact source identity, frozen size/style, loss/duplication semantics, cross-site safety, serialization, storage limits, Authority commands and multiplayer readiness. Decide whether preserving rubble across worlds is even fun; arbitrary saved fragments may be unnecessary. Existing Season 0 item carryover-as-badges policy remains unchanged.

## 11.4 Collision cuts and exact source masks

The reviewed Level's rectangular holes are useful for original props, but a generalized fracture of a tiny stroke or text range needs a targeted cut operation. Propose a discriminated effective cut record scoped to source membership and resolved surface (or solid-specific region) inside the existing geometry authority. A platform cut subtracts only the relevant interval on the identified surface; another line at the same coordinates/different source must not be removed accidentally. Normalize/union matching cuts when querying, preserve existing minimum traversable-hole and ledge rules. A solid partial cut needs supported collision partitioning, not arbitrary rectangular holes through unrelated solids; initial D2 focuses on safe text/platform cuts. Existing rectangular holes can be adapted to the common effective query with compatibility tests; don't remove old behavior prematurely. A monotonic geometry revision marks changes; avoid rebuilding the entire page's static props for every glyph. If current physics rebuilds all static shapes by holes version, profile and incrementally rebuild affected cells/surfaces only when justified and proven safe.

Host masking derives from the canonical ledger and approved capabilities: supported text via existing/revised CSS Custom Highlights using original ranges, existing image masking via approved reversible stylesheet, additional paint only after a dedicated proof and ADR. Do not put arbitrary CSS into host style attributes, clone the page, cover interactive controls with a snapshot, erase actual text or move nodes. Text masking of exact ranges must preserve surrounding shape, layout and line breaks; reveal old sources only when valid. Multiple claims of adjacent ranges should be unioned safely without losing individual ownership. Existing host highlight/style state must not be destroyed; isolate extension names and remove only extension-owned effects. Teardown when host changes its styles, removes a target or rerenders remains safe. Test restore against original fixture DOM, computed paint and host behaviors; browser content may legitimately change independently during a session, so never overwrite a site's own changes to force a byte-identical snapshot.

## 11.5 Healing and body lifetime

Initial rule: detached originals remain missing while their corresponding material is active/held, part of another compound, in an approved ordinary persistent claim, or in a protected transaction. Never allow the same letter to reappear while the player still holds it. A loose fragment no longer needed for play can be restored only as one atomic retirement: no active collision at its old body, no remaining renderer, no source mask, original support reinstated. Prefer out-of-interaction-region source **and** fragment, sleeping or safely culled, no player standing on/hanging from it, no overlap with player/props at the healing location, no pending Authority operation. Use a short grace/hysteresis window in simulation ticks to avoid healing/rebreaking as the camera crosses a boundary. Do not heal on sight just because Jay walked a few pixels. If a source disappears due to host mutation, retire its local fragment safely, not recreate host content. If the body falls out of world and is not held, use explicit controlled retirement and source restore when safe, not an untracked delete. On a pause/resume, no wall-clock healing occurs. Dismiss/target page navigation has a full teardown override that restores extension-owned effects regardless of camera interest; existing persistent items obey existing policies.

If the player wishes to reset a destroyed local scene before eligible healing, use the existing pause menu later with a clear "Restore page material" action. Confirm or communicate that loose/held temporary fragments are discarded; ordinary saved bag items are not changed. Avoid allocating a new key or silently clearing existing inventory. The owner must decide whether a full scene reset is desirable in first release versus relying on established game dismissal/re-summon.

# 12. Collision and fixed-step simulation contracts

## 12.1 Single effective world

The Level remains the canonical effective collision representation. Static source surfaces are cheap, including intact elements with only a visual material summary. Detachment adds source-scoped cuts, and moving pieces are represented by the existing physics bodies and supported prop-surface abstraction. There is no independent second list of invisible "destructible" geometry. Query movement, target selection, wall/ledge detection, prop collisions, enemy grounding and render debug outlines against a consistent revision. Attached text keeps its established one-way behavior; detached text uses rigid-body collision for debris and supports only those surfaces that meet existing movement expectations. If a rotated narrow body is not safely standable by the current AABB controller, it can still be a loose physical object; enable moving/sloped support only after explicit controller tests. Do not fake a flat platform suspended above a rotated image. No phasing through intact solids due to destruction state lag.

## 12.2 Tick contract (illustrative; reconcile with actual wrapper)

1. Read existing command state and any validated adapter geometry/capability updates at a fixed simulation boundary. Increment deterministic tick, apply lifecycle epoch guards and retire stale impact candidates. Never let an asynchronous DOM event directly mutate sim midway through a tick.
2. Publish eligible pending geometry changes / previous queued rigid-body fracture plans to the shared Level and update corresponding static fixtures at a safe point. Retire/add bodies in deterministic order before solver execution. Existing Authority result commands reconcile ordinary item claims before competing fractures.
3. Advance rigid bodies using existing fixed timestep and wrapper. Collect bounded contacts/impulse candidates without mutating fixtures during callbacks. Refresh supported prop surfaces. For the first integration, preserve the current audited step order where possible. A rigid-body impact may be queued for the next safe structural boundary; no renderer publishes a detach before geometry/body/cut is coherent.
4. Controller integrates input and kinematics, queries current effective static/prop surfaces, and resolves swept contacts with material pre-evaluation. If accepted, commit source/collision cut within that resolution, update motion against the new effective geometry, stage resulting bodies and safe fixture updates outside any solver callback. Continue remaining motion with bounded retries. If not accepted, normal legacy movement continues.
5. Evaluate deliberate action impacts (melee/throw contact), local compound internal motion and bounded pending demands according to a documented deterministic ordering. Do not evaluate all physical contacts twice from both movement and solver. Merge/deduplicate equivalent impact records; explicit priorities and tie rules use tick + target ID + actor/action ID + stable contact ordering. Respect capability, source reservations and budget across the whole tick.
6. Finish staged body/collider bookkeeping at a legal wrapper boundary, publish one coherent geometry/material revision, and produce events with plain data. Renderer/effects apply prepared masks and draw committed scene, animation/sound respond to factual contact/strain/break events. Before next solver step, its static fixtures match committed geometry. If the wrapper cannot uphold this without contention, design a synchronous local pre-contact path and bounded next-step path for solver events explicitly; do not fake a fully shared solver or modify fixtures inside callbacks.
7. Sleep/restore/retire eligible bodies at known later safe boundaries. Local debug can compare static fixture revision, render mask revision and source ledger version. A failing invariant stops/tears down active experimental material behavior safely, without weakening existing persistence isolation.

D1 builder must produce an audited call-flow diagram against current `world.step`, Planck wrapper, props manager, play loop, enemies and render driver. Reordering physics and movement can alter the existing game's feel; tests and owner approval are required. Avoid assuming an engine interface or callback timing that has not been verified in current main. Current normal jump, wall/ledge, prop collisions and link-action timing are regressions, not implementation casualties.

## 12.3 Determinism scope

Deterministic: same serialized geometry/material capability epoch stream, initial state, fixed timestep, ordered commands, seed, configured version and accepted effect/lifecycle outcomes must yield equivalent pure-state/fracture events within documented numeric constraints. Stable contact ordering and numeric tolerances must be tested. Do not assume bitwise Planck cross-browser determinism without measurement. Existing engine purity gates stay intact; browser geometry reads, user input sampling, rendering, audio, Authority transport and time are outside sim. Different viewport widths or font shaping can produce different material graphs and outcomes; semantic anchors still identify unchanged source content where possible. Existing position ghosts continue at supported layouts; full destruction replay is not claimed. A local debug replay can capture abstract fixture/material IDs, commands and accepted events only in development. No host-content trace leaves the device.

---

# 13. Rendering, animation, sound and accessibility

## 13.1 Visual continuity

Use the two existing game layers and authorized reversible effects. Render dynamic material from a compact representation of the original visual source: current approved prop style snapshot, font metrics/position and original text ranges for safe text; existing permitted image reference + approved crop data for images; solid/stroke style for future simple paint primitives. Never reproduce arbitrary site markup as executable HTML, inject event handlers or copy the site's DOM tree into the game. Never fetch a new remote asset because a fragment needs a visual. Respect original page typography, color, relative positions and visible clipping as closely as safe. If shaping cannot be faithfully drawn, use a coarser supported text run or deny the individual detach. Detached fragments are rendered in the existing proper game/world layer; shadows and highlights that belonged to original source need capability checks so they do not remain floating by themselves. Mask only original portions owned by the ledger. Maintain z-order so the player and props do not obscure important page chrome outside existing interaction scope.

### Feedback hierarchy

- **Contact:** subtle squash/recoil, local nudge or tap. Normal page traversal mostly visually quiet.
- **Weight:** Jay reaches with credible arm/body movement, tries to pull, shifts weight, robe and lanyard follow inertia, then visibly fails or carries with effort. Character animation should communicate heavy/light without making inputs sluggish. Do not require a finished full-body rig to validate D0–D2; use existing pose plus simple cues first.
- **Strain:** short bounded bend/shift of an eligible visible proxy or transient trace. Host paint must never be presented as both original and displaced duplicate; if deformation cannot be represented safely, show a non-deceptive local cue (particles, highlight or pose). Do not bend the real DOM.
- **Fracture:** draw actual split gap and immediate debris continuity. Use restrained sparkles/paper-like marks or ink chips at the contact point. No large screen flash or unrelated earthquake. Particles are not physical claimable atoms and carry no source ownership; they expire under a small separate visual budget.
- **Loose movement:** readable silhouette and original appearance remain. Angular inertia, settling and contact sound communicate weight. No constant jitter or tiny letters spinning at unreadable rates. Limit high angular speed for usability.
- **Ledge failure:** arm reaching, grip loss, torn piece at fingertip, immediate falling pose and continued real motion. Distinguish it from a successful ledge hang or stale ledge release.
- **Recovery:** settled material and safe healing are subtle; do not constantly flash intact page text or disguise its content.

### Jay's character

The world is physically serious, Jay is expressive. His robe, hat, limbs and pixel familiar can react in an original comedic style: he confidently kicks a thin line, then scrambles as its letters spill; he strains against a giant headline; his small falling posture communicates a broken handhold. Avoid importing exact beats or poses from unrelated animation. Animation should be a presentation of sim truth, not a required pre-scripted sequence before every impact. Contact point, facing, velocity, load and fracture event supply pose drivers. Give camera feedback sparingly; don't lock or whip the camera for every glyph impact. The staff, garments and lanyard remain character assets, not material fragments unless a future mechanic explicitly supports it.

## 13.2 Audio, accessibility, inspect

Small material-specific variations: dry text tick, subtle crack/snap for thin strokes, deeper bounded thud for heavier objects, quick cascade of glyph taps (rate-limited), optional comedic effort sound. Assets local and original/approved; use existing audio controls, volume and mute, no autoplay violation or remote requests. Aggregate repeated contacts into a small number of sounds; sleeping objects and normal text steps should not sound like machine-gun clicks. Use non-audio cues for every meaningful mechanical result. Respect reduced motion: remove nonessential screen shake, flashing particles and cosmetic overshoot, but keep actual necessary physical fragment motion understandable; offer safe simplified effects and text statuses rather than hiding the rules. Keep pause, keyboard navigation, focus behavior, existing pointer scope and non-game page accessibility. Never intercept keys or mouse outside intended game input, especially form fields or editable text. Do not hide text from assistive technology via structural edits. No destructive action on editable/protected content.

Q inspection should combine a factual description and a clearly labeled game-model description. Example:

> **Heading text — 32px, bold**. The page uses typography and wrapping to display this heading. In Web Wizard, larger visible letterforms tend to be heavier. This word is too heavy to lift whole; a smaller piece may be easier.

Localization uses existing locale data; no hardcoded UI strings. For unfamiliar scripts keep actual page text language and direction; inspect may explain safe granularity in the player's UI language. Debug overlays are dev-only and not sent as telemetry. If a material cannot fracture because a browser capability is absent, ordinary player feedback may simply be resistance; inspection or developer diagnostics must distinguish unsupported vs physically strong rather than lie about physical material behavior.

---

# 14. Architecture boundaries and proposed contracts

## 14.1 Placement, not reorganization for its own sake

Use the current monorepo and adapt to existing actual file names. Example logical placement:

```
packages/protocol/       existing normalized anchors, item/Authority contracts (unchanged in D0-D5)
packages/sim/src/
  level.ts               existing Level, add revisioned source-scoped cuts
  world.ts               existing controller, pre-contact evaluation
  materials/
    types.ts             plain local model/IDs
    profile.ts           pure parameter validation and derive functions
    impact.ts            unified candidate/response evaluation
    topology.ts          local atom/compound/bond resolution
    fracture.ts          plans, deterministic splits, body/cut deltas
    ownership.ts         local source claims integrated with existing prop extraction
    compound.ts          constrained sliding/spilling state
    budget.ts            deterministic allocation and degradation
  physics wrapper        existing Planck integration, safe mutation/queued contacts
packages/content/        packaged material profiles, limits, inspect and locale text
packages/adapters/       existing wiki scan, local visual metrics and source/mask capability mapping
packages/render/         existing game layers, fragment visual representation + optional debug
apps/extension/lib/     actual orchestration, effects, existing props, controls, navigation, Authority bridge
fixtures/tests/          lab, saved pages, pure fixtures and actual Chromium gate coverage
```

Do not duplicate the `physics`, `effects`, `platform` or adapter packages if repository already uses different structure. Package enforcement must remain unchanged or be updated to stricter reviewed import rules (no circular imports and no browser dependencies in pure sim/protocol). `content` remains data only: no code-generating expressions, executable remote configuration or DOM callbacks inside material data. `render` consumes immutable draw snapshots/events and does not decide fractures. `effects`/adapter provides masks/styles and lifecycle results; never independently changes mass, collision or item ownership. `platform` abstracts browser APIs. `Authority` manages persistent writes and permissions-linked actions, not per-step local fragment simulation.

## 14.2 Illustrative data model

These are logical interfaces to be reconciled with existing types. Prefer branded IDs or explicit discriminants where repository conventions allow. Runtime DOM handles live outside these structures. Use validated finite bounded numeric data; don't store arbitrary remote styles/HTML in simulation.

```ts
type Vec2 = Readonly<{ x: number; y: number }>;
type AtomId = number;
type CompoundId = number;
type LocalSourceId = number;
type SurfaceRef = Readonly<{ epoch: number; id: number; kind: 'platform' | 'solid' | 'prop' }>;
type SourceSlice =
  | Readonly<{ kind: 'text'; source: LocalSourceId; start: number; end: number }>
  | Readonly<{ kind: 'paint'; source: LocalSourceId; component: number; partition: number }>;

type MaterialAtom = Readonly<{
  id: AtomId;
  source: SourceSlice;
  visualInstance: number;
  family: MaterialFamily;
  areaEstimate: number;
  logicalMass: number;
  localBounds: Aabb;
  centroid: Vec2;
  surfaceRefs: readonly SurfaceRef[];
  capability: 'intact-only' | 'detach-whole' | 'split-supported';
}>;

type Bond = Readonly<{
  id: number;
  kind: 'attachment' | 'cohesion' | 'support';
  a: AtomId;
  b: AtomId | 'fixed-source';
  normalCapacity: number;
  bendCapacity: number;
  stiffness: number;
}>;

type Cut = Readonly<{
  surface: SurfaceRef;
  source: SourceSlice;
  interval: readonly [number, number];
}>; // platform-specific MVP; solid cuts require a dedicated shape type

type FracturePlan = Readonly<{
  planId: number;
  tick: number;
  epoch: number;
  claims: readonly SourceSlice[];
  removedBonds: readonly number[];
  cuts: readonly Cut[];
  retiredCompounds: readonly CompoundId[];
  spawnedCompounds: readonly CompoundSpawn[];
  visualDelta: readonly LocalMaskOperation[]; // local capability tokens, never DOM nodes
  budgetCost: BudgetCost;
}>;

type MaterialResponse =
  | { kind: 'hold'; cue?: 'tap' | 'wobble' }
  | { kind: 'strain'; demandRatio: number }
  | { kind: 'fracture'; plan: FracturePlan }
  | { kind: 'unavailable'; reason: RefusalReason };
```

`LocalSourceId` is mapped by adapter to existing normalized anchors/source ranges, not a replacement protocol. Actual pure sim only receives local mask capability tokens/deltas; opaque DOM Range operations are executed in effects. `CompoundSpawn` includes non-overlapping atom set, frozen shape/mass, position, rotation, velocities and style reference IDs; `MaterialFamily`, `Aabb`, `BudgetCost`, `RefusalReason`, `LocalMaskOperation` and existing body identifiers must be defined against real code, not copied as incomplete types. Include explicit layout generation in all volatile references and no unresolved raw HTML. A read-only pure context for material evaluation supplies active source claims, Level geometry, config, available budget, supported capability flags and seeded simulation state. `evaluateImpact(snapshot, candidate, tuning) → response`; `commitFracture(state, plan) → {state/events/deltas}` validation is the only mutating authority for ephemeral material ownership, integrated with existing ordinary claim manager. Use existing simulation state representation if it is in-place with deterministic commands; purity means no external side effects, not necessarily cloning large graphs every tick.

## 14.3 Event and refusal families

Internal events: `materialContact`, `materialStrained`, `fractureCommitted`, `fragmentReleased`, `compoundSplit`, `carryRefused`, `sourceRestored`, `contactFailed`, `geometryReconciled`, `materialSessionReset`. Each contains bounded local IDs and cause, no raw page text/title/URL. They drive rendering, animation, local audio and diagnostics. They do not become new approved telemetry events automatically. Refusal reasons include `unsupported-source`, `unsafe-mask`, `stale-epoch`, `invalid-shape`, `already-claimed`, `authority-pending`, `budget-exhausted`, `mass-over-limit`, `not-in-reach`, `insufficient-force`, `protected-context`. Distinguish normal resistance from technical refusal in developer diagnostics and Q if relevant. Do not present a crash, blocked body allocation or stale claim as a successful fracture.

---

# 15. Performance and deterministic degradation

## 15.1 The cost model

The internet is potentially enormous. Do not instantiate all char bodies, full dependency graphs, observers for every glyph or expensive style measurements at summon. Maintain a coarse immutable geometry/catalog summary; enrich only near Jay and known active moving fragments. Use existing spatial grid/index, deterministic candidate ordering and incremental scanner. Static untouched elements have zero per-step material simulation cost beyond existing geometry lookup. Distance/activation region must be based on sim coordinates and bounded deterministic cells, not browser wall-clock or an arbitrary viewport-size-dependent random search. Rendering can cull offscreen visuals separately; physical ownership remains valid even if not drawn. A large high-resolution image should not allocate a high-resolution physical texture or collider.

## 15.2 Budgets and response under saturation

Provisional laboratory caps (NOT release requirements, tune with reference-machine benchmarks):

| Resource | Starting limit | Deterministic fallback |
|---|---:|---|
| Active loose independent dynamic fragments | 32 | Group compatible adjacent atoms into a coherent compound, or refuse additional fracture intact |
| New independent children per fracture | 12 | Coarse word/cluster groups with identical total ownership |
| Structural fracture commits per fixed step | 2 | Stable-priority defer only still-valid impacts with revalidation and bounded expiry, or strain/hold instead |
| Candidate stress neighborhood | Bounded local region and capped bond list (e.g. 16–32) | Split smallest verified contiguous region; refuse if complete estimate impossible |
| Active detail region | Typically near one to two visible screen distances, defined through sim-space cell policy | Keep coarse geometry, lazily activate on approach |
| Visual particles and sounds | Small capped separate render/effect pools | Drop cosmetic particles/sounds, never a claimed fragment |

Measure before choosing numbers. Actual physics fixture count (compound shape complexity), active body count and source ledger size matter more than count of visible characters. Cap vertices/fixtures per body, total active shape count, contact candidate count per tick, pending queue lengths, source-mask range count and layout work per incremental scan. Bound ledge/contact rechecks. Use deterministic budget reservations before detaching. A refused fracture must leave original visible and collision intact; small punch/strain feedback remains available. Never silently erase physical material just to hit FPS. Don't spawn and immediately despawn at sight. If grouping changes collision envelope, validate it doesn't create invisible walls or erase independent holes. An active object carrying the player, held by him or involved in an Authority transaction is not an eviction candidate.

Sleep settled bodies with existing wrapper where possible; maintain ownership and render when visible. If the engine supports retirement after safe healing, release memory and source mappings; otherwise keep bounded dormant representation. Don't rely on garbage collection to solve ownership. Guard against body storms from repeated hits, overlapping source demand, rapid toggling, resize and chained contacts. No update loops per untouched source. Profile scan, mask-range updates/style invalidation, Level cuts/fixture rebuild, Planck steps, renderer draw(s), text resolution, input latency, memory and restore separately. Keep startup reference ≤500 ms to playable and bundle ≤400 KB gzipped; leave headroom for new gameplay. Existing frame budget gate stays enforced, add destruction worst-case fixture rather than modifying the prior fixture away. On reference machine at sustain load target stable 60fps if that is the project's current performance target; enforce the actual existing CI budget and report p50/p95/p99 and long-frame causes in review. Do not assert a performance target is achieved until measured.

---

# 16. Lifecycle, reflow, navigation and future scope

## 16.1 Layout changes and restoration policy

Text lines are visual, source anchors semantic. A font load, viewport width change, zoom, responsive layout, skin switch, content mutation, collapsible section or page navigation can invalidate visual slices. A detached object keeps frozen shape/mass and local origin in its current session; do not recalculate its mass from a newly wrapped line. MVP safe policy: **reset only ephemeral fractures transactionally on meaningful layout-epoch change**, preserve established ordinary props/bag/Authority behavior, then publish new scanned geometry. A resize may visibly heal temporary destruction; tell testers this is a deliberate prototype limitation and evaluate whether it is disruptive. Do not reset on every scroll, normal animation frame, camera shift or extension-owned mask operation. Detect/coalesce genuine geometry changes using existing adapter lifecycle and revision signals; filter extension-owned effects to avoid observer feedback loops. If the host removes a source entirely, retire the affected ephemeral representation rather than reconstruct its content. If a UI reset/restore would overlap the wizard, use existing safe position reconciliation/recenter/recovery rather than teleport into solids. Existing held persistent item implies an ordinary source claim that must remain consistent through its established reflow behavior.

Longer-term, re-anchor only if exact source membership and geometry/mask capability can be resolved in new layout; if not, restore ephemeral damage safely. Re-anchoring a fractured visual line across different wraps is not always meaningful. New topology would need careful mapping of source intervals and cut fragments. Source ownership, cut revision and visible masks must be reconciled before any new geometry/frame is published. No stale epoch callback applies to a new page, active tab or source. Preserve existing scanner incremental startup; a newly measured region may enrich material without changing epoch if source identity and existing surfaces remain valid. All callbacks validate per-session disposal tokens.

## 16.2 Navigation and pause

Pause freezes simulation and strain/spill/restore counters (no wall-clock effects). Existing game session/page travel, one wizard across tabs, Back/Forward, off-library waiting and extension updates remain as designed. On navigating/dismissing, clear ephemeral material state and restore all owned masks/colliders/effects without persisting rubble. Existing held link or ordinary bag items follow established Authority flows. On extension worker suspension/restart the normal recovery restores approved saves only; ephemeral fracture state is not stored. On page eligibility loss, document hidden behavior or transfer to another tab follow existing lifecycle, ensuring no queued fracture or host mask after teardown. Between pages the visible internet should resume unchanged; never leave a damaged host view behind. The new system must not silently prolong link kick authorization or resolve stale page actions.

## 16.3 Open web, safety and multiplayer

M4's generic site adapter can consume the same visual material contracts, but is not a prerequisite for proving D2/D3 on Wikipedia. Broader coverage needs site-specific capability detection, protected/sensitive site exclusion policies and permissions review exactly as the existing plan specifies. Generic visual material scanning does not authorize login, banking, health, email, payment pages, form actions, embedded media or third-party frames. Do not broaden existing host permissions or change sensitive defaults for this feature. Page actions remain the explicit existing allowlist; arbitrary destructible site components are inert with respect to real clicks. The long-term vision may physically reinterpret nearly any visible page, but unsupported features should gracefully remain intact, not force special-case hacks per site.

Multiplayer later requires authoritative geometry agreement/versions, synchronized material events, deterministic spawn ordering, anti-duplication and ownership arbitration, body budgets, reflow policies, moderation, security and network-state validation. Different screen widths can change lines and strength; do not synchronize client-generated pixel graphs as if they were identical worlds. Consider shared canonical scenario/layout or semantic events with explicit layout-dependent divergence; investigate after single-player is excellent. Keep local authority envelope/persisted item IDs stable. The existing ghosts remain position echoes; future material replays are not assumed. This project is transmedia and may eventually explore post-internet art: physically manipulating the familiar medium itself is a powerful artistic gesture, not a requirement to build a social movement or destructive tool for real websites.

# 17. Testing, quality gates and owner playtest

## 17.1 Layered validation

All existing CI gates are inherited and must continue to pass at each grouped checkpoint. Add new targeted tests rather than weaken or replace old ones. The below is a proposed test contract, not a claim the tests have been written or run.

| Level | Required coverage |
|---|---|
| Pure unit / Vitest | monotonic mass and thickness response; finite numeric bounds; no DPR dependence; region/shape estimation fixtures; force direction/relative velocity; repeated hits idempotent; bond topology and connected components; compound sliding and release; ownership disjointness; mass approximation; deterministic allocation and stable ordering; restoration and budget behavior |
| Property-style/generated cases | arbitrary valid split order, adjacent/overlapping ranges, split-merge cycles, duplicate/expired contact, simultaneous claim, layout epoch changes; atom union conservation and uniqueness across thousands of seeded commands; no NaN/Infinity; no negative or orphaned mass; stable final state/events for same seed/commands/geometry |
| Controller integration | ordinary jump/wall jump/ledge/climb/sprint/crouch/slide (as currently supported); strong fall fracture; pre-snap ledge failure both sides; continuation into next surface; fast sweep; too-small holes; unsupported mask hold; standing on grouped debris; falling below page; no erroneous air-jump refill |
| Physics wrapper | legal fixture mutation boundaries; source cut/static revision sync; no stale contact; thrown item hit deduplication; sleepers/rotation; queued impact expiry; compound split velocity and mass properties; saturated contact/body budgets; same-tick interaction safety |
| Adapter/mask | visual equivalents across tags; exact text ranges; mixed font/style/line wrapping; clipped/hidden/editable excluded; no double mask; correct source identity; host changes while mask active; no unauthorized style/DOM changes; supported image mask; future individual border feasibility proof |
| Authority / storage | 250ms injected delay with source reservation race; existing grabs/throws/bag/V travel unchanged; same source pending fracture refused; no changed persistent schema, no new storage writes on fracture; update/worker restart and tab transfer |
| Playwright real Chromium with extension | summon on fixture/article, zero idle cost, startup, normal browse restoration, hit/cut/mask synchronization, reflow, pause/resume, teardown mid-fracture, navigation/Back/Forward, reduced motion, max load, repeated sessions; Chrome and Edge compatibility per existing target |
| Security / policy | no remote code/eval, unchanged permissions, no screenshot capture, protected contexts excluded, no page click from fracture, no persistent content, no additional telemetry, no unapproved remote requests, existing allowlist tests |
| Performance | stress multiple max-cap fragments/enemies (when compatible), worst-case repeated impacts, long article incremental scan, mask updates and fixture revisions, sleeping/restore, memory across repeated activation, reference startup ≤500ms; existing frame and gzip gates |

Add a local deterministic fixture harness, not a new dependency unless justified. Provide reproduction commands, seed, known fixture revision and human-readable summary of expected contact/material events. Tests must inspect actual source visibility, collision state and owned object, not just count particles. Use small generated fixtures for stressful layouts without including users' actual page data. Existing saved Wiki fixture corpus can extend with controlled, legally appropriate test content. Don't add telemetry to diagnose automated tests.

## 17.2 Canonical scenario matrix and exact pass conditions

| ID | Scenario | Pass criterion |
|---|---|---|
| W01 | Summon on reference fixture; no destruction commands | Same normal navigation/movement behavior; startup/frame/permissions/idle gates pass |
| W02 | Matching 1px and 2px simple strokes (D6; D0 can test abstract material only) | Same length/material and controlled impact: thin yields sooner within tuned range; both safe under designated routine traversal; no unsupported masking claim |
| W03 | Different text sizes and widths | Mass ordering follows estimated painted area; same-size differing DPR invariant; large heading lift refuses immediately with clear response |
| W04 | Tear exact central glyph cluster | Exactly its source slice is masked and cut, neighbors unchanged; one body; standing/falling rules respect resulting width |
| W05 | Same source struck twice and E pressed while pending | One ownership claim; no duplicate bodies or duplicate bag entries; refusal consistent |
| W06 | Pop word, fracture word in midair | Original hole unchanged; child union equals parent membership; no second original extraction or source reappearance |
| W07 | Low-speed ledge catch and climb | Existing ledge behavior and air-jump rules preserved |
| W08 | Strong controlled fall/grab onto fragile region | Exact contact region fails before snap; continued remaining fall; no successful-ledge/landing event or erroneous reset |
| W09 | Strong fall over two lines | If first cut, subsequent intact lower line remains valid; no tunneling due to remaining-time loop |
| W10 | Place/tilt cohesive text | Rotation/slide follow gravity, order and friction; no spill when flat and retained; correct opening and release continuity |
| W11 | Spill opposite directions / empty composite | Left/right behavior consistent; no ghost carrier collider when all non-real-carrier glyphs depart |
| W12 | Full fragment budget | Existing bodies persist; legal grouping or intact refusal; bounded tick cost; no source lost |
| W13 | Throw loose piece onto another line | Contact via same evaluator; intentional supported cascade bounded, no direct navigation |
| W14 | Restore out-of-region unheld debris | Original resurrects only when physical body is retired safely; no duplicate or player overlap; held and reserved pieces exempt |
| W15 | Resize/zoom during fracture and during hold | Documented ephemeral reset/rebase policy; no stale masks/fixtures; existing saved props unaffected; no per-scroll healing |
| W16 | Navigate, Back/Forward, transfer tab, close/reopen | Temporary destruction clears and real page restores; persistent inventory matches existing contract; no stale action/effect post-dispose |
| W17 | Dismiss while action/restore/Authority pending | Extension-owned effects removed; no host overwrite; inventory request handled by existing lifecycle; no extra storage writes |
| W18 | Host removes/changes source range while active | Source invalidated; safe retirement/restoration; nothing recreated or changed by extension |
| W19 | Arabic/Indic/RTL/emoji/ligatures and text wrapping | Eligible shaped groups only; no broken grapheme/incorrect glyph mask; unsupported coarse fallback; v5 anchors unchanged |
| W20 | Protected control, editable page, ineligible page | No new destruction, input/page actions unchanged; no permission requests introduced |
| W21 | Repeated seeded stress test | Stable ordered events/state for identical inputs; bounded time/body count; source union and owner invariants never violated |
| W22 | Missing image load or unsupported paint (D6) | No duplicate, no hole without physical piece, no hidden controls; intact fallback |
| W23 | Link action F/X/throw | F valid navigation remains; accidental collision and deliberate material strike do not follow link; existing authorization/cancel safety preserved |
| W24 | All approved extension restoration fixtures | Byte-identical controlled host restoration, no extension-owned styles/highlights/observers remain, existing page behavior passes |

## 17.3 Owner playtest rubric

Owner plays each milestone before architect approval, rather than judge from logs alone. Use 5–10 minute sessions on lab and real articles, with no explanatory coaching for first interaction. Ask testers to predict which piece they can lift, demonstrate a safe landing vs high-impact break, identify why a grab failed, and invent a use for a loose fragment. Observe whether they retry because they're curious or because rules are confusing. Record reproduction steps, fixture/commit, control state, visible expectation vs actual behavior, and a short local dev trace if needed. External tester consent/privacy rules remain intact. Do not collect article text or URLs in analytics. Proposed scorecard, owner may adapt:

| Criterion | Questions | Fail signal |
|---|---|---|
| Responsiveness | Did Jay do exactly what I intended? | Delayed contact, forced animation locks, unexpected input conflicts |
| Physical legibility | Did size, contact point, tilt and weight explain results? | Invisible walls, arbitrary material strength, random break location |
| Traversal trust | Can I still move normally? | Routine jumping destroys necessary supports; repeated unfair ledge failure |
| Emergent fun | Did I discover a new combination? | Destruction is a repetitive effect with nothing meaningful to do with parts |
| Character | Does Jay look like himself reacting to physical matter? | Generic stiff poses, no sense of effort/weight, comedy undermines control |
| Restoration/safety | Is the webpage still recognizable and restored? | Duplicate letters, phantom supports, actual controls affected, persistent damage |
| Performance | Was play smooth under deliberate stress? | Noticeable jank, input latency, frame spikes or missing parts |

A good D3 demonstration: player chooses a line, removes it, creates a spill without a new button, laughs or reacts at the consequence, uses at least one loose piece in a new physical interaction, and resumes ordinary movement. Aim for the user to voluntarily experiment again. Benchmark normal movement against current build; if destruction makes an ordinary article feel less fun, tune or reduce scope before progressing. Do not accept a polished animation in lieu of true material ownership or collision consistency.

---

# 18. Revised roadmap and delivery increments

## 18.1 Product route

- Keep M1/M2 shipped foundations intact. Finish or safely close outstanding reviewed movement/melee consolidation work according to existing owner approvals; do not overwrite or automatically merge a pending PR. The existing M3 enemy prototype (bugs/spiders) can remain available for regressions. Defer *expansion* of conventional enemy attacks, health systems, spell progression and AI until the material core is validated. Existing combat features are not deleted by this RFC.
- Create D-track alongside the M3 plan, with its own ADR set, fixtures, feature flag and owner playtests. Recommend architect reorder: **D0–D3 proof → D4 environmental traversal → D5 environmental combat integration → reassess remaining M3 / D6 expansion → M4 eligibility and generic adapter.** D6 and hardening can be scheduled incrementally; do not hold all of M4 hostage to every advanced paint type if a stable subset is fun.
- D1–D3 should be deliberately small, vertical and testable. Don't implement a general fracture graph, multiplayer protocol, future inventory crop schema or complex non-text decomposition before a working paragraph. If prototype isn't enjoyable, reduce scope, iterate or stop the track; preserve fallback to current stable game.
- Season 0 tester release needs approved privacy/store/tester plans, current existing gates and actual owner playtest. D6/DC work is not automatically required to release a polished text-first subset, provided honest product description. Season 1 multiplayer, mobile/Safari and full internet ambitions remain later independent decisions.

## 18.2 Delivery plan by grouped PRs

One PR per approved step, grouped into milestone checkpoints as the owner already organizes work. Establish the active baseline branch/commit, write plan and acceptance criteria, submit narrow PRs, review one-page progress report, run full suite at group checkpoint, have owner actually play, then architect rules on merge. The proposed numbering below is logical, not existing issue/PR numbers or estimates. No calendar duration promised; measure D0 results before sizing. If change needs a decision not yet made, stop at its gate rather than smuggle it into a PR.

### Group D0 — Material lab and architectural feasibility

| Step | Builder task | Exit evidence |
|---|---|---|
| D0.1 | Establish current baseline; diagram actual controller/Planck/prop/Level/effects order; inventory source claim and mask behavior; record existing PR status | Architecture delta notes, current green suite/known baseline failures, no speculative rewrites |
| D0.2 | Add fixture with approved synthetic text sizes/styles, long lines, wraps, glyph clusters, low/high ledges, conceptual weak/strong stroke controls, test image sizes, protected context examples | Real Chromium lab, deterministic test harness, no production new behavior |
| D0.3 | Spike exact text source ranges/masking, coexistence with ordinary props and restoration; non-text capability investigations explicitly isolated | Verified eligible text grain, documented unsupported cases, DOM/paint restoration and performance evidence |
| D0.4 | Package material profile/tuning scaffolding and local debug view/data; run ordinary movement/control baseline | Owner can compare a small material lab/metrics; previous levels unaffected |

**Exit D0:** architect approves capability proof, integration order, scoped feature flag and minimal ownership contract. If source masks cannot safely hide even plain supported text at intended grain, fall back to safe coarser text grouping and reassess. No claim of fully destructible web.

### Group D1 — Material properties and the unified contact path

| Step | Builder task | Exit evidence |
|---|---|---|
| D1.1 | Pure visual-material profile and area/mass functions; local adapter summary for supported nearby surfaces | finite/monotone/DPR tests; inspect debug only; no changed grab yet |
| D1.2 | Unified contact-candidate contract, pre-resolution hook with default `hold`, queued rigid-body contact data; no break | Controller and Planck regression; stable source ordering and actual raw velocity capture |
| D1.3 | Add low-risk tactile strain/weight feedback; test lift limits in lab, preserve ordinary persistent grabs until integration decision | owner contrasts light/heavy, normal jumps identical; no source effects in failed lift |
| D1.4 | Integrate approved shared extraction claim adapter and targeted text cut interface behind experimental flag (no visible broad fracture yet) | source overlap/latency/rollback tests; effective geometry revision path verified |

**Exit D1:** ordinary baseline unchanged; local material behavior is comprehensible and measurable. All CI gates green. Approve exact first fracture case (deliberate strike to supported contiguous text region) and provisional threshold values.

### Group D2 — One destructible paragraph

| Step | Builder task | Exit evidence |
|---|---|---|
| D2.1 | Safe local atomization for plain text, bounded contiguous word/cluster plan, source ledger reservation + pure validation | property tests for exact source ownership/no overlap |
| D2.2 | Commit one accepted deliberate material strike: source mask + targeted Level cut + one loose body + restore plan | real text leaves source, exact gap, movable object; refusal leaves intact; restore teardown passes |
| D2.3 | Reuse existing E/R/throw/reach/targets for approved temporary fragment; reject over-limit / blocked claim before mask; ordinary inventory unchanged | grab once, put down, throw, re-grab; no bag or duplicate; 250ms original prop race tests |
| D2.4 | Split an existing loose word into bounded cluster groups by impact; add controlled healing and epoch reset | child union conservation; no duplicate original; budget/resize/teardown scenarios |

**Exit D2:** owner plays a real supported paragraph and can fracture, reuse and safely restore it. The feature feels like actual matter, not a visual stunt. No generic border/image fracture added. If weak input feel or ordinary movement regresses, iterate here. Consider making a small shareable demonstration only when real browser tests pass.

### Group D3 — Composite typography and the signature spill

| Step | Builder task | Exit evidence |
|---|---|---|
| D3.1 | Detached coherent line compound, mass properties, rotation and correct draw continuity; no internal slide initially | large/short compounds move predictably and render well |
| D3.2 | Internal guide, local gravity/friction/sliding, open retention failure, release at safe edge with body budget | deterministic opposite slopes, blocked end, capacity limit, no ghost carrier |
| D3.3 | Connect torque through real collisions/place/throw, coherent release/regrabs, source ownership and center of mass updates | owner can intentionally cause a spill without new control; no scripted explosion |
| D3.4 | Animation/audio/inspect and frame-budget hardening; playtest at multiple fonts, source sizes and real article sections | owner approval, D2 regressions + D3 benchmark and restoration |

**Exit D3 (go/no-go):** can the owner demonstrate the core magic, repeatedly and with joy? More than one experiment is possible from one set of rules. If no, modify material behavior or cut complexity. Do not proceed just because tests are green. D3 is the strategic pivot validation.

### Group D4 — Structural traversal

| Step | Builder task | Exit evidence |
|---|---|---|
| D4.1 | High-impact landing pre-contact failure with continuation/retry bounds | ordinary jump reference safe; hard fall breaks; lower intact surface is respected; no phantom contact |
| D4.2 | Momentum-sensitive ledge catch, precise source edge mapping and continued fall | both sides, no air-jump refill on failed grip, existing climb/let-go intact |
| D4.3 | Active support integrity, appropriate moving fragment standing, optional local high-energy secondary collision; owner approves any sustained load | no unfair routine collapse, readable break cues; traversal/respawn safe |

**Exit D4:** physical world enhances movement rather than sabotaging it. No new ledge/ground-pound controls assumed. High-impact fractures feel lawful. Full suite + gameplay comparison of current movement vs enabled material track.

### Group D5 — Environmental combat

| Step | Builder task | Exit evidence |
|---|---|---|
| D5.1 | Reuse current deliberate melee hit/action integration for material impacts, link action remains safe; generic impulse interactions | one intended attack per action; no F/X navigation conflict; no arbitrary damage magic |
| D5.2 | Existing bugs/spiders consume revised Level effective supports, contact debris through shared interfaces as approved; preserve existing damage arbitration | enemies lose real footing and are affected by thrown existing/eligible fragments; no double damage or chain storms |
| D5.3 | Tune emergent environmental combinations, maintain opt-in telemetry contract (no new event by default), stress 10-minute tester session | no crash, no stuck wizard, stable frame/restore; owner says environment is more enjoyable than standalone combat |

**Exit D5:** return to M3 planning. Decide which remaining enemy/spell features genuinely deepen interactions with the material world. Do not assume more attacks or keys improve fun. Conventional M3's existing 10-minute no-crash criterion still matters but is not sufficient by itself.

### Group D6 — Expand visible material families, capability gated

Separate slices so no unsupported paint is silently enabled. D6a simple existing rules/strokes after reversible masking proof and specific-source cut; D6b independent simple border side/corner with thickness/length laws, same visual behavior across tags; D6c eligible whole-image mass and safe reuse (ordinary legacy behavior preserved); D6d image partial crop or sheet/panel composite only if safe source partition + renderer + collision partition + restore capability is proved. Each has real fixtures and an explicit coverage statement. If a capability cannot be safely achieved under current policy, leave it intact and document the limitation. Do not request broader permissions to compensate for an unsupported cosmetic feature.

### Group D7 — Hardening and release handoff

Multi-script, font load, narrow/wide/zoom/skin, history, reflow, frozen normalization goldens, 360-layout anchor gates, page type/language and protected UI, performance on real reference pages, update/restart/tab behavior, localization and reduced-motion. Fuzz topology, stress/restore through 10-minute runs with max fragment budgets and navigation, evaluate real tester feedback. Verify privacy/store listing accuracy and tester enrollment readiness. Architect decides whether D-track closes in text-first form or a safe wider subset. Carry proven visual-material contracts into generic adapter M4 without claiming universal support or new privileges.

## 18.3 One-page progress report template for each slice

```
Slice / PR / base commit / experimental flag:
Goal and acceptance criteria:
Actual changes (files, contracts, no unrelated refactors):
What is observable in the browser (steps to reproduce):
Decisions made and alternatives rejected:
Source ownership / mask / collision behavior and failure cases:
Tests run (commands, results), tests NOT run and why:
Bundle / startup / frame metrics vs baseline:
Safety, permissions, storage, normalization and telemetry deltas:
Known limitations, unsupported paint, risks:
Owner feedback and architect ruling: approve / iterate / hold
Next slice's prerequisite (not automatic scope expansion):
```

---

# 19. Risks, proposed ADRs and owner decisions

## 19.1 Highest-priority risks

| Risk | Severity | Mitigation / stop condition |
|---|---|---|
| Inability to hide a visual component independently | Critical | Text-only eligible grain first; no unsupported border/rule/panel claim; capability gate and separate ADR |
| Duplicate/lost source or saved item | Critical | Shared canonical ledger, reservations, atomic split/restore, latency tests; stop if invariant fails |
| Inconsistent collision vs rendered fracture | Critical | Pre-contact resolution, revisioned Level cuts, safe solver boundary, coherent publish/rollback/teardown |
| Violating host-page or action safety | Critical | Existing closed layers + approved masks only, no page actions on collision, no permission changes, exact restoration fixture |
| Worsened locomotion | High | Keep routine forces safe, compare baseline, preserve input, genuine owner playtest; cut unsafe load rules |
| Unbounded scan or physics cost | High | Lazy activation, local progress, deterministic caps, body grouping/refusal, measured CI gates; don't remove gates |
| Flaky cross-language range behavior | High | Safe coarse run fallback, frozen normalization, explicit capability and language fixtures |
| Fragment churn on reflow | High | Epoch validation and documented ephemeral reset; coalesce real changes, exclude game effects/scroll |
| Roadmap becomes indefinite | High | D3 go/no-go, narrow proof, stop feature creep, no general paint engine required |
| Physics looks convincing but has no interesting decisions | High | Watch uncoached play; require throw/use/traversal combinations, not just destruction count |
| Replay/multiplayer overpromise | Medium/high | Scope replay to existing behavior; local deterministic stream only; separate netcode/geometry ADR later |
| A new mass limit invalidates saved legacy items | High | Keep existing item rules until reviewed; frozen detach mass, explicit migration only via existing authority |

## 19.2 Decisions proposed for architecture review (IDs assigned by architect)

1. **Visual material model**: visible appearance/geometry defines matter; semantics define meaning, source and safety. Which metrics and approximation tiers may be used? Approve conservative unsupported behavior.
2. **Unified contact/fracture resolution**: Level remains canonical, pre-snap movement evaluation, queued rigid-body impacts and safe fixture boundaries. Establish actual call order and deterministic tie policy.
3. **Canonical source ledger**: extend/bridge existing prop ownership claims, partition rules, exact source cuts, reservation/commit/effect failure contracts and epoch handling. Decide minimal change to existing prop manager.
4. **Ephemeral material lifetime**: no new persistent fragment schema, no remote data, safe healing, layout reset, dismissal and navigation, ordinary Authority unchanged.
5. **Rendering capability ladder**: verified text range mask first, original style fidelity, two layers and safe non-text masking proof before expansion. Which existing ADRs require amendments?
6. **Deterministic budgets and simulation scope**: reference values provisional, local fixed-step and input/geometry determinism, no guarantee of cross-layout destruction replay.
7. **Controls and environmental combat**: preserve E/R/F/V/Q and current approved melee binding; no new keys or navigation from physical collision. No broad enemy expansion until D3/D4 approval.
8. **Roadmap reorder**: D0–D3 proof and go/no-go, optional D4/D5, staged D6, release subset policy, retain existing M3 work. No actual changes to roadmaps/ADRs until owner and architect approve.

These are proposed subjects, not ADR-027 through ADR-034 assignments. Avoid renumbering existing docs. Architect can combine or reject them. Any rule conflict with an existing ADR must be resolved explicitly before implementation, not overridden by this RFC's prose.

## 19.3 Decisions requiring owner judgment

- Is a text-first public Season 0 release acceptable, or is safe simple rule/border destruction a necessary part of the first public identity?
- Should a temporarily visible magical guide explain the tilting line container? How strong should the physical illusion be relative to the desire to leave the webpage visually unchanged?
- Should low/medium strain persist for a short time or recover almost immediately? Is sustained load collapse fun? Default recommendation: recover ordinary strain, do not add surprise hanging timers.
- Should near-limit carry slow Jay or simply reduce throw power? Default: preserve movement responsiveness and use visual effort/shorter throws first.
- How long should out-of-region loose debris live? Prefer ownership integrity and meaningful persistence over instant healing. Exact duration emerges from playtests.
- Is resetting ephemeral damage on meaningful layout change acceptable during prototype? Default yes, explicitly communicated to testers; preserve ordinary bag items.
- Should a temporary fragment ever become a persistent item? Default no for D-track; consider only if it creates a distinctive player opportunity later.
- Are X melee/F link-kick bindings approved in actual branch? Do not introduce new action mapping without checking with the owner. Does the owner want X to be able to break link text as inert rubble while F retains navigation? Recommend yes under existing eligibility, with only intact legitimate link props navigating, no accidental click.
- Should direct high-speed landings and ledge grabs fracture on every eligible weak type or only clearly signaled ones? Default: ordinary traversal safe and deliberate high momentum risky; owner tune.
- What amount of post-internet artistic disruption is comfortable? Keep this world a playful reinterpretation of the medium, not a page vandalism mechanism or cultural campaign. Allow comedy and original visual identity to emerge from physical interaction.

---

# 20. Definition of done and implementation handoff

## 20.1 Minimum acceptable first proof

D2 or D3 is not done until every item below is satisfied on supported fixtures and at least one supported real Wikipedia page:

- [ ] Summon startup and ordinary traversal remain acceptable; actual existing CI gates pass.
- [ ] Player can intentionally fracture an eligible text region with the approved action.
- [ ] Exactly the fractured part disappears from the real page appearance and effective original support, with no DOM structure mutation.
- [ ] Real detached material appears at the correct pose, moves, can be held/thrown/dropped as designed, and can be fractured again without duplication.
- [ ] A heavier/smaller material comparison feels intuitively different, with an explicit refusal cue when applicable.
- [ ] The first cohesive line compound can tilt and, once loosened, release readable glyph clusters through a supported end (D3).
- [ ] Source ownership, mass bookkeeping, cut and restoration invariants pass automated tests; no invisible duplicate or ghost platform.
- [ ] The user does not need a new keybinding or a material UI to experiment.
- [ ] A failed capability/budget/Authority claim leaves the source intact.
- [ ] Dismiss, navigation and resize policy are tested; original page restoration verified and existing inventory unaffected.
- [ ] Local telemetry/permission/storage/normalization/package gates unchanged; no unapproved external fetches or markup execution.
- [ ] Owner approves the physical feel, with concrete playtest notes and known limitations; architect rules on next slice.

D4 additionally requires normal landing/ledge trust and high-impact continuation. D5 adds safe environmental enemy interactions and stable 10-minute runs. D6 requires a separate mask/geometry/render proof for each newly enabled visual paint family. D7 verifies supported coverage and release readiness. No branch is promoted merely because a showcase image looks impressive.

## 20.2 Instruction to the architect

Treat this proposal as a change in design emphasis, not a blank check to re-architect the extension. Begin with an audit of existing main and ADRs, establish the minimum contracts needed for an instrumented material lab, and propose D0 decisions and PR steps. Write down every point at which existing Level, prop ownership, controller or page-effect assumptions must change. Prefer reversible narrow changes first; refuse feature proposals that require breaking non-negotiable rules. Present alternatives when proper hiding or contact ordering is not possible. Preserve the owner's final approval after each playable slice.

The first implementation question is not “How do we make the whole internet destructible?” It is “Can we make one paragraph behave so convincingly that the player wants to experiment with it for another five minutes?” If the answer is yes, systematically extend proven laws across visual families. If the answer is no, refine material feedback and movement rather than increase feature count.

### Final design principle

**Visual first. Ownership always. Physics where it matters. Restoration guaranteed within the supported capability contract. Entertainment before simulation complexity.** The internet itself is the toy; Jay is the player's instrument for discovering it.

---

## Appendix A — Quick glossary

- **Atom:** minimum claimable material source portion at current supported granularity; not always a single character or body.
- **Bond:** local attachment, cohesion or support relationship whose capacity may be evaluated against load.
- **Compound:** collection of atoms with one active physical representation or lightweight internal constraint model.
- **Source ledger:** canonical ownership state that prevents duplication, conflicts and untracked holes.
- **Source slice:** logical source interval/component, independent of moved-body geometry.
- **Visual instance:** measured local layout/paint representation tied to an epoch.
- **Effective surface:** current collidable geometry after canonical cuts and dynamic surface validation.
- **Fracture plan:** validated deterministic proposal for source/graph, collider, body and mask changes.
- **Mask capability:** proven reversible ability to hide only the source portion represented by a fragment without harming the page.
- **Ephemeral fragment:** temporary local material, not a persistent inventory item.
- **D-track:** proposed staged world-material work, requiring owner and architect acceptance.

## Appendix B — Scope and verification disclosure

This RFC is a proposed architecture/product direction based on the user's supplied brief, design discussion and a partial local Webwiz source/review snapshot. It is not source code, a merged PR, a reviewed ADR, an actual benchmark, a measured mass table, a proof that arbitrary CSS paint can be masked, or a claim that the repository's current head has any proposed D-track feature. The illustrated parameters, interface shapes, order of delivery and prototype limitations are recommendations made without final owner/architect approval. Verify actual code/ADR contracts and current branch status before adopting implementation details. No repository files, roadmap, permissions, persistent data, telemetry or existing settings have been changed as part of writing this document.
