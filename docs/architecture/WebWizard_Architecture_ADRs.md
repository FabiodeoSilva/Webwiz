# Web Wizard: Game Architecture Decisions

**Decision records ADR-001 to ADR-004 and ADR-011 to ADR-015, plus supporting engineering decisions**

| | |
|---|---|
| **Status** | ADR-001 to ADR-004, ADR-012 and ADR-014: Proposed. ADR-011, ADR-013 and ADR-015: the owner's decisions are accepted (2026-12-01); their design details are Proposed |
| **Version** | 1.9: the architect's answers on week 6 (local `ObjectId`s prefixed `l:`); see Appendix D |
| **Date** | 2026-12-08 |
| **Deciders** | Project owner, lead engineer |
| **Scope** | The Web Wizard browser game ("The Overweb", Season 0: *The Great Library*) |
| **Related** | `docs/architecture/WebWizard_Extension_Architecture.md` (v0.9): ADR-005 to ADR-010, and the Foundations phase (F0) that comes before milestone M1 |

---

## 1. Context in one page

**The game.** Players are wizards who move, fight and build on top of real web pages. The MVP is limited to Wikipedia, called "the Great Library" in the game. The thin disguise is deliberate, for trademark reasons.

**The four MVP pillars:**
1. Turn a web page into a playable space.
2. Interact with page elements through a physics engine.
3. Carry data (items, inventory) across pages.
4. Basic combat.

**The constraint that shapes everything: there is no shared world geometry.** Each player's level is built from the layout of the page in their own browser. Two players on the same article can differ in:

- window size and browser zoom
- Wikipedia's appearance settings (text size, page width, dark mode) and skin
- desktop site vs. mobile site, which drops some elements and collapses sections
- **revision**, if the article was edited between their page loads
- **the HTML itself.** Wikipedia is moving article rendering to a new HTML engine (Parsoid) through an incremental rollout, so readers of the same article can receive structurally different HTML.

Two consequences follow:
- The server never has the map, so it cannot run physics.
- Positions shared between players must be expressed by *meaning* (which block, which word), not by pixels.

**Owner decisions (2026-12-01):**

| Decision | Recorded in |
|---|---|
| Players are 14 or older, with open (free-text) chat | ADR-013 |
| Season 0 (single-player tester) progress carries over as badges only | ADR-011 |
| Money comes from cosmetics only | ADR-015 |

**Next phase.** Before milestone M1, a time-boxed Foundations phase (F0) proves the riskiest assumptions in code and turns the architecture's rules into automatic checks. It is defined in the extension doc v0.4, Section 16.

---

## 2. Guiding principles

1. **Sync meaning, not pixels.** Positions are intentions, not coordinates.
2. **Never touch the host page.** Everything renders in the game's own layer. A grabbed element's spot is covered by a deliberately visible "missing" placeholder in our layer.
3. **The spectacle is local; outcomes are shared.** Each screen animates in its own layout, while the rules decide results.
4. **Trust tiers:**
   - movement and physics: the player's browser is trusted
   - combat: the server referees
   - economy, inventory, Citadels, familiars: server only

   Until accounts exist, the single-player MVP keeps a local "Season 0" save. It never becomes economy data (ADR-011).
5. **Content is data; behavior is code.** Chrome Web Store policy for Manifest V3 extensions requires all logic to ship inside the extension. Remote JSON configuration is allowed. An interpreter that runs complex commands fetched remotely is not, even when those commands arrive as data. Keep remote content **declarative**: numbers, text, tables, and choices between behaviors built into the code. Never ship a scripting language inside quest data.
6. **One engine, many shells.** The core simulation has no dependency on the DOM or the browser.
7. **Only index what every reader is guaranteed to see.**
8. **Whoever disturbs an object owns the consequences.**
9. **Players meet on purpose.** Live presence happens at chosen places and times, not on every article (ADR-012).
10. **Safety is enforced on the server.** Chat, reports, blocks and age rules live in the protocol and are enforced server-side, never only in the client (ADR-013).

---

## 3. Glossary

| Term | Meaning |
|---|---|
| **Block** | One unit of article content: paragraph, heading, list item, image, table cell, infobox row. |
| **Anchor** | A position based on meaning: a block plus a spot inside it (a character position, or a 0–1 position across an element's box). |
| **Normalization** | The exact rules for extracting a block's text. Every client and the server must produce identical output. |
| **Room** | A multiplayer space, keyed by *language + Wikipedia page ID*, plus a copy number when crowded (`lang:pageId:copy`). By default, rooms open only at meeting places (ADR-012). |
| **Owner** | The one client allowed to simulate a given object right now. |
| **Ownership number** | A counter that increases with every grab, so stale messages are ignored. |
| **Keyframe** | An important moment in an object's path (launch, bounce, hit, landing), stored as an anchor. |
| **Settle** | The owner's final, authoritative message saying where an object came to rest. |
| **Skirmish** | PvP on regular pages, using rules-based combat refereed by the server. |
| **Arena / built space** | A space with fixed geometry that is identical for every player (Citadel interiors, arenas), entered through bubble portals. |
| **Browser version** | The game running on our own website, with Wikipedia articles loaded through Wikipedia's API. No extension needed. |
| **Shell** | A thin client wrapped around the shared engine: the extension, the browser version, or the Safari app. |
| **Season 0** | The single-player MVP and its tester period. Its progress carries over as badges only (ADR-011). |
| **Local authority** | The in-browser stand-in for the server during single-player. It speaks the same request→confirm messages the server will (ADR-011). |
| **Meeting place** | An article the game chooses (a quest hub, a Citadel site, the featured article, an event page) where live presence and chat are on (ADR-012). |
| **Beacon** | A player's opt-in signal that opens a live room on the article they're on (ADR-012). |
| **Echo** | A recorded run by a real player, replayed on the same article for others (ADR-012). |
| **Haunt** | A bot or scripted presence, always labeled as such: the dead internet, as lore (ADR-012). |
| **Age band** | 14–15, 16–17 or 18+, set by an age check before chat (ADR-013). |
| **Policy table** | Per-country rules (minimum ages, who may chat with whom, defaults, retention), shipped as declarative remote data (ADR-013). |

---

## ADR-001: Positions based on page meaning

**Status:** Accepted by the architect on the F0 exit review (2026-12-08) · **Date:** 2026-11-30 · **Deciders:** Project owner, lead engineer

### Context

Multiplayer, saved objects, replays and server-side checks all need a way to say *where* something is. That description has to stay correct across every layout difference listed in Section 1, and across edits to the article. Positions based on page structure (CSS selectors, XPath) fail when the skin, the desktop/mobile site, or the HTML engine changes. Only anchors based on the **text content** survive all of these.

### Decision

Express every shared position as an anchor based on meaning, in four layers.

**Layer 1: which page.** The language plus Wikipedia's numeric **page ID**, never the title or URL. A page keeps its ID when it is moved to a new title. A redirect is a separate page with its own ID, so always use the ID of the article actually displayed (the redirect *target*). That way "USA" and "United States" land in the same room. The revision number travels as information but is **not** part of the room's identity; otherwise every edit would split players.

**Layer 2: which block.** Identified by content, with several backup clues:

```ts
type BlockRef = {
  fp: number;      // 53-bit hash of the block's normalized text (fits exactly in a JS number;
                   // 32 bits would collide somewhere across millions of pages)
  occ: number;     // which copy, if identical text appears twice
  sec: number;     // hash of the heading path, e.g. "History > Early life"
  ord: number;     // position within that section (backup clue only)
  quote: string;   // first ~24 normalized characters (for fuzzy matching)
  key?: string;    // stable name when one exists:
                   // "file:Toaster.jpg", "infobox:Inventor", "heading:History"
  copies?: number; // as built (M1 PR G): on saved refs, how many blocks had this text (1 included)
};
```

**Layer 3: where in the block.**

```ts
type Anchor =
  | { kind: "text"; block: BlockRef; offset: number }        // character position in normalized text
  | { kind: "box";  block: BlockRef; u: number; v: number }; // 0..1 across the element (images, tables)
```

A wizard standing on the word "toaster" is stored as *standing on character 412 of this paragraph*. Whichever line that word sits on in a given layout, the wizard stands on "toaster."

**Layer 4: off the ground.**

```ts
type Pos =
  | { mode: "ground"; at: Anchor; facing: 1 | -1 }
  | { mode: "air"; ref: Anchor; dx: number; dy: number; vx: number; vy: number }; // em, em/s
```

Air positions are measured in **content em**: the computed font size of the article's body text in that player's browser (measured once per page from a reference paragraph). Using body text, rather than the font size of the anchor block, keeps a jump the same size whether it starts from a paragraph or a large heading, while still scaling with each player's text-size setting. Being in the air is brief: on landing the position becomes "ground" again, so errors never build up.

**What the `protocol` schemas accept** (they reject anything else, including unknown fields):
- `fp` and `sec`: integers from 0 to 2^53 − 1.
- `occ` and `ord`: integers from 0 to 65,535, the block limit below.
- `quote`: at most 24 UTF-16 code units; `key`, when present, is not empty.
- Text `offset`: an integer from 0 to 65,535 UTF-16 code units; box `u` and `v`: from 0 to 1.
- Air `dx` and `dy`: strictly between −64 and 64 content em (the re-anchoring rule below); `vx` and `vy`: from −511 to 511 em/s (the speed cap). The codec refuses the same in both directions. The constants are `AIR_REANCHOR_LIMIT_EM` and `SPEED_CAP_EM_S` in `protocol`; picking the nearest block to re-anchor to needs the live layout, and arrives with its first producer, the ghost-run recorder (S12).

#### The normalization rules *are* the protocol

- **Scope:** only the article content area. The exact selector is defined per site and skin by the adapter.
- **Blocks come from content tags** (`p`, `h2`–`h6`, `li`, `figcaption`, table cells, `blockquote`, figures) and ignore wrapper elements. That way the old and new HTML engines produce the same block list.
- **Text cleanup:** Unicode NFC; collapse whitespace; trim.
- **Excluded:** citation markers like [12] (they shift whenever a reference is added), "[edit]" links, navigation boxes (the mobile site drops them), maintenance and metadata boxes, and anything collapsed by default.
- **Never use computed visibility or layout.** Use only the markup, so every client extracts the same text.
- **Offsets are counted in UTF-16 code units**, the unit JavaScript strings and DOM Ranges use.
- **The rules are versioned** (`normVersion`). Changing any rule means a new version plus migrating stored anchors.
- **One implementation** lives in the shared `protocol` package and runs in the extension, the browser version and the server, backed by golden tests on saved pages.

#### Normalization v1 (`normVersion` 5, frozen 2026-12-08)

**Freeze note.** Normalization v1 is `normVersion` 5, frozen for the English edition on 2026-12-08, at the F0 exit gate's condition (extension doc, Section 16: S5 and S11 pass, then the freeze). What it passed:
- **S5** (cross-engine): 50 articles captured in both HTML engines normalize to identical blocks and hashes, with reference lists compared as a set and two known engine differences listed (owner rulings, 2026-12-02); the golden cases match in both engines.
- **S11, layouts** (extension doc, ADR-020, decisions 3–5): text invariance across Vector 2022, legacy Vector and the mobile skin on six pages; the full matrix of 360 layouts, 200 anchors each, 100% on the three checks, within the closed list of exclusions; every formula on Pythagorean theorem (100 per layout).
- **S11, revisions** (ADR-020, decision 6): 50 consecutive revision pairs, nothing wrong at high confidence; right at high on 99.8% of anchors anywhere and 74.1% on blocks the edit touched (targets 99.8% and 73.7%).

From now on, any change to the output of `protocol/normalize` is a new version: an amendment to this ADR, a `normVersion` bump with regenerated goldens, and a migration for every stored anchor. A test pins `NORM_VERSION` at 5. Other editions (right-to-left first) are normalized only after they pass S5, S11 and the layout scan, in Season 1, and may need a v2.

The rules below are v1 (`normVersion` 5: version 2 added the fingerprint finalizer; version 3 drops citation backlinks, bare links' numbers and maintenance tags, makes a quote's paragraphs its text, and keys figures by the stored file, all found by S5 on captured pages; version 4 drops the table of contents and content marked `nomobile`, found by S11's captures by skin; version 5 makes each formula one character, the architect's ruling on week 4). Until the freeze they were a draft, versioned at every change to the output; version 5 is the one S5 and S11 passed.

- **Input:** a DOM-free tree of the content root (elements with tag, classes and attributes; text nodes). The extension's adapter builds it from the live page; tests and, later, the server build it from HTML. Only markup is read.
- **Dropped with everything inside:**
  - tags: `script`, `style`, `link`, `meta`, `noscript`, `template`
  - classes: `reference` (citation markers), `mw-editsection` ("[edit]"), `mw-cite-backlink` (a note's links back to its citations: "^ a b" in one engine, "↑ 1 2" in the other), `autonumber` (a bare link's number: "[1]" as text in one engine, drawn by CSS in the other), `Inline-Template` (maintenance tags such as "[citation needed]", which one engine follows a line break into), `navbox`, `vertical-navbox`, `ambox` (maintenance boxes), `metadata`, `mw-collapsed` and `collapsed` (collapsed by default), `toc` (the table of contents: inside the article on legacy Vector, in the sidebar on Vector 2022, absent on mobile), `nomobile` (the encyclopedia's mark for content the mobile skin removes, such as sidebars and timelines)
- **Block tags:** `p`; `h2`–`h6` (heading); `li`; `figcaption` and table `caption` (caption); `td` and `th` (cell); `blockquote` (quote); `figure`. Inside a `table` with the `infobox` class, each `tr` is one infobox-row block and its cells aren't blocks of their own; the infobox's `caption` (its title) is a caption block.
- **A block's text is its own text:** descendant text, minus dropped subtrees and minus nested blocks, which become blocks of their own in source order. A `p` directly inside a `blockquote` isn't a block of its own: a quote's paragraphs are its text (one engine wraps a quote's text in `<p>`, the other doesn't). Text outside every block isn't indexed.
- **Formulas:** a `math` element, wherever it is in a block, is one U+FFFC in the block's text; nothing inside it (tokens, TeX annotations) is text. It joins its neighbours like an inline element. Its span (the offset map) is the `math` element itself, marked as a formula.
- **Spacing:** inline elements (`a`, `b`, `i`, `span`, `sup` and the other phrasing tags) join their text directly. Every other element inside a block, `br` included, adds a space before and after, so engines that space tags differently still agree.
- **Cleanup:** Unicode NFC, then every run of whitespace (ECMAScript `\s`, which includes no-break spaces) becomes one space, then trim.
- **Empty blocks are dropped,** except figures, which stay as anchors for images.
- **Stable keys:** `heading:<text>`; `file:<name>` from the stored file an `img` in the figure shows (the path segment after the two hash directories of its `src`, as in `…/e/e9/Name.jpg/250px-Name.jpg`, or of `data-src` on an `img` or `span`: a lazy image's placeholder on the mobile skin, so the key is the same before and after it loads), else from the figure's first link to `File:` (either engine's link format); never from inside the `figcaption`, where an icon or link names another file; percent-decoded, underscores as spaces. The image comes first because the engines' links disagree: one links the stored file, the other the name as written, which can be a redirect or differ in case; `infobox:<label>` from a row's `th` with the `infobox-label` class, read as plain text (block markup inside a label never becomes a block of its own). A key that two or more blocks of one reading share is left off all of them: it names none of them, and an anchor saved on it could resolve to the wrong one.
- **Sections:** a heading closes every open heading at its level or deeper; a block's section path is the texts of the open headings, outermost first, and a heading belongs to its own section. Before the first heading, the path is empty.
- **BlockRef fields:**
  - `fp`: FNV-1a 64-bit over the block text's UTF-8 bytes (lone surrogates as U+FFFD), **then MurmurHash3's 64-bit finalizer (`fmix64`), keeping the low 53 bits**: `h ^= h >> 33; h *= 0xff51afd7ed558ccd; h ^= h >> 33; h *= 0xc4ceb9fe1a85ec53; h ^= h >> 33` (mod 2^64), then `h & (2^53 − 1)`. Ratified 2026-12-01; permanent once anchors are saved. Why the finalizer: in FNV, the low bits of the hash depend only on the low bits of the input bytes, so plain truncation keeps the weakest bits. Two texts that differ only in one byte's top bit always shared the low 7 bits of the old `fp` (20,000 of 20,000 random 40-byte pairs; ideal is about 156). Xor-folding the top 11 bits down helps but not enough (607). With the finalizer: 163, and a one-bit change in the input flips 26.5 of the 53 output bits on average. It runs once per block, not per byte, so its cost is negligible. It's simple to reproduce on the server in any language. It isn't collision-resistant against a deliberate attacker, and doesn't need to be: `occ`, `sec`, `ord` and `quote` back it up.
  - **Test vectors** in `packages/protocol/test/vectors/hash.json` (empty text, ASCII, accented Latin, Greek, CJK, Arabic, an emoji outside the Basic Multilingual Plane, a lone surrogate) pin the FNV-1a 64-bit value, the finalized value and `fp`, so a server in another language can prove it matches. Each vector also gives the exact input bytes, so a language that can't hold a lone surrogate can hash the bytes (`hash53Bytes` in `protocol`).
  - `sec`: the same hash over the section path joined with `" > "`.
  - `ord`: position within the section, the heading being 0.
  - `occ`: how many earlier blocks in the article have identical text.
  - `quote`: the first 24 UTF-16 code units, one fewer if the 24th would split a surrogate pair.
- **Golden tests:** each case pairs the same page in the old parser's markup and in Parsoid's markup; both must produce identical blocks and hashes, and match a golden file stamped with `normVersion`. Changed output without a bump fails CI.
- **Reference lists are compared as a set** (owner ruling, 2026-12-02): inside `ol.references` the engines can list the same notes in another order, because they number citations inside templates (an infobox) differently. There, every block must still match in every field but `ord` (a backup clue); anchors resolve by `fp` + `occ`. Everywhere else the order is exact.
- **Known engine differences** (owner ruling, 2026-12-02): where the engines show different content and normalization can't agree without reading markup it otherwise ignores, the block is listed in the cross-engine test by page and its text in each engine, and must still occur there. Anchors on those blocks don't carry across engines. From S5's 50 pairs, two notes: on Water, a note nothing cites (its citation is in an infobox part Parsoid doesn't render); on Python (programming language), a footnote starting with "* " (text in the old parser, a bulleted list in Parsoid).

**Formulas (the architect's ruling on week 4, built with `normVersion` 5 in week 5):** each `math` element normalizes to one U+FFFC (OBJECT REPLACEMENT CHARACTER) in its block's text, whatever it holds; offsets inside a formula aren't addressable: a point inside one gives the anchor of that one character, whose box is the whole formula. A formula displayed alone (in a `dd`, outside any block) carries no anchor, as before. Golden case `formula` (both engines).

**Scope of the freeze:** normalization v1 covers the English edition (Season 0 is English only: week 4 rulings, 1). Right-to-left editions come in Season 1, after S5, S11 and the layout scan pass on Hebrew and Arabic pages. *As built (M1 P5, ADR-024 decision 7): every edition plays; the freeze still covers English only, so anchors on other editions resolve at most medium until each has goldens.*

**Known gaps in the draft, for S5 and S11 to settle:** definition-list text (`dd`, `dt`, the common indented lines) isn't a block; infobox images have no block of their own; `File:` is matched only by its English name.

**Offset map (built in slice 2):** `normalize(root, { spans: true })` also returns, per block, one span per text node: the node's reference and, for each of its UTF-16 code units, the normalized offset it lands on (collapsed whitespace maps to the space it collapsed into; trimmed characters to the nearest kept one). Spans are extra output beside the block, not part of its text or `BlockRef`, so they need no `normVersion` bump; the golden files don't include them. A block gets no spans when NFC changes its text, since then offsets can't be mapped one to one; the extension falls back to a top-edge platform for such a block. Ratified on the F0 week 2 report (2026-12-02), with round-trip invariants tested on generated trees and on every block of every fixture (`spanViolations` in `protocol`): one entry per UTF-16 unit plus the end; never decreasing; every visible character maps to itself; whitespace maps to its collapsed space or a trimmed edge; every non-space character of the block text is hit exactly once.

**Positions (week 2 ruling 2):** block numbers are local to one reading of the page and shift when the text is read again. Every stored or sent position resolves by `fp` + `occ` (and the backup ladder below), never by block number; the schemas and the game's guards refuse a block number in a position.

#### Resolving an anchor to my screen (the backup ladder)

| Step | Match | Confidence |
|---|---|---|
| 1 | Stable name (file name, infobox label, heading ID) | High |
| 2 | Exact text hash + copy number | High |
| 3 | Same section and position, with similar text | Medium |
| 4 | Fuzzy search for the quote: first the section, then the whole page (the approach annotation tools use to re-find highlights) | Medium–Low |
| 5 | Section heading only | Low |
| 6 | Top of the page | Lost |

Once a block is found, the character position becomes a DOM Range, and its on-screen rectangle gives local pixels. **Low-confidence objects render glitchy and translucent ("drifting"),** which fits the dead-internet lore.

**From pixels back to an anchor** is cheap. Every platform collider was built from one line of one block, so it already knows which characters it covers.

#### On the network

- **The server builds the canonical block table itself.** It fetches the article for a given revision from Wikipedia's API and runs the same normalization code. The table maps short numeric IDs to text hashes, in source order. **Clients never supply the table.** If a client could upload it, a cheater could fake block distances and defeat the server's range checks (ADR-003).
- **Each room has a current revision:** the newest one the server has a table for. Clients that loaded a different revision build their own local table and match it to the room's table by hash. Blocks that exist only on their side fall back through the ladder above. **Matching happens once per page load and is cached.**
- **Each live update** carries about 5 bytes of payload, before message framing: block ID (16 bits), character position (16 bits), and a flags byte for ground/air and facing. The limits this implies are 65,535 blocks per article and 65,535 UTF-16 units per block, both far beyond real articles. The protocol must reject anything over them.
- **Byte layout** (`protocol/update-codec`; big-endian):

  | Field | Size | Present |
  |---|---|---|
  | Block ID | u16 | Always |
  | Character offset (text anchor), or u × 65,535 (box anchor) | u16 | Always |
  | Flags: bit 0 air, bit 1 facing left (ground only), bit 2 box anchor; bits 3–7 must be 0 | u8 | Always |
  | v × 65,535 | u16 | Box anchors |
  | dx, dy in 1/256 em (±128 em); vx, vy in 1/64 em/s (±512 em/s) | 4 × i16 | Air |

  A ground update is 5 bytes (7 on a box anchor); an air update is 13 bytes (15 on a box anchor). The encoder rejects values the fields can't hold, the decoder rejects any other length or set reserved bits, and positions arrive quantized to those steps. **Ratified 2026-12-01**, with two rules:
  - **Re-anchoring in the air:** the sender picks the nearest block as the air reference on every update, and must switch before |dx| or |dy| reaches 64 em, half the field's range. A long fall (an infinite-scroll drop) therefore never overflows; if it would anyway, the encoder refuses rather than wrapping.
  - **Speed cap:** the simulation clamps velocity below ±512 em/s, so velocities always fit.

#### Remote players: replicate intent, not the exact path

| Action | Sent | Drawn on the viewer's screen |
|---|---|---|
| Walking | Positions along the text | They walk along the viewer's own lines of text, with a small hop at the viewer's line breaks |
| Jumping | Takeoff spot, landing spot, duration | An arc that fits the viewer's layout |
| Throwing | See ADR-002 | A path drawn from keyframes |

Positions arrive about 10–15 times a second. Each one is converted to local pixels and smoothed. The buffer should hold about **two update intervals** (roughly 130–200 ms at 15–10 updates per second), so a single late packet doesn't cause a stutter.

#### What the server gets: distance through the article

The server never knows pixels, but it does know **block order and the distance between blocks**. That is enough for:
- **Interest management:** only send a player updates about others within K blocks, or in the same section.
- **Plausibility checks:** a maximum number of blocks per second, unless a portal event happened.
- **Splitting crowded rooms:** first by section, then into separate copies of the room.

**Distance metric:** the difference between two blocks' indexes in the server's canonical table (source order), so the same block = 0. Figures and infoboxes simply take the index of their position in the source. The metric is defined once in the `protocol` package and computed by the server. Clients display it but never decide it.

#### Saved objects when the article is edited

- **Saved anchors** (signs, dropped items, Citadel doors) store every clue above, plus about 16 characters on either side of the spot, the revision, and `normVersion`. *As built (M1 PR G): in an item's `source`, with `copies` on its `BlockRef` (extension doc, ADR-020 consequences).*
- **Migration job:** the server watches Wikipedia's public recent-changes feed for pages that hold saved objects. On a new revision it re-anchors everything once, centrally, so every player sees the same result.
- **Vandalism guard:** never migrate on a single revision. Wait until the edit has stuck (not reverted within a set window). If a page is blanked, objects show as ghosts until it's reverted.
- **Dislodged objects:** objects that can't be re-anchored drop to the nearest surviving block, which plays as a "page quake."

**Deep links come for free.** An anchor can open the exact spot. Without the extension, browsers' built-in text fragment links (`#:~:text=`) open Wikipedia at that sentence.

### Options considered

| Option | Complexity | Different screens | Edits | HTML engine change | Verdict |
|---|---|---|---|---|---|
| Raw pixels | Low | ✗ | ✗ | ✗ | Single-player only |
| Fractions of page height | Low | ✗ (text rewraps) | ✗ | ✗ | Reject |
| Page structure (CSS/XPath) | Low | Partly | Partly | ✗ | Reject |
| **Anchors based on meaning** | Medium–High | ✓ | Mostly (fuzzy) | ✓ (text-based) | **Choose** |
| Force identical layout | Medium | ✓ | n/a | n/a | Built spaces and the browser version only |

### Trade-off analysis

Anchors based on meaning cost more upfront: a strict normalization package, a resolver, and test harnesses. In exchange, they are the only option that survives every source of variation. The other options are cheaper only until the second player joins or the first edit lands.

### Consequences

- **Easier:** multiplayer across any layout; objects surviving edits; server-side checks and room splitting; deep links; replays.
- **Harder:** normalization must be byte-identical everywhere; remote movement is reconstructed, not exact; precise PvP on pages is impossible (see ADR-003).
- **Revisit:** when English Wikipedia completes the switch to the new HTML engine (expect only block-detection tweaks), and when expanding beyond Wikipedia.

### Action items

1. [ ] Build `protocol/normalize`, shared by the extension, the browser version and the server, with golden tests on saved pages.
2. [x] Build the resolver with the confidence ladder. *(All six steps: `protocol/resolve.ts`, extension doc ADR-020, decision 2; steps 3–5 built in week 5.)*
3. [x] **Layout test:** render saved pages at widths from 360 to 2560 px, at every text size, in every skin, desktop and mobile. A random anchor resolved in one layout must land on the same character in every other.
4. [x] **Revision test:** pull pairs of consecutive revisions from article histories, measure the rate of high-confidence re-anchoring, and set a target. *(Week 5, extension doc ADR-020, decision 6: 50 article histories; nothing wrong at high confidence; targets 99.8% right at high for anchors anywhere, 73.7% for anchors on blocks the edit touched.)*
5. [x] **Cross-engine test:** for the same revision, normalize both the old-engine HTML and the new-engine (Parsoid) HTML, and require identical block lists and hashes. The whole design assumes this holds, and it is not yet proven.
6. [ ] Freeze normalization v1 and add `normVersion` to saved anchors. *(Frozen at `normVersion` 5 on 2026-12-08; see the freeze note. `normVersion`, the revision and the context around the spot go into the saved item's `source` with slice 4, where items are first saved, so slice 3's item code isn't broken mid-flight.)*
7. [ ] Store landing spots in this format **even in single-player**, so multiplayer later needs no rewrite.
8. [ ] Build the server-side block-table service (fetch revision → normalize → cache by page ID and revision).

*Items 3 and 4 are now scheduled as spike S11, and item 5 as spike S5, in the Foundations phase (extension doc v0.4, Sections 14 and 16).*

---

## ADR-002: Moving shared objects

**Status:** Proposed · **Date:** 2026-11-30 · **Deciders:** Project owner, lead engineer

### Context

A player grabs a page element (a heading, an image, a word, or after M3 any element lifted as a labeled crate; see ADR-010 in the extension doc) and carries or throws it to some point X. Every player in the room must agree on where it ends up, even though each layout differs. Late joiners must see the current state, and the outcome must survive the thrower disconnecting mid-throw.

### Decision

**The owner runs the physics. Everyone else replays the outcome.** The server arbitrates ownership and stores state. It never runs physics, because it has no geometry.

#### Encoding "point X"

```ts
type Rest =
  | { on: Anchor }                                         // resting on text or an element
  | { onObject: ObjectId; dx: number; dy: number }         // on another moved object (em)
  | { margin: "left" | "right"; near: BlockRef; dy: number }; // empty space beside a block
```

- **`ObjectId`** is an opaque token of 1 to 64 letters, digits, `:`, `_` or `-`, minted by whoever mints objects (the local authority in the MVP, the room server later). IDs the game mints for its local room start with `l:` (`l:p1`), a prefix a room server never mints, so the two never collide (week 6, answer 7). It's never built from page text, so it can appear in command logs and crash reports. Ratified 2026-12-01.
- **Piles anchor to objects, not to the page**, so stacks stay intact in every layout.
- **Margins exist on wide screens but not narrow ones.** On narrow screens, margin objects dock against the edge of the text column.

#### The path: keyframes, not every frame

- **At throw time,** the owner fast-forwards its own physics a few seconds and extracts the keyframes: launch, each bounce, landing. **Each keyframe is an anchor.**
- **Viewers draw arcs between keyframes using the owner's timing.** The object bounces off the same *word* in every layout; only its speed varies slightly.
- **The predicted landing travels with the throw message.** Viewers can start drawing immediately, and if the owner disconnects, the server uses the prediction as final.
- **If the owner's physics diverges mid-flight** (something knocked the object), the owner sends `correct` with a new path.
- **Carrying** (the object following the wizard) sends air positions about 15 times a second, which viewers smooth.

#### Object state machine

```
 home ──grab──▶ held (owner) ──throw──▶ flying (owner) ──settle──▶ resting
   ▲                                                                 │
   └──────── page heals (timer) / restore ◀──────────────────────────┘
                                     resting ──grab──▶ held (new owner)
```

#### Rules

- **Contested grabs:** the server picks whoever was first. The loser sees a tug-of-war animation as it slips away.
- **Ownership numbers** increase on every grab, so stale messages are dropped.
- **Whoever disturbs it owns the consequences.** Pulling the base of a pile makes you the owner of the falling pieces.
- **Remote-owned objects can't be pushed locally.** They can push your objects, but your objects can't push them.
- **Hits on players:** for PvE and objects, the thrower decides. **In PvP, player damage follows ADR-003** (the server referees). On the target's screen, the last stretch of the path bends toward the wizard's current position.
- **The page heals:** displaced elements float home after a timer. This fits the lore (the Library repairs itself the way Wikipedia editors revert vandalism) and limits griefing.

#### When a player's page differs

- **Drawing the object:** always from the snapshot it carries (normalized text, type, image file name), styled with *my* page's sampled font and colors, so it matches my theme and text size. That works whether or not the element exists on my page (extension doc v0.2, ADR-008).
- **The element also exists on my page:** cover its spot with the "missing" placeholder while it's displaced.
- **The landing spot is missing:** use the ADR-001 ladder and render it low-confidence.
- **People reading without the game** never see anything. Players get a local "restore my view."

#### Messages

```
grab.request  { obj, t }
grab.granted  { obj, owner, ownership# }
carry         { obj, ownership#, pos: air position }                // ~15 times/s
throw         { obj, ownership#, from, launch velocity (em/s),
                keyframes: [{ at: Anchor, t, kind: "bounce" | "hit" }],
                rest: Rest, flight time }
correct       { obj, ownership#, keyframes, rest }
settle        { obj, ownership#, rest }                             // authoritative
heal          { obj }
```

In `protocol/room`, `ownership#` is `ownership`, the launch velocity is `launch: { vx, vy }`, keyframe times are ms after launch, and the flight time is `flightMs`. A refused grab needs no message of its own: the authority replies `{ ok: false, error: "locked" }` (ADR-011). **Healing also raises the ownership number,** so a late `settle` from before the heal is dropped.

**Room snapshot** for late joiners: a list of displaced objects with their state and resting spot.

### Options considered

| Option | Verdict |
|---|---|
| Every client runs the same physics from the same starting point | ✗ Layouts differ, so the object lands in different places |
| Stream the object's position every frame | Fine for carrying; for fast throws it uses more bandwidth and jitters as anchors flip between blocks |
| **Owner simulates; predicted keyframe path + authoritative settle** | ✓ Consistent results, survives disconnects, small messages |
| Server simulates | ✗ The server has no geometry |

### Trade-off analysis

Letting the owner decide gives up exact visual agreement (bounces differ slightly between screens) in exchange for one authoritative outcome, small messages and resilience to disconnects. The trust cost is acceptable: moving page elements has no effect on the economy, and anything that does (damage in PvP) is refereed separately under ADR-003. The server still rejects implausible throws, such as an object that didn't belong to the sender or a landing spot too many blocks away.

### Consequences

- **Easier:** consistent results; late joiners; replays (a throw message *is* a replay).
- **Harder:** viewers see a reconstruction, so bounces aren't identical between screens.
- **Revisit:** inside built spaces (ADR-003), use normal multiplayer physics with shared geometry.

### Action items

1. [ ] Implement the object state machine and ownership numbers in the shared engine.
2. [ ] Implement owner fast-forward and keyframe extraction.
3. [ ] Implement arc drawing for viewers between resolved keyframes.
4. [ ] Implement the room snapshot and the healing timer (length to be decided).

---

## ADR-003: PvP combat

**Status:** Proposed · **Date:** 2026-11-30 · **Deciders:** Project owner, lead engineer, game designer

### Context

On regular pages, two players aren't in the same space. A wide desktop window and a narrow window (or a phone in the browser version) give different answers to every question precise PvP depends on:

| Question | Wide layout | Narrow layout |
|---|---|---|
| Is B in range? | Yes | Maybe not |
| Is the image between us as cover? | Yes | It isn't even nearby |
| Did the knockback push B off the ledge? | Yes | B's line is longer, so B is still standing |
| Did B dodge in time? | The projectile came from the left | It came from above, with a different distance and timing |

Network lag makes it worse. Physics-based PvP on pages cannot be fair.

### Decision

**Two combat modes.**

#### 1. Skirmish (on pages): rules-based, refereed by the server

Every player agrees on **which block** each player is in, **how far apart** those blocks are, **the time** (server clock), and **game state** (health, cooldowns, shields). Combat is built only from those:

- **Range in blocks.** For example, Bolt reaches 4 blocks. The interface highlights targets in range, because on-screen distance can mislead.
- **Lock-on targeting.** Pick a target, not a pixel. Aimbots become pointless.
- **Telegraphed attacks.** Strong attacks have a visible wind-up, so defenders can shield, counter or dash. For the window to be fair, **wind-up must be longer than the defender's round-trip time plus human reaction time** (about 0.25 s). A starting value of about 0.5 s leaves room for round trips up to roughly 200 ms. Players on slower connections are at a disadvantage, so show each player's latency, tune wind-ups with real data, and route players to nearby servers. Instant attacks exist but do less damage. Click-to-target MMOs use the same model.
- **Terrain by meaning.** Both screens agree on *what* each player is standing on or touching:

  | Standing on / touching | Effect |
  |---|---|
  | A heading | High ground: more range |
  | A table | Cover: blocks attacks from outside the table |
  | The infobox | Armor |
  | Touching a link | Escape: dash through to the linked article. Touch, not standing, so it works with every platform-density preset |
  | An image | Reflect: bounce one projectile back |

- **Movement and knockback in blocks.** A dash moves 2 blocks; a knockback pushes the target 3 blocks down.
- **The spectacle is local.** Every screen plays the full show in its own layout. Throwing a heading at a player is a fancier attack command that homes in on its target.

**The server referees.** Combat rules need only blocks, time and state, all of which the server has:

*(Example timings; real values depend on latency and tuning.)*

```
A: "cast Bolt at B"  (t=0)
   └─▶ Server: checks range (A on block 12, B on block 15: 3 ≤ 4 ✓), cooldown ✓
       schedules impact for t=600 ms and tells A, B and spectators
B: sees the warning glow at ~80 ms, presses Shield at 350 ms
   └─▶ Server: shield will be up at impact ✓
t=600 ms: Server decides "blocked" and tells everyone
Each screen: plays the clash animation in its own layout
```

- **Your own actions** animate instantly (prediction) and are confirmed a moment later.
- **Damage and cooldown hacks are eliminated:** the server computes both.
- **Position and range cheating is limited, not eliminated.** Movement is reported by the client (trust tiers, Section 2), so a cheater can lie about which block they're in. The server limits this by enforcing a maximum movement speed in blocks per second, requiring continuous paths (no jumping between blocks without a portal event), and validating terrain claims against the block's type in its own table. Treat persistent near-limit movement as a cheat signal.
- **Bots with perfect reactions:** flag accounts whose reaction times are inhumanly consistent.

#### 2. Arena (built spaces): precise action PvP

Players step through a bubble portal into a space with **fixed geometry that's identical for everyone**, possibly the 8-bit plane where Pixel is huge. The standard multiplayer model works there:
- the server runs the physics
- each player's own movement is predicted instantly on their screen
- the server checks hits against where everyone was at the moment of the shot (lag compensation)

Ranked play and tournaments happen only in arenas. Matchmaking separates players by input type (mouse and keyboard vs. touch) for ranked play.

| | Skirmish (pages) | Arena (built space) |
|---|---|---|
| Feel | Tactical: positioning, timing, terrain | Action: aim, dodge, physics |
| Geometry | Different per screen; meaning is shared | Identical for everyone |
| Referee | Server runs the rules | Server runs the physics |
| Use for | Ambushes, territory, faction fights | Duels, ranked, tournaments |

### Options considered

| Option | Verdict |
|---|---|
| Physics combat on pages, attacker decides hits | ✗ Unfair; endless disputes |
| Physics combat on pages, defender decides hits | ✗ Defenders can cheat by never acknowledging hits |
| **Rules-based combat on pages, server referees** | ✓ Fair on every screen; hard to cheat |
| **Precise physics PvP in fixed arenas only** | ✓ Real action combat where geometry is shared |

### Trade-off analysis

Skirmishes give up aim-and-dodge skill on pages in exchange for fairness across any layout and server-side refereeing. That trade suits the audience (non-coders, touchscreens, mixed devices). Players who want action PvP get it in arenas, at the cost of building and balancing a second combat mode and running physics on the server. Planck.js runs in Node, so the same engine can serve both.

### Consequences

- **Easier:** fairness; cheat resistance; spectators; replays.
- **Harder:** two combat modes to design and balance; skirmishes need clear interface cues so players trust "in range" over what their eyes say.
- **Biggest unknown:** whether block-based skirmishes *feel* good.

### Action items

1. [ ] **Feel prototype:** two browsers side by side at different widths with a mocked server, running range, lock-on, wind-ups, terrain and dash. Answer "is it fun?" before building anything else here. *(It can reuse the remote-wizard renderer built in spike S12.)*
2. [ ] Define the first spell set with wind-ups, ranges and cooldowns (data, not code).
3. [ ] Design the in-range and wind-up visual language.
4. [ ] Scope the first arena (geometry, physics, netcode) for after the MVP.

---

## ADR-004: Clients and cross-play

**Status:** Proposed · **Date:** 2026-11-30 · **Deciders:** Project owner, lead engineer

### Context

- **Chrome on Android phones does not officially support extensions** (as of November 2026). Google is testing extensions in special "Desktop Android" builds aimed at large screens, but not in the regular phone app.
- **Firefox and Edge on Android support extensions.**
- **Safari web extensions (Mac, iPhone, iPad) ship inside an app** distributed through the App Store, and Apple's review applies.
- **School-managed Chromebooks** can block extension installs through admin policy.
- **Assumption, to confirm with channel analytics:** the TikTok and Instagram audience is mostly on phones. Tapping a link in those apps doesn't lead to installing a desktop extension.
- **The layout problem exists anyway.** It shows up even among desktop extension players (window size, zoom, settings, revision, HTML engine), so ADR-001 to ADR-003 hold regardless.

### Decision

**One engine, three shells, mixed rooms.**

| Player | Shell | Plays on |
|---|---|---|
| Desktop Chrome, Edge, Firefox | Extension | Real Wikipedia |
| Mac, iPhone, iPad (Safari) | Safari app (later) | Real Wikipedia |
| Android Firefox / Edge | Extension port | Real Wikipedia |
| Android Chrome (most Android users), locked-down Chromebooks, TikTok/Reels viewers | Browser version on our site | Articles loaded from Wikipedia's API (text under CC BY-SA, with attribution; images checked individually, see below) |

**Rooms are keyed by language + page ID,** so every shell joins the same room:

```
Room: en / page <id> ("Toaster")      ← illustrative; real IDs come from the API
 ├─ A: desktop extension, on real Wikipedia
 ├─ B: phone, browser version (article from Wikipedia's API)
 └─ C: iPad, Safari extension
```

- All clients extract the same blocks with the same normalization, so they share the same block IDs and combat rules. The server doesn't care which shell is connecting.
- **API vs. reading-page HTML:** the API serves the new engine's output, while extension players see whatever their reading page uses. Text-based block matching is *designed* to handle the difference; the cross-engine test in ADR-001 must prove it.
- **Images in the browser version:** article text is licensed CC BY-SA, but **every image has its own license**. English Wikipedia also uses non-free ("fair use") images, and its reuse policy warns that what is fair use for Wikipedia may not be fair use for another purpose. The browser version must check each file's license and show non-free images only as links or placeholders.
- **API usage at scale:** follow Wikimedia's API etiquette (identify the client, respect rate limits) and cache article fetches on our side rather than having every player hit Wikipedia directly. ADR-014 sets the budget.
- **Revision differences:** the browser version loads the newest revision, while an extension player may have an older copy open. The ADR-001 backup ladder handles this.

**Fairness across devices:**
- Skirmishes are touch-friendly by design (tap to target, tap a spell, timing windows), so phones and desktops fight fairly.
- Arena ranked play matches players by input type; mixed input only in casual modes.
- Phones get fewer physics objects and simpler effects. Outcomes are unaffected, because the server decides them.

**Sequencing:**
1. Shared engine (no browser dependencies).
2. **Desktop extension first:** "it's the real Wikipedia" is the magic moment, and it makes the clips that sell the idea.
3. **Browser version soon after:** it's the shell social-media viewers can actually use, so it drives growth. It also ships updates without store review.
4. **Safari app later:** it needs Xcode, an App Store listing, and Apple's rules, including those on in-app purchases.

### Options considered

| Option | Verdict |
|---|---|
| Extension only | ✗ Shuts out most phone users and the social-media audience |
| Separate mobile game | ✗ Two codebases; the player base splits in two |
| **One engine, three shells, mixed rooms** | ✓ One player base; already supported by the position format |

### Trade-off analysis

Three shells mean three release pipelines and three sets of platform rules. That is real overhead, but the alternatives either shut out the audience the channel produces (extension only) or split the player base and double the code (a separate mobile game). Keeping the shells thin, with all logic in the shared engine, keeps the per-shell cost to packaging, input and platform shims.

### Consequences

- **Easier:** a single player base; mobile reach; fast updates through the browser version; TikTok-to-play in one tap.
- **Harder:** three release pipelines (Chrome Web Store, our website, App Store); input fairness in arenas; legal and branding care for the browser version (trademarks, CC BY-SA attribution).
- **Revisit:** if Google ships extensions in regular Chrome for Android, the extension reaches phones directly.

### Action items

1. [ ] Keep the engine free of browser dependencies (enforced by import rules).
2. [ ] Design rooms for mixed shells from day one.
3. [ ] Prototype touch controls for skirmishes.
4. [ ] Get legal and branding review for the browser version before launch.
5. [ ] Build image license filtering (free licenses shown; non-free shown as links or placeholders).
6. [ ] Put an article cache on our side for API fetches.

---

## ADR-011: Who owns game state, and what Season 0 progress becomes

**Status:** Owner decision accepted (Season 0 carries over as badges only, 2026-12-01); the rest accepted by the architect on the F0 exit review (2026-12-08) · **Date:** 2026-12-01 · **Deciders:** Project owner, lead engineer

### Context

- **Principle 4 puts inventory, the economy, Citadels and familiars on the server only.** The single-player MVP has no server: its inventory lives in `chrome.storage.local` (extension doc, Section 7), and anyone can edit that storage.
- **Adding multiplayer to a game built as single-player is a classic rewrite.** Code that assumes an action succeeds instantly (a `pickUp()` that changes state directly) breaks once a server must confirm it after a round trip.
- **Testers will build up items.** If those carried into the server economy, the economy would start from data nobody can verify.

### Decision

1. **Single-player runs against a local authority.** Every change to state that will later be shared or saved goes through an `Authority` interface as request → confirm (or reject), using the message shapes of ADR-002 and the extension doc's Section 8. In the MVP:
   - the service worker is the authority for saved data (it already is, ADR-006);
   - an in-page module is the authority for room state (grab, settle, heal).

   Later, a `RemoteAuthority` replaces them for shared state. The gameplay code doesn't change.
   **The interface, as built in `protocol/authority`:**
   - `RoomAuthority`: `grab`, `throw`, `settle` and `heal`. `SaveAuthority`: `getInventory`, `addItem`, `removeItem` and `setHeld`, each with `expectedRev`.
   - Every method is async, even locally, and every reply has the service worker's shape (extension doc, Section 8): `{ ok: true, data }`, or `{ ok: false, error }` with `stale` (old ownership number, or not the owner), `locked` (someone else holds it), `invalid` (fails validation) or `internal`. Gameplay code handles pending and rejected states one way for both.
   - `LocalRoomAuthority` keeps ADR-002's state machine, validates every message as a server would, and decides requests in arrival order. Its `as(player)` handle acts for one player, so bots can contest grabs in single-player too.
   - The `SaveAuthority` for Season 0 is the service worker's Store, reached through messages.
2. **Fake latency in dev and test builds.** The local authority can delay and jitter its replies (0, 100 or 250 ms). The end-to-end suite runs at 250 ms in CI, so code that assumes instant success fails early. `withLatency` wraps any authority, a plain object or a class instance: half the delay (plus optional jitter from a seeded generator) before the request is decided, half after. The delay function is passed in, because `protocol` has no clocks.
3. **Every piece of state has one owner tier:**

   | State | MVP owner | Multiplayer owner | Kind |
   |---|---|---|---|
   | Camera, hints, particles, HUD | Local | Local | Never shared |
   | Own wizard position | Local simulation | Own client, predicted; others interpolate (ADR-001) | Owner-simulated |
   | Prop while carried or flying | Local simulation | Holder (ADR-002) | Owner-simulated |
   | Prop at rest, healing timer | Local authority (in page) | Room server (ADR-002) | Authority-settled |
   | PvP health, cooldowns | n/a | Server referee (ADR-003) | Authority-decided |
   | PvE damage against bots | Local simulation | Owner client (see Appendix C, bots in shared rooms) | Owner-simulated |
   | Inventory, quest progress | Local authority (service worker) | Account service | Authority-owned |
   | Currency, faction resources, Citadels, familiars | None in the MVP | Server | Authority-owned |
   | Badges, purchases (entitlements) | None in the MVP | Account service (ADR-015) | Authority-owned |
   | Page actions (opened sections) | Local | Local; never shared (extension doc, ADR-010) | Never shared |
   | Settings | `storage.sync` | `storage.sync` | Never shared |

4. **Season 0 progress becomes badges only (owner decision).** Local saves never become economy items. When accounts arrive, Season 0 players get cosmetic badges.
   - **Eligibility comes from the tester roster held on our side** (the email used for the tester invite), not from local save data, which anyone can edit.
   - From M2, saved items carry `origin: "local"` and `season: "s0"`.
   - The roster holds email only, is collected with a privacy notice, and is deleted once badges are granted.
5. **Familiars and other hard-earned rewards wait for the server.** The MVP grants none. Anything that must be earned is earned against server-held state.

### Options considered

| Option | Verdict |
|---|---|
| Build single-player directly on local state; add networking later | ✗ The usual multiplayer rewrite: assumptions of instant success everywhere |
| **Local authority with the server's request→confirm shape; fake latency in CI** | ✓ Small cost now; multiplayer swaps the authority, not the gameplay code |
| Run a real server from day one | ✗ Out of MVP scope; spends money before the game is proven fun |

| Season 0 carry-over | Verdict |
|---|---|
| Wipe progress with nothing in return | ✗ Punishes the first players |
| **Badges only (owner decision)** | ✓ Rewards testers; keeps the economy clean |
| Import local items into the server economy | ✗ Local saves can be edited; the economy would start from unverifiable data |

### Trade-off analysis

The local authority adds a layer and asynchronous code paths to a game that could, today, change state directly. That's a few days of work and some extra complexity in M1–M2. In exchange, multiplayer replaces one module instead of rewriting gameplay, and latency bugs show up in CI instead of at launch. Minecraft made the same move in 2012, running single-player on an internal server so the two modes stopped drifting apart. Badges-only gives up continuity for testers' items in exchange for an economy that starts clean.

### Consequences

- **Easier:** adding multiplayer; testing under latency; keeping the economy trustworthy.
- **Harder:** gameplay code must handle "pending" and "rejected" states, even offline.
- **Communication:** the tester invite and the game's save screen must say plainly that only badges carry over.
- **Revisit:** if latency injection makes single-player feel worse in dev builds, keep it in CI only.

### Action items

1. [ ] Define the `Authority` interface in `protocol` (requests, confirms, rejects).
2. [ ] Implement `LocalAuthority` (service worker for saved data; in-page module for room state) with latency injection.
3. [ ] Add the 250 ms end-to-end run to CI (extension doc, Section 11.1).
4. [ ] Add `origin` and `season` to the saved `Item` (extension doc, Section 7.1).
5. [ ] Set up the tester roster (email only, privacy notice, deletion after badges are granted).
6. [ ] Write the "only badges carry over" notice for the tester invite and the save screen.

**As built, `release` (group `physical-web`, PR #203):** the room `Authority` gains one request, `release({ obj, ownership })`. A grant can outlive the local view that asked for it (the prop was reconciled away, its source changed while the request was in flight, the game is ending); the game then hands the object back instead of leaving it held forever. Only the owner can release; the room sends the object `home` and raises its `ownership`, and a repeat of the same release (its acknowledgment lost) confirms again without a second change. Any other `ownership` is `stale`. The game retries once and counts failures in its debug status. It's room state only: no saved format, no `Item` field and no service-worker message changes, and a grab still waits for its confirm (`protocol/test/authority.test.ts`, `extension/test/props.test.ts`, `e2e/latency.spec.ts` at 250 ms).

---

## ADR-012: How players meet: meeting places, events, echoes and haunts

**Status:** Accepted as direction by the architect on the F0 exit review (2026-12-08); details before multiplayer · **Date:** 2026-12-01 · **Deciders:** Project owner, lead engineer, game designer

### Context

"Players must meet" is the point of the game. ADR-001 keys rooms by article, and English Wikipedia passed 7 million articles in May 2025.

**A rough model.** Assume players spread over articles the way readers do: a Zipf-like popularity curve (the n-th most popular article gets a share proportional to 1/n) over about 7.2 million articles. The chance that a player has at least one other player on the same article at a given moment is then about:

| Players online | Chance that someone else is on your article |
|---|---|
| 100 | ~18% |
| 1,000 | ~32% |
| 10,000 | ~46% |
| 100,000 | ~60% |

Each 10× growth adds only about 14 points: the gain per 10× is ln 10 / H ≈ 0.14, where H ≈ 16.4 is the harmonic sum over all articles. And "on the same article" isn't "near each other": on a long article, players can be sections apart. Real players follow quests rather than reading habits, and that is the lever: the game decides where players are.

Three other problems point the same way:
- **Privacy (risk 7).** Joining a room tells our server, and other players, which article someone is reading. Hashing page IDs doesn't hide them: there are only about 7 million, so a lookup table reverses any hash.
- **Cost.** Real-time rooms are the expensive part of the backend. Static files from a CDN are cheap.
- **Wikimedia load.** Every room needs a block table built by the server (ADR-001) from Wikimedia's APIs, which enforce rate limits since 2026 (ADR-014).

### Decision

**Players meet on purpose. Presence comes in four layers, each clearly labeled:**

| Layer | What it is | Where | How it travels |
|---|---|---|---|
| **Live** | Real players in real time, with chat (ADR-013) | Meeting places, events, Citadels, beacons, parties of friends | Real-time room |
| **Echoes** | Recorded runs of real players, replayed on the same article | Any article | Static bucket files from a CDN |
| **Haunts** | Bots and scripted presences: the dead internet | Haunted pages | Local, from content data |
| **Traces** | Persistent objects players build or leave (signs, packages, Citadel doors) | Meeting places and Citadel sites only | Saved with ADR-001 anchors; migrated on edits |

1. **Meeting places.** A short, rotating list chosen by the game: today's featured article, quest hubs, Citadel sites, event pages. The list is remote declarative data (principle 5). **Size the list to the player count:** aim for at least about 5 live players per open meeting place. At launch, with tens to hundreds of players online, that means one to three places at a time.
2. **Events.** Scheduled raids, races and deliveries concentrate players in time as well as space.
3. **Presence elsewhere is off by default.** On any other article a player is solo, with echoes and haunts, and no network traffic reveals what they read. A player can light a **beacon** to open a live room on their current article (opt-in; visible to friends or to everyone).
4. **Echoes.**
   - A run is recorded in the exact format multiplayer sends (ADR-001 positions, ADR-002 keyframes). Spike S12 builds this in single-player first.
   - Sharing your runs is opt-in.
   - Echoes are served in **buckets**: each file holds the echoes for all articles whose page ID hashes into the same bucket (about 1,000 articles per bucket), so the CDN learns only the bucket, not the article.
   - Echoes expire after a set time, so they never need migrating. On a newer revision they resolve through the ADR-001 ladder and render "drifting".
5. **Haunts are always labeled.** Bots never pose as players. They are lore (the dead internet), drawn and named differently from live wizards and echoes.
6. **Rooms open where people gather.** Room IDs are `lang:pageId:copy`, and a crowded meeting place opens copies (risk 6). Block tables are needed only for meeting places, Citadel sites and beacons, which bounds the load on Wikimedia.
7. **Going where people are.** The HUD shows where live players are right now (meeting places, and friends who allow it) and offers a portal there.

### Options considered

| Option | Density | Privacy | Cost | Verdict |
|---|---|---|---|---|
| A live room on every article (what ADR-001 alone implies) | Low: most players alone | Poor: every page view reveals reading | High | ✗ |
| Matchmade copies of arbitrary pages | Medium | Poor | Medium | ✗ Loses "this is the real page I'm on" |
| **Meeting places + events + echoes + labeled haunts; beacons opt-in** | High where it matters | Good: presence only where the game sends players | Low | **✓** |
| Bots posing as players to fill rooms | Fake | n/a | Low | ✗ Deceptive; players feel cheated when they find out |

### Trade-off analysis

Players give up "anyone, anywhere, anytime" encounters in exchange for encounters that actually happen. The model says chance encounters stay rare even at 100,000 players online, so the trade costs little. Echoes make every article feel inhabited at almost no cost; this is the asynchronous model of Death Stranding, one of the game's inspirations. Choosing the places also solves privacy, cost and Wikimedia load at once.

### Consequences

- **Easier:** players actually meet; a clear privacy story; costs that scale with gatherings, not page views; bounded Wikimedia load; new events and rotations without store review.
- **Harder:** someone must curate meeting places and run events (live operations); echo buckets and expiry need building.
- **Revisit:** the size of the meeting-place list as the player count grows; whether beacons should default to friends-only.

### Action items

1. [ ] Calibrate the density model with Wikimedia's public pageview data, then confirm the "about 5 live players per place" rule.
2. [ ] Spike S12 (extension doc): ghost runs in single-player.
3. [ ] Define the meeting-place list format (remote declarative data) and the room ID format `lang:pageId:copy`.
4. [ ] Design echo buckets: bucket size, file format, expiry, opt-in sharing.
5. [ ] Art: distinct looks for live wizards, echoes and haunts.

---

## ADR-013: Audience 14+ with open chat: the safety architecture

**Status:** Owner decision accepted (14+, open chat, 2026-12-01). Safety design Proposed, pending legal review · **Date:** 2026-12-01 · **Deciders:** Project owner, lead engineer, legal counsel

### Context

- **Owner decision:** players are 14 or older, and they talk in free text ("open chat"), not only in preset phrases.
- **Players aged 14–17 are children** under the UK's Online Safety Act, which counts everyone under 18. Ofcom's illegal-content codes, in force since 17 March 2025, set default protections for children on services at risk of grooming: their profiles, locations, friends and connections are hidden from others; accounts they aren't connected to can't message them directly; and they aren't suggested to others as connections.
- **The UK is going further.** On 15 June 2026 the government announced a ban on social media for under-16s from spring 2027, plus restrictions on features such as strangers contacting children on a wider range of services, games included. Those restrictions are planned to apply to under-16s and, by default, to 16- and 17-year-olds. The legal text isn't published yet.
- **Industry practice.** Since January 2026, Roblox requires a facial age estimate or an ID check before any chat, places users in age groups (13–15, 16–17, 18–20, 21+ and younger groups) and limits chat to similar ages, with the stated aim of keeping under-16s from talking to adults. In its first regions, more than half of daily users had completed the check.
- **EU.** GDPR lets each country set the age at which a child can consent to an online service, between 13 and 16; below it, a parent must consent whenever consent is the legal basis for processing. Current values include 16 in Germany, Ireland and the Netherlands, 15 in France, and 14 in Spain and Italy.
- **US.** COPPA covers services directed at under-13s and services that knowingly collect their data. A 14+ game with a neutral age screen avoids the second; the first depends on how the game presents itself (animated characters are one factor the FTC weighs), which is a question for counsel. The amended COPPA rule, enforceable since 22 April 2026, adds a "mixed audience" category: services aimed at children, though not primarily, must check age before collecting personal data. Under the REPORT Act (2024), providers must report apparent child sex trafficking and online enticement to NCMEC's CyberTipline, not only abuse material, and preserve reported data for a year.
- **UK reporting.** User-to-user services have had a duty to report child sexual exploitation and abuse to the National Crime Agency since 7 April 2026.
- **Australia** excludes online games from its under-16 social media minimum age, as long as gaming remains the service's main purpose.

### Decision

**Open chat, built in layers: free text for everyone 14+, but who can talk to whom depends on age band and country.**

#### 1. Accounts and ages

- **No chat without an account.** Accounts arrive with multiplayer (Season 1).
- **Neutral age screen** at sign-up: ask the date of birth without hinting at the minimum age. An under-age answer can't simply be retried.
- **Age check before chat** through a specialist age-assurance provider (facial age estimation or ID). **We store only the result:** age band, method and date. Never the face image or the ID document.
- **Age bands:** 14–15, 16–17, 18+.
- **Below the country's minimum age:** no account. Single-player, echoes and haunts still work, because they need no personal data.

#### 2. Who can chat with whom (default policy; the policy table adjusts it per country)

| | 14–15 | 16–17 | 18+ |
|---|---|---|---|
| **14–15** | ✓ | ✓ | ✗ |
| **16–17** | ✓ | ✓ | Off by default; the 16–17 player may opt in where the country allows |
| **18+** | ✗ | Only with 16–17 players who opted in | ✓ |

#### 3. Where chat exists

Chat exists only where live presence exists (ADR-012): meeting places, events, Citadels, beacons and parties.
- **Room chat** reaches players within K blocks or in the same section (reusing ADR-001's interest management), filtered by the band rules above.
- **Party chat** is for known contacts only. Friendship is mutual and deliberate (an invite code shared outside the game, like Roblox's Trusted Connections). The game never suggests connections to minors, and parties respect the band rules. Cross-band connections such as siblings and parents are an open question.
- **No direct messages with strangers.** Under-18s are never listed or suggested to others, and their profiles and friend lists are hidden (Ofcom's defaults).
- **Text only:** no images, files, voice or links.

#### 4. Every message passes a server-side pipeline (never only client-side)

```
client ── chat.send ──▶ room server
  1. account, sanctions and band rules
  2. rate limit (burst of 5, then about 1 per second; slow mode in crowded rooms);
     at most 200 characters
  3. fast filter before delivery (target ≤ 50 ms):
     slurs and profanity per language;
     personal details (phone numbers, emails, addresses, social handles, "add me on…");
     links blocked or masked; stricter thresholds when any listener is under 18
  4. deliver, deliver masked, hold for review, or reject with a reason
  5. classifier after delivery: sexual content, grooming patterns, harassment, self-harm
     → flag for review; high-confidence cases → automatic action
  6. log under the retention rules (item 8)
```

#### 5. Reports, blocks and sanctions

- **One-tap report** on any message or player. The server attaches the surrounding messages itself, so nobody needs screenshots.
- **Block** (hides a player's chat and stops their party invites) and **mute** (local), always available.
- **Review queue** in a moderation console, with under-18 cases and grooming signals first.
- **Sanctions ladder:** warning → mute → suspension → ban, with appeals.
- **Trust levels:** new accounts get slower rate limits and can't send party invites to strangers until they've played a while without sanctions.
- **Legal escalation:** suspected abuse material, enticement or trafficking → preserve the evidence, report to NCMEC (US) and to the National Crime Agency (UK) as the law requires, and handle law-enforcement requests.

#### 6. Names

Display names pass the same filter. Under-16s pick from generated wizard names (the show's typography gags make good ones: "Hell-vetica the Patient") or a filtered custom name, never their real name.

#### 7. Policy as data

A per-country **policy table**, shipped as declarative remote configuration (principle 5), sets the minimum account age, whether parental consent is needed, which band pairs may chat, the defaults for 16–17-year-olds, and retention periods.
- **Default rule:** the minimum account age in a country is 14, or the country's GDPR consent age when that's higher. There's no parental-consent flow in v1.
- **UK rows** follow the 2027 rules once published. For example, under-16s may be limited to known contacts.
- A change in the law becomes a data update, not a store release.

#### 8. Retention and privacy

- Chat logs are kept briefly (for example 30 days; set with counsel). Reported and flagged messages are kept longer.
- Legal reports are preserved as the law requires (a year under the REPORT Act).
- Age checks keep only the band, method and date.

#### 9. Launch gate

Chat ships only when all of the above exists, counsel has signed off, the UK assessments are done (illegal content, children's access, children's risk), and moderators are staffed for the hours chat is open.

#### Protocol additions

```
chat.send     { room, scope: "room" | "party", text, clientMsgId }
chat.msg      { room, msgId, from, text, masked?: true }      // sent only to allowed listeners
chat.reject   { clientMsgId, reason: "rate" | "filtered" | "muted" | "length" | "policy" }
report        { target: { msgId } | { player }, reason }
block         { player }                                       // enforced by the server
mute          { player }                                       // local only
```

### Options considered

| Option | Safety | Fun | Running cost | Verdict |
|---|---|---|---|---|
| Preset phrases only (the earlier recommendation) | High | Medium | Low | ✗ The owner chose open chat |
| **Open chat: age-checked, age-banded, filtered server-side, policy per country** | Good, with ongoing work | High | Age checks and moderation | **✓** |
| Open chat for everyone with self-declared ages and a report button | Poor | High | Low at first | ✗ Below current UK rules and industry practice; conflicts with the planned 2027 UK restrictions |
| Adults-only chat; no chat for 14–17 | High | Lower for teens | Medium | Fallback, if counsel or the UK rules require it |

### Trade-off analysis

Open chat is where much of the social fun lives, and where most of the risk and running cost sit. Age checks add friction (some players won't complete them) and cost money per check. Moderation is a standing cost that grows with chat volume. Keeping chat to meeting places, events and parties (ADR-012) keeps that volume, and its cost, proportional to gatherings. The policy table turns legal change into a data update.

### Consequences

- **Easier:** responding to new laws; trust with parents and press; fewer incidents.
- **Harder:** an accounts system, an age-assurance integration, a moderation console and its staffing, and legal review for each launch country. Age checks reduce how many players use chat.
- **Costs:** age checks and moderation are running costs on top of servers, funded by cosmetics (ADR-015).
- **Revisit:** when the UK regulations are published (expected before spring 2027); before entering each new country; when cross-band connections (siblings, parents) are wanted.

### Action items

1. [ ] Engage counsel: launch countries, the first policy table, lawful bases, retention, the UK assessments.
2. [ ] Shortlist age-assurance providers (methods, cost per check, data kept).
3. [ ] Shortlist moderation tooling (filters and classifiers per language) and plan staffing hours.
4. [ ] Specify the chat protocol and server pipeline; add chat, report, block and mute to the shared `protocol` package.
5. [ ] Build the moderation console (queue, context, sanctions, appeals, legal escalation).
6. [ ] Design the client's defaults for minors (hidden profiles, no suggestions, band rules shown clearly).

---

## ADR-014: Platform contracts: store identity, permissions and Wikimedia

**Status:** Accepted by the architect on the F0 exit review (2026-12-08) · **Date:** 2026-12-01 · **Deciders:** Project owner, lead engineer

### Context

Outside parties set rules we can't change: the Chrome Web Store, the Wikimedia Foundation (trademarks and APIs) and, later, Apple (ADR-004). Some choices become hard to undo once the extension has users:
- **Permissions.** An update that adds a permission with a warning disables the extension until each user accepts it. Optional permissions, requested at runtime, don't.
- **Identity.** The extension ID belongs to a store listing. A second listing means a new ID, and users don't move over by themselves.
- **Names.** Wikimedia's guidelines for developers require a trademark license to use "Wikipedia" as the first word of an app's title, or a mark in its icon. Describing the content as coming from Wikipedia needs no license.
- **API limits.** Wikimedia began enforcing global API rate limits in 2026: first for unidentified traffic and, since April 2026, for identified traffic too. Authenticated requests get higher limits.

### Decision

1. **Required permissions are frozen** at `storage`, `scripting` and `https://*.wikipedia.org/*`. Season 0 plays on the English edition only; the game turns other editions away itself with a toast, so the frozen set doesn't change when editions are added later (week 4 rulings, 1). Anything new goes in `optional_permissions` or `optional_host_permissions` and is requested in game, on a player's click, with a reason. A CI check fails the build on any change to the required set.
2. **One store listing for life:** unlisted for testers, then switched to public. The extension ID never changes.
3. **Name and icon without Wikimedia marks.** "Web Wizard", plus in-world names ("the Great Library"). The listing may say the game is played on Wikipedia articles and carries Wikimedia's trademark notice. No Wikipedia logo or puzzle globe in the icon or the art. Ask Wikimedia for a license only if marketing needs more.
4. **Wikimedia budget:**
   - **Extension:** reads page identity from the page itself. The API fallback sends `Api-User-Agent` and is cached per page and revision.
   - **Server:** the block-table service fetches each (page, revision) **once** and caches it, uses authenticated access, fetches only for meeting places, Citadel sites and beacons (ADR-012), and follows the recent-changes feed only for pages holding traces.
   - **Tools** (`tools/fixture-capture`): authenticated from F0 with an OAuth 2 owner-only consumer token held as a secret, because shared cloud addresses hit the anonymous limits on the first call (F0 week 1).
   - **Never a token in the extension:** anything in the package can be read by anyone who unzips it.
   - **Browser version (ADR-004):** serves articles from our cache, never one fetch per player.
5. **Talk to the Wikimedia Foundation early:** planned traffic, attribution, the trademark position, and whether a higher API tier or a partnership makes sense.
6. **Privacy policy and store disclosures** are published before the first tester build and kept in step with the closed telemetry metric list (extension doc, ADR-009).

### Options considered

| Option | Verdict |
|---|---|
| Add permissions as features need them | ✗ Each warning-bearing addition disables the extension for every user until they re-approve |
| **Frozen required set; everything else optional, requested in game** | ✓ No forced re-approvals |
| Separate tester and public listings | ✗ Two extension IDs; testers must reinstall and lose their local saves |
| **One listing, unlisted → public** | ✓ |
| "Wikipedia" in the product name | ✗ Needs a license; risks a forced rename after launch |

### Trade-off analysis

Freezing permissions means future features (other sites) ask players for access in game instead of arriving silently, which is better for trust anyway. Limiting Wikimedia fetches to chosen places keeps us a good citizen and keeps the block-table service cheap.

### Consequences

- **Easier:** updates never disable the extension; no rename risk; predictable Wikimedia load.
- **Harder:** an in-game permission request flow for future sites; keeping the privacy policy current.
- **Revisit:** before adding any site beyond Wikipedia; if Wikimedia publishes new API tiers.

### Action items

1. [ ] Add optional host permissions to the manifest plan and the permission-diff CI check (extension doc, Sections 3 and 11.1).
2. [ ] Create the single store listing (unlisted) with the final name and icon.
3. [ ] Draft the privacy policy and store disclosures.
4. [ ] Write the block-table service's fetch and cache rules; set up authenticated API access.
5. [ ] Contact the Wikimedia Foundation.

---

## ADR-015: Money: cosmetics only

**Status:** Owner decision accepted (cosmetics only, 2026-12-01); the principle accepted by the architect on the F0 exit review (2026-12-08); storefront details Proposed · **Date:** 2026-12-01 · **Deciders:** Project owner, lead engineer

### Context

- The game must pay for servers, age checks and moderation (ADR-013).
- **Owner decision: cosmetics only.** Nothing for sale changes power, progress speed or outcomes.
- **The Chrome Web Store has no payment system.** It stopped charging money on 1 February 2021, so extensions use outside payment providers.
- **Apple's purchase rules** apply inside the Safari app (ADR-004).
- **The audience includes 14–17-year-olds.** The EU consumer authorities' key principles on in-game virtual currencies (March 2025) expect real-money prices to be shown for in-game purchases and warn against obscuring costs with multiple currencies.

### Decision

1. **Cosmetics only:** wizard skins, robes, hats and pins, spell effects, Citadel decorations, familiar skins (not familiars themselves, which are earned), echo trails, name flair.
2. **Sold for real money at a shown price. No premium currency.** Every item has a price in the player's currency, which follows the EU principles by design and is easier to understand.
3. **No paid random items** (loot boxes).
4. **Entitlements live on our server, per account.** A purchase in one shell unlocks the item in every shell (extension, browser version, Safari app), subject to each store's rules.
5. **Storefronts:** web checkout through a payment provider that handles sales tax and VAT (a merchant of record) for the extension and the browser version; Apple's in-app purchase inside the Safari app.
6. **Nothing purchasable depends on client-trusted data.** Because nothing for sale changes outcomes, the trust tiers of principle 4 stay valid: a player who fakes movement gains nothing that money buys.
7. **Minors and spending:** purchases need an account; spending limits and refund rules are set with counsel; no pressure tactics such as countdown timers or fear-of-missing-out offers aimed at teens.

### Options considered

| Option | Verdict |
|---|---|
| Pay-to-win items or boosts | ✗ Owner decision; would also make client-trusted movement a money-backed cheat target |
| Premium currency sold in bundles | ✗ Obscures prices; runs against the EU principles; extra compliance work |
| Paid random items | ✗ Gambling concerns with a teen audience |
| **Direct-price cosmetics, entitlements on our server** | ✓ |
| Ads | ✗ Not planned: a poor fit for the look and for a teen audience |

### Trade-off analysis

Cosmetics-only usually earns less per player than pay-to-win, and direct prices earn less than currency bundles that leave players with leftover coins. In exchange, the game is fair, the trust model holds, compliance is simple, and the brand (a friendly teacher) stays intact. In-game cosmetics can share designs with the merchandise in the channel bible (enamel pins, the familiar plush).

### Consequences

- **Easier:** compliance; fairness; anti-cheat stays about fairness, not fraud.
- **Harder:** revenue depends on desirable art and steady releases; the running costs of ADR-013 must fit the margin.
- **Revisit:** pricing after the first season; a supporter subscription with cosmetic perks only, if revenue needs it.

### Action items

1. [ ] Pick a payment provider (merchant of record) for web checkout.
2. [ ] Design the entitlement service and the cross-shell unlock.
3. [ ] Draft a cost model: servers, age checks and moderation per 1,000 monthly players, against expected cosmetic revenue.
4. [ ] Plan the first cosmetic set with the art lead, alongside the merchandise.

---

## Appendix A: Supporting MVP engineering decisions

> **How the extension is built is governed by `docs/architecture/WebWizard_Extension_Architecture.md` (v0.8), including the Foundations phase (F0) that comes before M1.** Rows marked *Superseded* below point to it. Where the two docs differ on implementation detail, the extension doc wins. ADR-001 to ADR-004 and ADR-011 to ADR-015 still govern the cross-cutting decisions.

| Area | Decision | Why / rejected alternatives |
|---|---|---|
| Physics engine | **Planck.js** (a JavaScript rewrite of Box2D), behind a wrapper | Supports continuous collision detection ("bullet" bodies), so fast thrown elements don't pass through thin lines of text. Matter.js lacks it (tunneling). Rapier is WebAssembly, and developers report WebAssembly being blocked inside extension content scripts. Treat it as unsupported there unless a spike proves otherwise. Planck also runs in Node, for arena servers. |
| Wizard movement | **Custom movement controller** with one-way platforms built from text; how densely text becomes platforms is a setting chosen in spike S1 (extension doc) | Characters built on physics bodies feel floaty and snag. Text needs jump-through-from-below platforms. |
| Element interaction | **See the extension doc, ADR-010:** every element has presence, a hit reaction and *inspect*; materials give many elements game abilities; real page actions only from a code-level allowlist; links and page actions are used by touch | Honors the "interact with every element" pitch without noise, special cases or account-changing clicks. |
| Grabbed elements | **Superseded by the extension doc v0.2 (ADR-008):** props are always drawn from a snapshot (text via `textContent`, image file name, role) styled by our own stylesheet; no page HTML is copied. The original's spot gets an opaque, deliberately visible "missing" placeholder. | One drawing path on every page; no sanitizer; no page HTML in our layer. Cloning plus copied styles and background-colored patches were dropped (fidelity edge cases; patches break on images, gradients and dark mode). |
| MVP grabbables | Headings, images, links, single words | Simple to snapshot and style. Tables and infoboxes come later. |
| Rendering | **Superseded by the extension doc v0.2 (ADR-007):** a *document layer* (absolutely positioned, sized to the page, scrolled natively with the article) holds the wizard, bots, props and placeholders as transformed elements; a fixed *screen layer* holds the HUD. Both are closed shadow roots on root-level hosts at the maximum z-index. | No jitter by construction; avoids browser canvas-size limits on long articles; the top-layer popover host is no longer needed. |
| Scrolling | **Superseded by the extension doc v0.2 (ADR-007):** native scrolling; the camera only nudges (comfort box, detach and re-center) | Per-frame `scrollTo()` made Wikipedia's scroll handlers run 60 times a second and blocked the player's scrolling. |
| Layout scanning | Lazy, section by section as the camera approaches; layout reads grouped together; rescan on layout changes | Long articles have tens of thousands of line boxes. Images load late and sections expand. |
| Cross-page state | `chrome.storage.local`, written on every change; the service worker holds no state. Saved items carry `origin: "local"` and `season: "s0"` (ADR-011) | The service worker is shut down when idle. `storage.session` isn't visible to content scripts by default. |
| State authority | Single-player goes through a local authority that uses the server's request→confirm messages, with fake latency in CI (ADR-011) | Multiplayer later swaps the authority, not the gameplay code. |
| Duplicate prevention | One active game tab (service-worker lock) + reload state on back/forward cache restores | Prevents items from duplicating across tabs or when navigating back. |
| Page transitions | Cross-document View Transitions **spike** | Same-origin navigations with both pages opted in (Chrome 126+). The extension can add the opt-in to both pages. Skipped if navigation takes longer than 4 s. |
| Timing | Fixed 60 Hz simulation step; pause when the tab is hidden | Otherwise physics runs differently on 120 Hz screens. |
| Permissions | Host access to `*.wikipedia.org` only; this required set is frozen. Later sites go in optional host permissions, requested in game (ADR-014) | Easier store review; avoids the scary "all websites" warning; an update that adds a warning-bearing permission disables the extension until users re-approve it. |
| Security | Never trust messages from the page; use extension messaging only. Render page text with `textContent`, never `innerHTML`. | Page scripts can fake messages; Wikipedia text is user-written. |
| Testing | Saved-page corpus + Playwright (loads unpacked extensions); daily check against live Wikipedia; CI gates from the first commit (extension doc, Section 11.1) | Repeatable tests; catches redesigns early; stops the architecture from eroding. |

### Repository structure

```
packages/
  sim/        plain TypeScript: game loop, physics wrapper, combat rules
  content/    data only: quests, items, enemies, spells, balance numbers,
              meeting-place lists, the per-country policy table
  protocol/   normalization, anchors, distance metric, versioned messages,
              the authority interface
  adapters/   wikipedia, generic, later per-site
  render/     canvas and page-overlay drawing
  platform/   chrome, firefox, safari and browser-version shims
apps/
  extension/  thin shell
  web/        browser version
  server/     rooms, referee, accounts, economy and entitlements,
              safety (chat filter, reports, sanctions)
tools/
  level inspector, content editor, saved-page test runner, moderation console
```

**Rules:**
- `sim` never imports browser code.
- `content` never contains logic.
- `apps` stay thin.

---

## Appendix B: Risk register

| # | Risk | Mitigation |
|---|---|---|
| 1 | Movement on text doesn't feel good | Feel prototype first (spike S1, in phase F0); nothing else matters until it's fun |
| 2 | Performance on very long articles | Lazy scanning; budgets for physics objects; scale down on heavy pages |
| 3 | Layout shifts mid-play (late images, expanding sections) | Rescan regions on layout changes |
| 4 | Duplicated items or state races across pages and tabs | Single active tab; write on every change; handle back/forward cache restores |
| 5 | **Players vandalize Wikipedia to farm "living page" resources** | Never reward anything a player can cause by editing; use delayed signals, several distinct editors, minimum edit size, or hand-picked lists |
| 6 | Launch spike: one episode sends tens of thousands of players to one article | Split rooms by section, then into copies (`lang:pageId:copy`) capped at ~50 visible players (ADR-012) |
| 7 | Presence reveals what people read (health, sexuality, politics) | **Decided (ADR-012):** live presence only at meeting places and opt-in beacons; echoes fetched in buckets of about 1,000 articles; no URL logging; hashing page IDs is not treated as protection |
| 8 | Minors in a game with open chat | **Decided (ADR-013):** 14+; age check before chat; age-banded chat; Ofcom's default protections for children; server-side filtering; reporting duties; legal review before launch |
| 9 | Store review delays fixes | Behavior in code, content as data; remote feature flags and per-adapter off switches; the policy table is data (ADR-013) |
| 10 | Old and new extension versions talking to one server | Versioned protocol; support at least the previous version; minimum-version gate |
| 11 | Wikipedia's HTML engine change | Text-based normalization; versioned rules; daily live checks |
| 12 | WebAssembly dependencies failing in content scripts | Review every dependency for WebAssembly and remote loading before adopting |
| 13 | Non-free images shown in the browser version | Per-file license check; non-free images become links or placeholders |
| 14 | Position spoofing in skirmishes | Speed limits in blocks per second, path continuity, terrain validated against the server's table, anomaly flags |
| 15 | Heavy load on Wikipedia's API; rate limits enforced since 2026 | **ADR-014:** fetch each revision once; authenticated access; block tables only for meeting places, Citadel sites and beacons; our own cache for the browser version |
| 16 | Players rarely meet (an empty world) | **ADR-012:** meeting places sized to the player count, events, echoes, labeled haunts |
| 17 | Open chat harms minors (grooming, harassment, sharing personal details) | **ADR-013:** age bands; no direct messages from strangers; personal-detail filter; reports with context; trained moderators; legal escalation |
| 18 | Age-limit laws change (UK rules expected before spring 2027; EU consent ages vary) | **ADR-013:** per-country policy table as remote data; legal watch; adults-only chat as a fallback |
| 19 | Safety costs (age checks, moderation) outgrow revenue | Chat only where presence is live (ADR-012); trust levels; a cost model per 1,000 players (ADR-015) |
| 20 | Founder badges forged from edited local saves | Eligibility from the tester roster, not from local data (ADR-011) |
| 21 | Testers expect their items to carry over | "Only badges carry over" notice in the tester invite and on the save screen (ADR-011) |

---

## Appendix C: Open questions

- Skirmish numbers: wind-up lengths, ranges, cooldowns.
- How long before displaced elements heal (float home).
- A definition of "living page" that players can't game.
- Branding, trademark and attribution for the browser version (see ADR-014).
- First arena: setting (8-bit plane?), geometry, netcode.
- Terrain rules for tier-2 materials in skirmishes (for example, standing on a list-ladder or touching a code-block rune).
- **Bots in shared rooms:** who runs them? Options: the server assigns an owner client (ADR-002 style), or the server runs bots on block-based rules (ADR-003 style). Bots also need a plan for when their owner leaves.
- **Age assurance:** provider, method (facial estimation, ID) and cost per check; confirm that we store only band, method and date.
- **Moderation:** tooling, in-house or outsourced reviewers, the hours chat is open, languages at launch.
- **Launch countries and the first policy table** (with counsel), including the UK's under-16 rules once published.
- **Retention periods** for chat logs, reports and legal preservation (with counsel).
- **Meeting-place rotation:** how many places at a time for a given player count, and who curates them.
- **Echoes:** bucket size, expiry, and whether sharing defaults to off for everyone or only for minors.
- **Cross-band trusted connections** (siblings, parents): whether and how.

*Resolved in v1.4: the presence default (ADR-012) and the age policy (ADR-013).*

---

## Appendix D: Revision history

**v1.9 (2026-12-08): the architect's answers on week 6.** `ObjectId`s the game mints for its local room carry the prefix `l:`, so they never collide with server-minted IDs (ADR-001's ObjectId paragraph); ADR-002's predicted landing stays a multiplayer item. The other answers are in the extension doc v0.11: S1 round 1 picks a provisional density preset, the one-way rule stays in the physics wrapper, Planck's profiling clock is an accepted exception to rule 3, start-up time is gated on a reference machine (ADR-019 amendment 2), and `BlockRef` gains `copies` with slice 4 (ADR-020).

**v1.8 (2026-12-08): normalization v1 frozen.** `normVersion` 5 is normalization v1 for the English edition, after S5 (50 engine pairs), S11's layout matrix (360 layouts) and its revision test (50 article histories); a freeze note in ADR-001 lists what it passed and what a change now takes. ADR-001 items 3 and 5 are done; item 6's saved-anchor fields come with slice 4. The architect's rulings on week 5 are recorded in the extension doc v0.10: until slice 4, a relocated offset resolves at medium confidence at most; ADR-020's revision rates are regression floors, with per-page exclusion ceilings; the anchor track is closed after the freeze; F0 ends at the freeze, slice 3 and S1's first round, and slice 4 and spike S12 (ghost runs) move to M1.

**v1.7 (2026-12-03): the architect's rulings on week 4.** Season 0 is English only: eligibility turns other editions away with a toast, required permissions unchanged (ADR-014), right-to-left editions in Season 1, and normalization v1 freezes for English (ADR-001). Each `math` element normalizes to one U+FFFC and offsets inside formulas aren't addressable (ADR-001; built with `normVersion` 5). The extension doc v0.9 records the closed list of S11 exclusions and ADR-019 amendment 1 (start-up as a median of 5 summons, with a counted scan limit). Week 5 completes ADR-001 items 2 and 4: resolver steps 3–5, and the revision test on 50 article histories with its targets (extension doc ADR-020, decision 6).

**v1.6 (2026-12-02): spike S5 on captured pages.** ADR-001's normalization draft is version 3: `mw-cite-backlink`, `autonumber` and `Inline-Template` are dropped, a quote's paragraphs are its text, and figures are keyed by the stored file their image shows, never by the caption, and the same before and after a lazy image loads (all differed between the engines on S5's 50 page pairs). The owner ruled that the cross-engine test compares reference lists as a set, every field but `ord` still matching; the order is exact everywhere else. S5 on 50 pairs: 48 identical; the other two differ in one note each, recorded as known engine differences (owner ruling). Code review added one rule to version 3 before it shipped: a key two blocks share is left off both.

**v1.5 (2026-12-01): rulings on the F0 week 1 report.** ADR-001: `fp` and `sec` are FNV-1a 64-bit plus MurmurHash3's `fmix64` finalizer, low 53 bits (truncation alone kept FNV's weakest bits), with published test vectors; the update codec is ratified, with re-anchoring before 64 em in the air and a speed cap; `ObjectId` is ratified. ADR-014: tools authenticate to Wikimedia from F0; the extension never carries a token. The extension doc v0.5 adds ADR-016 (re-injection through a relay registered only during play).

**v1.4 (2026-12-01): foundations review and owner decisions.** Added ADR-011 (state authority; Season 0 carries over as badges only), ADR-012 (players meet at meeting places and events; echoes and labeled haunts), ADR-013 (audience 14+ with open chat: the safety architecture), ADR-014 (store identity, frozen permissions, Wikimedia budget) and ADR-015 (cosmetics only). Recorded the owner's decisions of 2026-12-01. Added principles 9 and 10, eight glossary terms and risks 16–21; updated risks 1 and 6–9 and 15; resolved two open questions and added new ones. ADR-001's layout and revision tests are now scheduled as spike S11. The Foundations phase (F0) that comes before M1 is defined in the extension doc v0.4.

**v1.3 (2026-11-30):** aligned with the extension doc v0.3. ADR-003's link terrain rule is now "touching a link" (it previously assumed standing on links, which breaks with platform-density preset B). ADR-002 notes that any element can become a shared object. Appendix A points to ADR-010 and mentions the platform-density setting. A skirmish terrain open question was added.

**v1.2 (2026-11-30):** Appendix A aligned with the extension architecture doc v0.2. The grabbed-elements, rendering and scrolling rows are superseded by its ADR-007 and ADR-008. A note was added explaining which doc governs what. Principle 2 and ADR-002's rules for drawing objects now match snapshot-only drawing.

**v1.1 (2026-11-30): verification pass.** Claims were checked against sources, and these corrections were made:

1. **Block table:** now built by the server from Wikipedia's API instead of uploaded by the first client. Uploading allowed cheaters to fake block distances.
2. **PvP cheat claims:** range and position cheating is now described as *limited* (speed limits, path continuity, terrain validation), not eliminated, because movement is reported by the client.
3. **Example page ID:** "Toaster = 30071" was an invented number; it's now marked illustrative.
4. **Distance metric:** now defined exactly (index difference in the server's table) instead of a vague section rule.
5. **Room revision:** now specified (the room uses the server's current revision; other revisions match by hash).
6. **"em":** now defined as content em (body-text font size).
7. **Smoothing buffer:** corrected from 100 ms to about two update intervals (130–200 ms).
8. **Update size:** clarified as ~5 bytes of *payload*, with the 16-bit limits stated.
9. **Hash width:** set to 53 bits; 32 bits collides across millions of pages.
10. **Wind-up rule:** stated precisely (round trip + reaction time), with the latency caveat.
11. **Redirects:** clarified that the room uses the target page's ID.
12. **Cross-engine matching:** marked unproven, with a test added.
13. **Browser version:** added image licensing (non-free images) and API etiquette and caching.
14. **WebAssembly in content scripts:** now framed as developer reports to verify, not settled fact.
15. **Shadow DOM:** noted that inherited CSS properties still pass through.
16. **Top layer:** noted that page dialogs opened later stack above.
17. **Missing sections:** added trade-off analysis to ADR-002, ADR-003 and ADR-004; added the "bots in shared rooms" open question; added dates and assumption labels to platform facts.

**v1.0 (2026-11-30):** first compilation of ADR-001 to ADR-004.

---

## References

- Chrome Web Store: Additional requirements for Manifest V3 — https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements
- Chrome: Improving security in Manifest V3 (remote configuration) — https://developer.chrome.com/docs/extensions/develop/migrate/improve-security
- Chrome: `chrome.storage` API — https://developer.chrome.com/docs/extensions/reference/storage/
- Chrome: Cross-document view transitions — https://developer.chrome.com/docs/web-platform/view-transitions/cross-document
- MediaWiki: Parsoid / Parser Unification updates — https://www.mediawiki.org/wiki/Parsoid/Parser_Unification/Updates
- Planck.js — https://github.com/piqnt/planck.js
- Apple: Safari extensions — https://developer.apple.com/safari/extensions/
- Android Authority: Chrome for Android "desktop" builds with extensions — https://www.androidauthority.com/try-new-chrome-for-android-with-extensions-3569268
- Wikimedia Phabricator: navboxes are not displayed on the mobile site — https://phabricator.wikimedia.org/T283651
- Wikipedia: Reusing Wikipedia content (images and fair use) — https://en.wikipedia.org/wiki/Wikipedia:Reusing_Wikipedia_content
- Wikimedia Meta: English Wikipedia milestones (7,000,000 articles on 28 May 2025) — https://meta.wikimedia.org/wiki/Wikipedia/en
- Chrome: Permission warning guidelines (updates that add warning-bearing permissions disable the extension) — https://developer.chrome.com/docs/extensions/develop/concepts/permission-warnings
- Wikimedia: Developer app guidelines (trademarks in app names and icons) — https://foundation.wikimedia.org/wiki/Developer_app_guidelines
- Wikimedia: Trademark policy — https://meta.wikimedia.org/wiki/Trademark_policy
- Wikimedia APIs: Rate limits — https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits
- Wikimedia APIs: Changelog (April 2026: identified requests rate-limited) — https://www.mediawiki.org/wiki/Wikimedia_APIs/Changelog
- Wikimedia APIs: Access policy (`Api-User-Agent`; higher limits for authenticated requests) — https://www.mediawiki.org/wiki/Wikimedia_APIs/Access_policy
- Federal Register: Amended COPPA Rule (effective 23 June 2025; compliance by 22 April 2026) — https://www.govinfo.gov/content/pkg/FR-2025-04-22/html/2025-05904.htm
- Davis Polk: FTC prioritizes COPPA enforcement (the "mixed audience" definition) — https://www.davispolk.com/insights/client-update/ftc-prioritizes-coppa-enforcement-new-compliance-obligations-take-effect
- Ofcom: Protection of children duties under the Online Safety Act — https://www.ofcom.org.uk/online-safety/protecting-children/protection-of-children-duties-under-the-online-safety-act
- Ofcom: The Online Safety Act and gaming — https://www.ofcom.org.uk/online-safety/the-online-safety-act-and-gaming-know-the-risks-know-the-rules-know-how-to-comply
- Ofcom: Roadmap to regulation (duty to report child sexual exploitation and abuse to the NCA from 7 April 2026) — https://www.ofcom.org.uk/online-safety/information-for-industry/roadmap-to-regulation
- Digital Policy Alert: Ofcom illegal content codes in force 17 March 2025 (default protections for children) — https://digitalpolicyalert.org/event/28140-obligations-to-introduce-defaults-protections-for-minors-in-ofcom-illegal-content-codes-of-practice-come-into-effect-for-user-to-user-services-implementing-online-safety-act-2023
- GOV.UK: Fact sheet: New rules to protect children online (15 June 2026) — https://www.gov.uk/government/publications/fact-sheet-new-rules-to-protect-children-online/fact-sheet-new-rules-to-protect-children-online
- DLA Piper: UK ban on social media for under 16s (feature restrictions extend to video games; default for 16–17) — https://www.dlapiper.com/en-ca/insights/blogs/mse-today/2026/uk-ban-on-social-media-for-under-16s
- Roblox: Facial age checks now required to chat (January 2026) — https://about.roblox.com/newsroom/2026/01/roblox-age-checks-required-to-chat
- TechCrunch: Roblox age checks and age groups — https://techcrunch.com/2026/01/07/roblox-now-requires-all-users-globally-to-complete-age-checks-to-access-chat/
- GDPRLocal: Children's data under GDPR (consent ages by country) — https://gdprlocal.com/dealing-with-childrens-data/
- eSafety Commissioner: Social media age restrictions (online gaming excluded) — https://www.esafety.gov.au/about-us/industry-regulation/social-media-age-restrictions
- NCMEC: REPORT Act guidelines on online enticement and child sex trafficking — https://cf.missingkids.org/content/dam/missingkids/pdfs/NCMEC-REPORT-Act-Guidelines.pdf
- Thorn: The REPORT Act explained (preservation extended to one year) — https://www.thorn.org/blog/the-report-act-explained/
- Arthur Cox: EU consumer protection principles for virtual currencies in video games (March 2025) — https://www.arthurcox.com/insights/eu-consumer-protection-new-principles-for-virtual-currencies-in-video-games/
- Chrome Web Store payments deprecation — https://developer.chrome.com/webstore/cws-payments-deprecation

*Websites are never done. Neither are architecture docs.*
