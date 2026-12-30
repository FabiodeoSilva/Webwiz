## ADR-023: Holes, tangible props, and props that work like their elements

**Status:** Accepted by the architect; the Rule 1 change approved by the owner on the condition that props work like their elements (2026-12-09) · **Date:** 2026-12-09 · **Deciders:** Project owner, lead engineer
**Amends:** CLAUDE.md Rule 1; extension doc Section 5.5 (surfaces), Section 5.8 (props), ADR-008 (snapshot props), ADR-010 (tiers), ADR-021 decision 2 (hit targets). Read with `pnpm doc "5.8"` and `pnpm doc "ADR-008"`.

### Context

S1's second playtest (owner, 2026-12-08):
- **The purple placeholder is jarring.** A grabbed element should leave a void: invisible, intangible, empty space.
- **Props lose tangibility.** A prop should be walkable, and the spot it came from a real hole you can fall into.
- **Props should work like their elements:** click a link prop to follow it, select a text prop's text.
- **Thin rules block climbing.** An `hr` drawn as a solid stops the wizard going up the page.
- **Throwing whole words is too strong** for a non-magical character; strength should decide what can be lifted (classes, later).

Constraints that shape the design:
- Rule 1 never let us edit Wikipedia's DOM. Wrapping a word in a `span` to hide it would split text nodes under Wikipedia's scripts (reference tooltips, previews, the table-of-contents tracker, selection, the editor), change what our own reader sees (the frozen normalization reads text nodes), and make perfect restore fragile.
- Props are drawn copies (ADR-008): we never move or clone page HTML.
- The wizard's controller is our own kinematic code; props are Planck bodies (ADR-007).

### Decision

#### 1. Rule 1, amended: the page's structure never changes; its looks may, through two channels only

- **CSS Custom Highlights** (`CSS.highlights`, names prefixed `ww-`) for text: a grabbed character, word, heading or link gets `::highlight(ww-hole) { color: transparent; text-decoration: none; text-shadow: none; }`. The glyphs vanish and their space stays.
- *(Amended by H2, below: the sheet is now the game's own adopted sheet.)* **One stylesheet of ours,** inserted with `chrome.scripting.insertCSS` at summon and removed with `removeCSS` at teardown (the service worker does both; `scripting` and the host permission already allow it). It holds the static `::highlight` rules and the per-element rules below.
- **Images and other replaced elements** are hidden with `visibility: hidden` through a rule in that stylesheet, using a structural selector generated from the element's position inside the article. **The selector must match exactly one element** (checked with `querySelectorAll(...).length === 1` before it's inserted, and again after every rescan); otherwise the old placeholder is used for that element.
- **Never `display: none`:** the space must stay, so nothing reflows under Wikipedia's scripts or our surfaces.
- **Restore** removes every `ww-` highlight and our stylesheet. The restore gate adds two checks: `CSS.highlights` holds no `ww-` entries, and a sampled hidden element's computed `visibility` and `color` are back to their originals. The DOM stays byte-identical, as before.
- **Spike S13, first:** confirm in Chromium, from the isolated world, that `CSS.highlights` reaches the page's registry and that the inserted stylesheet styles it. If the isolated world can't register highlights, there is no stylesheet fallback for text (a word has no element to select), so text holes keep the old placeholder, and the architect is asked before anything else is tried.

#### 2. Holes are physical, and they swallow clicks

- The hole's rectangles (the hidden range's client rects, or the hidden element's box) are **cut out of the level's surfaces**: `Level.addHole(id, rects)` and `Level.removeHole(id)` in `sim`, applied in a fixed step order so the sim stays deterministic.
- **The wizard's feet are a box, not a point:** a gap narrower than about 60% of his width is walked over (a one-letter hole in a line doesn't trip him); wider gaps drop him. The width is a tuning value.
- **A transparent click-catcher** of ours covers each hole in the document layer, so clicking the empty spot can't follow the invisible link or select the invisible text. It counts against the element budget (ADR-021, decision 10).
- **Healing** waits until the hole is clear of the wizard and of props; the surface never closes around him. The 15-second timer becomes a tuning value now that holes are part of play.
- Find-in-page and screen readers still find the hidden text: it's still in the page. Accepted.

#### 3. Props are tangible

- **Resting and thrown props are one-way surfaces for the wizard,** from above: he lands on them, stands on them, and jumps off them, including off a prop still in flight (a moving platform: he inherits its velocity while standing). A carried prop isn't a surface.
- **No side collisions with props in M1:** walking into a prop's side passes through it. Pushing props is a later feature; it adds jitter and tunneling risk the playtests haven't asked for.
- **Step order, each fixed step:** Planck steps the props; the controller then reads this step's prop surfaces with the level's surfaces; landing on a prop applies a small downward impulse to it, so it wobbles.

#### 4. Thin rules are one-way platforms

Anything drawn as a thin line (≤ 4 px tall: `hr`, a heading's bottom border, table rules, border lines) is a **one-way platform**, jumpable from below, like a line of text. Only boxes drawn thicker than that (images, framed boxes, the infobox frame) are solids. This replaces "rules and borders as thin solids" in step C.

#### 5. Grab granularity is a setting

`content/abilities.ts` holds a `grab` ability per character class: `"character" | "word" | "element"`. The classifier lifts the grapheme (ADR-020's text breaks), the word, or the element under the point. **M1's wizard grabs words.** When classes arrive, the human grabs characters and the strongman words, each with its own throw strength. Magic (transforming text, moving sentences) is a separate ability, designed with combat.

#### 6. Props work like their elements in play

| Prop | Works like the element | Not copied, on purpose |
|---|---|---|
| Link | Click it, or touch it and press F: it follows the link through the page-action allowlist (main-namespace articles only), as step H's link travel | Reference tooltips and page previews (Wikipedia's scripts) |
| Text (character, word, heading) | Same font family, size, weight, style and color, sampled from the source's computed style; the text can be selected and copied | Page styles beyond those properties |
| Image | The same image from `upload.wikimedia.org`, at the source's resolution (its `currentSrc`) | Captions, file-page links |
| Complex box (table, infobox) | A labeled crate, as now | A working copy |

- **Pointer events on props only:** the document layer stays click-through everywhere else.
- **`PropSnapshot` gains `href`** (a validated main-namespace path, never a full URL) and a closed `style` record (font family, size, weight, style, color as `rgb()`). Additive; props are local state in M1. Telemetry never sees either (Rule 11).

### Options considered

| Need | Chosen | Rejected, and why |
|---|---|---|
| Hide a grabbed word | Highlight, transparent | Wrapping it in a `span` (edits the DOM, splits text nodes under page scripts and our reader); a background-colored patch (breaks on images, gradients, dark mode; F0 already dropped it) |
| Hide an image | Inserted stylesheet, exact structural selector | Editing its attributes (edits the DOM); `img[src=…]` (hides every copy of a repeated image) |
| Inject our CSS | `chrome.scripting.insertCSS` / `removeCSS`. *H2: replaced by `document.adoptedStyleSheets` from the game's world, with the not-put-back rule.* | `document.adoptedStyleSheets` from the isolated world (shares a page-owned array the page could overwrite). *H2: accepted; a site that overwrites it is obeyed.* |
| Tangible props | One-way surfaces, moving platforms | Full two-way collision (pushing, jitter, tunneling; not asked for yet) |
| Thin rules | One-way platforms | Solids (block vertical climbing, the main way through a page) |

### Trade-off analysis

Holes cost a stylesheet, a highlight registry and click-catchers, in exchange for the void the owner asked for, with the page's structure untouched and restore still exact. The exact-selector check means an occasional image falls back to a placeholder instead of hiding the wrong copy. One-way props give "stand on what you threw" without the physics complexity of pushing.

### Consequences

- **Easier:** the page looks emptied where you took something; holes become level design (dig through a line, fall to the next).
- **Harder:** two more restore checks; healing must wait for a clear hole; props carry styles and links.
- **Revisit:** side collisions and pushing (Movement 2.0); breaking by material and strength (classes, before M3); hiding complex boxes once S13 shows the stylesheet path is reliable.

### As built (E2)

- **Owner ruling (E2): "any element that gets displaced" leaves a hole.** There is no placeholder anywhere. Text (words, headings, links) uses the `ww-hole` highlight. Images and every other element use a `visibility: hidden` rule. An element whose structural selector doesn't match exactly that one element isn't lifted: the grab refuses and the hole status counts it as `refused`. *As built (group 3, architect):* the player then sees a short toast on the HUD (`toastGrabRefused` in the locale file), also announced in the live region. A grab refused because too many elements are already hidden counts as `refused` too, but shows no toast. When a rescan finds that an open element hole's selector no longer matches exactly, that hole closes and the prop heals.
- **Selectors** are child positions from `#mw-content-text` (`#mw-content-text > *:nth-child(3) > *:nth-child(1) …`). The service worker accepts only that shape (`HOLE_SELECTOR` in `protocol/holes.ts`): at most 64 rules, 512 characters each. It inserts the new sheet before removing the previous one, and only for the active game's tab (`page.style`).
- **The highlight registry is shared** with the page's own world (S13). We own only the `ww-hole` name, re-set it if something removes it, and delete only that name at teardown.
- **Healing** waits for the `healAfter` tuning (15 s by default, 2–60 s) and a clear hole: the wizard's box and every other prop's box stay outside it, checked when the heal starts and again before the hole closes at the end of the float. The feet box is `holeFeetFraction` (0.6) of the wizard's width.
- **Restore gate:** `pageLooks` (e2e fixtures) compares our `ww-` highlights and the computed visibility, colour and text decoration of the article's images, links, headings and first paragraphs, before the summon and after the dismiss, beside the byte-identical DOM check. `restore.spec.ts` and `holes.spec.ts` (a word and an image, dismissed while carrying) run it at 0 and 250 ms.
- **Image hosts:** every captured fixture serves article thumbnails from `thumb.wikimedia.org`, which Rule 12 didn't allow, so image grabs had never worked on real pages. By owner ruling, prop images load from `upload.wikimedia.org` or `thumb.wikimedia.org` (exact hosts, https; `isImageUrl` in `render/props.ts`). Rule 12 in CLAUDE.md is amended to match.

### As built (E3)

- **Prop surfaces** (`physics.surfaces()`): each uncarried prop's top edge is the top of its rotated box's bounds, with where it was at the step's start and its sideways move. Each fixed step, Planck steps the props first. The game then hands this step's surfaces to the controller (`world.surfaces`), and the controller steps.
- **The controller** lands on a prop crossed from above (`ground: { kind: "prop" }`, no ground anchor). Standing on one moves the wizard sideways with it and keeps his feet on its top. A jump adds the prop's sideways speed and any rise. Down drops through it. When the prop goes (grabbed, healed, gone), he falls. Rising into a prop or walking into its side passes through.
- **The wobble:** landing emits `landedOnProp`, and the game calls `physics.push`, a downward impulse of 10% of the landing speed (at most 100 px/s). A resting prop wakes, wobbles and sleeps again, and its phase stays "resting".
- **Grab granularity** (`content/abilities.ts`): `grab` caps what an element's rule offers (`lift`). Paragraph text is never lifted more than a word at a time. A heading or link at `"word"` gives the word under the point, stopping at the element's own text (a word running out of a link ends at the link's end). At `"character"`, a heading or link gives one grapheme. Images are lifted whole. The wizard is at `"word"`.
- **Text props** draw their word in the source's sampled style, and their text can be selected and copied (`e2e/prop-text.spec.ts`). Link props carry `href` for step H. Image props already used `currentSrc`, as built in slice 3d.
- **Rules:** thin vertical lines stay solids, which keeps the infobox frame's sides as walls. Rules keep the element that draws them for reactions (`ruleBox`), so a drop on a heading's border still reacts as the heading.

### Amendment H2: the game's own hole sheet (owner approval 2026-12-16)

Evidence: `docs/reviews/H2-spike.md`; adoption: `apps/extension/lib/holes.ts`, `e2e/holes-sheet.spec.ts`.

- **The channel.** Element holes and the `::highlight(ww-hole)` rule live in one constructed `CSSStyleSheet`. The game appends it to `document.adoptedStyleSheets` from its isolated world when the first hole opens, and removes only that sheet when the last hole closes or the game tears down, the orphan watch included. *Amended (P2 C2, 2026-12-30): it now stays adopted from the first hole to teardown; when the last hole closes it is emptied to the marker and the highlight rule. Taking an adopted sheet with a cascade layer out of the page's list restyles the whole document, and putting it back restyles it again: measured on United States (18,600 elements) with no game summoned, removing it cost about 150 ms and appending it about 80 ms, which was the owner's 150 ms gap in the large-page tour (step 10, where he leaves the stretch he broke). Teardown still takes the sheet out, once.* Its first rule is the marker `@layer ww-holes;` (`HOLE_SHEET_MARKER`). The worker no longer styles pages: the `page.style` message and the `insertCSS`/`removeCSS` calls are gone.
- **Rules.** `holeStylesheet` in `protocol` builds the text. It throws on any selector that isn't `HOLE_SELECTOR`'s shape and on more than 64 hidden elements, the checks the worker used to make.
- **Tracking the element.** The game holds each hidden element. A `MutationObserver` on `body` (child lists, the subtree) remakes its structural path at the microtask after each change, before the next frame. That fixes the three-image counterexample. An element that leaves the document, or has no exact path, closes its hole.
- **Exact paths, cheaply.** `structuralPath` counts siblings and checks that the document has one `body`. A chain of child steps from it names one element by construction, so the per-path document query is gone (29 ms → 1.1 ms for 64 deep elements on the longest fixture).
- **Edits by rule.** The game changes only the rules that differ (`deleteRule`/`insertRule`). Replacing the whole text made Chrome restyle the document: 60 → 34 fps under a site that changes the page every frame. Rule edits measured 58.6 fps against 60.5.
- **The site wins.** If the site drops our sheet (checked each frame while adopted), every hole closes, the sheet is never put back, and later grabs that would leave a hole are refused until the next game.
- **Restore gate.** `pageLooks` also compares the page's adopted sheets before and after, so our marker never stays.
- **Follow-ups (architect, 2026-12-16).**
  - Every refused grab shows the usual toast, whatever the reason: no exact match, the 64-element limit (unreachable in play while props are capped at 30, and tested in `test/holes.test.ts`), or a dropped sheet. Nothing visible is copied.
  - The observer runs only while an element hole is open; text holes are ranges and need none.
  - When the engine keeps a different number of rules than were written, the sheet is rewritten whole instead of edited by index.
  - An element hole survives the back/forward cache and keeps following the page (`e2e/back-forward.spec.ts`).
  - There is no `onInstalled` sweep of open tabs: an orphaned game's watch removes its own sheet.

### Later, sketched (not M1)

- **Movement 2.0**, after M1, one move at a time with an owner feel check each: wall slide and wall jump on solids and the screen edges (climbing is the hard direction on a page); ledge grab and pull-up; double jump on (the `airJumps` setting); jumping off thrown props (already possible here); crouch, crouch-walk and slide; faster starts and stops and more air control. Principle: easy to learn, hard to master.
- **Classes and strength**, designed before M3: a class is data (abilities, grab granularity, throw strength, magic). Human: characters; strongman: words, thrown farther; wizard: magic. Materials gain break thresholds: glass shatters, stone resists. Breaking is drawn and simulated in our layer only; the page itself is never touched.

### Action items

1. [x] Spike S13: highlights and `insertCSS` from the isolated world, in Chromium with the extension.
2. [x] Holes (E2): highlights for text, the exact-selector rule for images, click-catchers, the two new restore checks; Rule 1's wording in CLAUDE.md.
3. [x] Level holes in `sim` (tests first), the feet-box width, healing that waits for a clear hole.
4. [x] Props as one-way and moving surfaces for the wizard.
5. [x] Thin rules as one-way platforms (step C's surfaces).
6. [x] `grab` granularity in `content/abilities.ts`; the wizard on words.
7. [ ] Link props follow links (with step H). *Done in E3:* text props selectable with sampled styles; image props at `currentSrc`; `PropSnapshot.href` and `style`.
