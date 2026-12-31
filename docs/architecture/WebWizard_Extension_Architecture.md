# Web Wizard: Chrome Extension Architecture (MVP)

**The detailed design for the Season 0 browser extension, plus ADR-005 to ADR-010**

| | |
|---|---|
| **Status** | Draft v0.13: ADR-022 (lean delivery: CI lanes, local-first verification, reading by section, decision rights, short reports); v0.12 added ADR-021 (M1 design); see Section 17 |
| **Date** | 2026-12-08 |
| **Deciders** | Project owner, lead engineer |
| **Scope** | Desktop Chrome and Edge extension. Wikipedia only ("the Great Library"). Single-player core, built with the hooks multiplayer needs later |
| **Relationship to other docs** | `docs/architecture/WebWizard_Architecture_ADRs.md` (ADR-001 to ADR-004 and ADR-011 to ADR-015) governs the cross-cutting decisions: positions, shared objects, PvP, clients, state authority, how players meet, safety, platform contracts and money. **This doc governs how the extension is built.** It supersedes the implementation notes in that doc's Appendix A |

---

## 0. Summary

1. **Nothing of ours runs on Wikipedia until the player summons the wizard.** There is no resident script. The background script (service worker) injects the game on demand. While a game is active, a tiny relay script registered at runtime tells it when the game tab loads a new article, and it re-injects the game there (ADR-005, ADR-016).
2. **The game runs in the extension's isolated world.** It can read the page's layout, but the page's own scripts can't reach it.
3. **The game layer lives in document space** (ADR-007). It's a transparent layer the size of the whole page, so the browser scrolls it natively along with the article. There's no scroll hijacking and no jitter, and players can scroll freely. Only the HUD is pinned to the screen.
4. **Props are always drawn from snapshots** (ADR-008), styled by our own stylesheet. No page HTML is ever copied into our layer. A grabbed element leaves an opaque, deliberately visible "missing" placeholder in its place.
5. **The page's DOM is never modified.**
6. **The service worker owns all saved data** (ADR-006), using revisions so tabs can't race each other.
7. **The engine is plain TypeScript with no I/O.** Commands go in; state and events come out. A separate effects layer does the saving, messaging and sound. That keeps the engine replayable and testable.
8. **Platform density is a setting.** Spike S1 compares three ways of turning text into platforms before anything is built on top.
9. **Art, fonts and sounds ship inside the injected game script as bytes.** Nothing is web-accessible and nothing is fetched by URL.
10. **Opt-in, anonymous usage stats and crash reports** (ADR-009), so the MVP can actually measure whether it works. Never URLs, never article IDs.
11. **Built in slices:** F0 foundations (including the feel prototype) → M1 single-article playground → M2 carrying items across articles → M3 combat.
12. **Every element is interactable somehow** (ADR-010):
    - **Tier 1, all elements:** physical presence, a reaction when hit, and *inspect*, where the wizard explains what the element is. That makes every element teachable.
    - **Tier 2, many elements:** game abilities by material, such as paper paragraphs, glass images and ladder lists.
    - **Tier 3, a few elements:** real page actions, only from an allowlist written in code.
13. **Links are used by touching them,** not by standing on them, so link travel works with every platform-density preset.
14. **Single-player runs against a local authority** that uses the future server's request→confirm messages, with fake latency in CI, so multiplayer later swaps one module instead of rewriting gameplay (ADR doc, ADR-011).
15. **Foundations first** (Section 16.1). Before M1, phase F0 builds a walking skeleton through grab, throw and heal (slice 3), runs the feel prototype's first round and the anchor spike (S11), freezes normalization, and turns the architecture's rules into CI gates. It ends at an exit gate. Spike S12 (ghost runs) and the skeleton's slice 4 moved to M1 (week 5, ruling 8).

---

## 1. Requirements

### 1.1 Functional, by milestone

| ID | Requirement | Milestone |
|---|---|---|
| F1 | **Summon and dismiss** the wizard on a Wikipedia article (main namespace) from the toolbar button or a keyboard shortcut | M1 |
| F2 | **Build a playable level from the page:** text becomes platforms (density per S1), images and the infobox become solid blocks | F0 / M1 |
| F3 | **Wizard movement:** run, jump (variable height), fall, drop through, with a camera that follows gently | F0 / M1 |
| F4 | **Grab and throw** headings, images, links and single words with physics; the page heals on its own | M1 |
| F5 | **Carry items across articles:** use a link through the game and arrive still holding the item; inventory persists | M2 |
| F6 | **Basic combat against bot wizards:** health, damage from impacts, knockback, a short invulnerability window, respawn, one bolt spell | M3 |
| F7 | **Opt-in usage stats and crash reports** | M1 |
| F8 | **Full restore** on dismiss, on crash, and on navigation away | M1 |
| F9 | Link runs (timed deliveries) | After M3 |
| F10 | Options page (key bindings, volume, data export and delete). Before then, settings live in the in-game pause menu | After M3 |
| F11 | **Tier 1 interaction for every element in the article:** presence (platform or solid), a reaction when hit, and *inspect* | M1 |
| F12 | **Touch-based link use and allowlisted page actions:** article links, local show/hide toggles, pronunciation audio | M2 |
| F13 | **Tier 2 materials beyond the MVP set; interface elements outside the article; moving platforms (sticky header); coding spells on projections** | After M3 |
| F14 | **Season 0 saves are marked** (`origin: "local"`, `season: "s0"`), and the game says plainly that only badges carry over (ADR-011) | M2 |
| F15 | **Ghost runs:** record a run on an article and replay it at any layout (spike S12; echoes for other players come with multiplayer, ADR-012) | M1 (spike; moved from F0, week 5 ruling 8) / After M3 |

### 1.2 Non-functional

| Area | Target |
|---|---|
| **Idle cost** | **Zero while no game is active:** no script of ours on any page, and the service worker stays asleep during normal Wikipedia reading. **While a game is active,** the relay (under 1 KB) runs once per Wikipedia page load in any tab and wakes the worker once (ADR-016). **After a game ends,** a page loaded during it wakes the worker once at most, on its first back/forward restore, and then never again. |
| **Page safety** | The page's DOM is never modified. A crash always removes our layers. |
| **Frame rate** | 60 fps on a mid-range laptop. Per frame: engine ≤ 3 ms, physics ≤ 2 ms, drawing ≤ 2 ms, layout scanning ≤ 2 ms (spread over frames). |
| **Summon time** | Playable in ≤ 500 ms on a typical article. |
| **Memory** | ≤ 100 MB extra while playing. |
| **Privacy** | Without consent, the only network requests are to Wikipedia's own API (same site). With consent, anonymous aggregate stats and scrubbed crash reports are sent to our endpoint (ADR-009). Never URLs, titles or article IDs. The telemetry endpoint doesn't log IP addresses. |
| **Security** | No remote code, no `eval`, no page HTML in our layer, validated messages. **Real page actions only from an allowlist in code** (Section 5.13). |
| **Accessibility** | Rebindable keys; reduced-motion support; decorative layers hidden from screen readers; game events announced through an accessible live region; free scrolling preserved. |
| **Compatibility** | Chrome and Edge, current versions. The exact `minimum_chrome_version` is set after the spikes. Firefox and Safari later, from the same code. *As built (H1b): `minimum_chrome_version` is 106, for the `documentId` that identifies the holder's document.* |
| **Store compliance** | Manifest V3; all logic in the package; only declarative remote config. |
| **Testability** | Engine runs in Node; replays from (level snapshot + command log); layout tested in real Chromium. |

### 1.3 Constraints and assumptions

- Small team; TypeScript throughout.
- Primary target: Wikipedia's default desktop skin (Vector 2022), light and dark. Old Vector and the mobile site are best-effort and must not crash.
- English first, but nothing hard-codes English. All interface text is externalized from day one.

### 1.4 Out of scope for the MVP

Multiplayer, chat, servers (except the opt-in telemetry endpoint), accounts, age checks, payments, Citadels, resources, familiars, sites other than Wikipedia, phones, the browser version on our site, Safari.

**Language editions:** Season 0 plays on the English edition only (week 4 rulings, 1). Other editions get a toast at the summon (Section 5.2). Right-to-left editions are a Season 1 item, once S5, S11 and the layout scan pass on Hebrew and Arabic pages; normalization v1 is frozen for English.

---

## 2. High-level design

### 2.1 Extension contexts

```
┌──────────────────────────── Chrome ──────────────────────────────┐
│ Toolbar button / keyboard command                                │
│        │                                                         │
│        ▼                                                         │
│  ┌──────────────────────────────┐       chrome.storage           │
│  │ Service worker               │◀────▶ local: profile, inventory,│
│  │ • Router (messages)          │       progress, consent        │
│  │ • Store (only writer)        │       session: activeGame      │
│  │ • Game coordinator:          │       sync: settings           │
│  │   inject on summon, re-inject│                                │
│  │   on each article via the    │──── opt-in telemetry ───▶ our  │
│  │   relay script, registered   │     (batched, anonymous)      endpoint
│  │   only during play           │                                │
│  │ • Commands, lifecycle        │                                │
│  └──────────────┬───────────────┘                                │
│                 │ scripting.executeScript (on demand) + messages │
│  ┌──────────────▼──────────── Wikipedia tab (game active) ─────┐ │
│  │ Page DOM (Wikipedia's; never modified)                      │ │
│  │   ▲ reads layout                                            │ │
│  │ ┌─┴──────────── Isolated world: game.js ──────────────────┐ │ │
│  │ │ Adapter → Level → Engine (no I/O) → Effects layer       │ │ │
│  │ │ Document layer (scrolls with the page): sprites, props, │ │ │
│  │ │   placeholders, world effects                           │ │ │
│  │ │ Screen layer (pinned): HUD, screen effects, input       │ │ │
│  │ └─────────────────────────────────────────────────────────┘ │ │
│  └─────────────────────────────────────────────────────────────┘ │
│                                                                  │
│  Other tabs: nothing, or the relay during a game                 │
└──────────────────────────────────────────────────────────────────┘
```

### 2.2 Who does what

| Context | Responsibilities | Must never |
|---|---|---|
| **Service worker** | Route messages; own saved state; keep the `activeGame` record; inject the game on summon; **register the relay while a game is active and re-inject the game when the relay reports that the game tab loaded an article** (ADR-016); handle the toolbar button and shortcut; migrations; batch and send opt-in telemetry | Keep state in variables (it's shut down when idle); register listeners asynchronously; listen to browsing events (`tabs.onUpdated` and the like), which would wake it during normal reading |
| **Game** (injected content script) | Everything you see and play: adapter, element classifier, level, engine, effects, rendering, input, audio, HUD; enforcing the page-action allowlist | Modify the page's DOM; write to `chrome.storage` directly; insert page HTML; trust anything from the page; trigger any page action outside the allowlist |
| **Options page** (after M3) | Settings, data export and delete, consent | Hold game logic |

### 2.3 Lifecycle

```
                     ┌──────────────┐
  summon ───────────▶│   Loading    │ service worker injects game.js;
  (or the active     │              │ game checks eligibility, builds the
   game tab loads    └──────┬───────┘ page model and the first level chunk
   a new article)           ▼
┌─────────────┐  Esc /  ┌──────────────┐
│   Paused    │◀───────▶│   Playing    │
│ loop stopped│ tab     │ loop running │
│ input freed │ hidden  │              │
└──────┬──────┘         └──────┬───────┘
       └──── dismiss / crash ──┴──▶ teardown: our layers removed
                                    (page was never modified)
```

**Injection is idempotent.** If `game.js` is injected into a document that already has a running game (for example, a page restored from the back/forward cache), the second injection finds the existing instance through a flag in the isolated world and simply resumes it.

---

## 3. Manifest

The manifest is generated by WXT. It should come out equivalent to this:

```jsonc
{
  "manifest_version": 3,
  "name": "__MSG_extName__",
  "description": "__MSG_extDescription__",
  "version": "0.4.0",
  "default_locale": "en",
  "action": { "default_title": "__MSG_actionSummon__" },    // no popup: a click toggles the game
  "background": { "service_worker": "background.js", "type": "module" },
  "permissions": ["storage", "scripting"],                   // frozen (ADR-014)
  "host_permissions": ["https://*.wikipedia.org/*"],         // frozen (ADR-014)
  // "optional_host_permissions": future sites only, requested in game (ADR-014)
  "commands": {
    "toggle-game": { "suggested_key": { "default": "Ctrl+Shift+X" }, "description": "__MSG_cmdToggle__" }
    // players can rebind at chrome://extensions/shortcuts
  },
  "icons": { "16": "icon-16.png", "48": "icon-48.png", "128": "icon-128.png" }
  // no "content_scripts": nothing runs on pages until summoned (ADR-005);
  // the relay is registered at runtime, only while a game is active (ADR-016)
  // no "web_accessible_resources": assets ship inside game.js (Section 5.10)
}
```

**The default shortcut, Ctrl+Shift+X** (Command+Shift+X on macOS; ADR-021, decision 9). Checked against three recorded lists in `tools/gates/shortcut.ts`:
- **MediaWiki access keys,** which Chrome fires with Alt+Shift: `. + = ,` and every letter except a. No default may use Alt on one of them (Alt+Shift+W watches the page). A unit test checks that every access key in the fixtures is on the list.
- **Chrome's Ctrl+Shift defaults** (Chromium's `accelerator_table.cc` and Chrome Help): A B C D G H I J L M N O P R T W, plus Delete, Tab, Page Up/Down, Enter, minus, plus, slash and Backspace.
- **Edge's Ctrl+Shift defaults** (Microsoft Support, "Keyboard shortcuts in Microsoft Edge"): B D E G I K L M N O P R T U V W Y, Delete and Tab; and redo and plain paste in text fields (Z, V).

X is on none of them. The "Default shortcut" gate in `pnpm gates` checks the built manifest the same way.

**Why:**
- **`scripting` + Wikipedia host access** let the service worker inject `game.js` on summon, and register the relay with `scripting.registerContentScripts` only while a game is active (ADR-016). No `tabs` permission is needed: the relay's message carries `sender.tab`.
- **No popup,** because `chrome.action.onClicked` only fires when the action has no popup.
- **No content scripts and no web-accessible resources.** Nothing of ours is on pages, and nothing sits at a URL a site could probe.
- **Telemetry needs no extra permission.** The service worker sends it with `fetch` to our endpoint, which answers with CORS headers that allow the extension's origin.
- **The required permissions are frozen** (ADR-014). An update that adds a permission with a warning disables the extension until each user accepts it. New sites go in `optional_host_permissions` and are requested in game with `chrome.permissions.request()` on a player's click. A CI gate fails the build on any change to the required set (Section 11.1).

---

## 4. Code structure

### 4.1 Monorepo

```
web-wizard/
├─ apps/
│  └─ extension/                 WXT project (thin shell)
│     ├─ entrypoints/
│     │  ├─ background.ts        service worker
│     │  ├─ game.ts              unlisted script, injected on demand
│     │  └─ options/             options page (after M3)
│     ├─ assets/                 sprites, sounds, fonts (bundled into game.js as bytes)
│     ├─ locales/                i18n message files
│     └─ wxt.config.ts
├─ packages/
│  ├─ protocol/   normalization, BlockRef/Anchor/Pos, anchor codec, distance metric,
│  │              message schemas, authority interface (shared with the server later)
│  ├─ sim/        engine: entities, systems, fixed step, combat rules, wizard
│  │              controller, physics wrapper (Planck). No DOM, no I/O.
│  ├─ content/    data only: spells, enemies, items, tuning, platform-density presets,
│  │              classifier rules, materials, inspect texts (in the Wizard's voice)
│  ├─ adapters/   wikipedia/: eligibility, page identity, content root, block
│  │              extraction (uses protocol), layout scanner (uses DOM),
│  │              element classifier, page-action allowlist (code, not data)
│  ├─ render/     document layer, screen layer, prop snapshot renderer, HUD
│  ├─ effects/    turns engine events into I/O: saves, messages, sound, telemetry,
│  │              command log
│  ├─ platform/   browser-API shims: messaging, storage client, asset decoding, audio
│  └─ test-fixtures/ saved Wikipedia pages (both HTML engines, scripts removed),
│                    golden outputs, recorded command logs
└─ tools/
   ├─ level-inspector/   draws platforms and blocks over a page (debug)
   ├─ tuning-panel/      live sliders for content values (dev builds only)
   └─ fixture-capture/   saves pages and revisions for tests
```

### 4.2 Dependency rules (enforced in CI)

```
apps/extension ──▶ adapters, render, effects, platform, sim, content, protocol,
                   tuning-panel, level-inspector (playtest build only)
effects ────────▶ platform, sim (event types), protocol
adapters ───────▶ protocol, sim (types only)
render ─────────▶ sim (types only)
platform ───────▶ protocol
sim ────────────▶ protocol, content (types)   ✗ DOM ✗ chrome.* ✗ clocks ✗ Math.random
protocol ───────▶ (nothing)                   ✗ DOM ✗ chrome.*
content ────────▶ (nothing)                   data + schemas only
tools/tuning-panel ─▶ content                 S1 playtest build only (owner decision D2)
tools/level-inspector ─▶ sim (types only)     S1 playtest build only
```

**The S1 playtest tools** are mounted by `apps/extension/lib/playtest.ts` only when the extension is built with `--mode playtest`; the production build drops them, and the gate "No playtest tools in production" (`pnpm gates`) checks that neither tool's marker appears anywhere in it.

**Test code** (`test/` and `e2e/` in any package or app) may also read `@webwiz/test-fixtures`.

**Enforcement:** a dependency-boundary lint rule plus `tsconfig` settings. `sim` and `protocol` compile without the DOM library. `sim` takes time only as `dt` and randomness only from a seeded generator passed in, so replays are exact on the same runtime.

### 4.3 Tooling

| Need | Choice | Why |
|---|---|---|
| Extension build | **WXT** | Vite-based; generates the manifest; hot reload; builds Chrome, Firefox, Edge and Safari from one codebase. For Firefox it writes `background.scripts` instead of a service worker, because Firefox doesn't support `background.service_worker`. Also automates store zips and submission. |
| Language | TypeScript 6.0, strict | TypeScript 7 (the native compiler) isn't supported by typescript-eslint yet; move when it is |
| Lint | ESLint with typescript-eslint and import-x | Also enforces the import rules (Section 4.2) |
| Workspace | pnpm workspaces + Turborepo | |
| Unit and replay tests | Vitest | Runs `sim`, `protocol` and recorded replays in Node |
| Browser tests | Playwright (Chromium with the unpacked extension) | |
| Schemas | Zod (or similar) | Messages, saved data, content JSON, remote config. Zod 4 runs with `jitless: true`, set once in `protocol`: otherwise it compiles parsers with `new Function`, which the no-eval rule forbids (Section 10.1). **Zod stays out of `game.js`:** the service worker validates every message, and page-derived values in the game (identity) use small hand-written guards exported by `protocol`. `protocol`'s default entry has no Zod at all (types, guards, normalization, hashing, the codec, the authority); the schemas live in a separate `@webwiz/protocol/schemas` entry that only the service worker imports (`background.ts` and `lib/sw/`), enforced by the lint boundary. A test runs every guard against its schema on systematic mutants and requires them to agree. Zod's unused code-generation path still ships as text in `background.js`; the unlisted store submission in week 4 tests whether review objects (Section 15) |
| HUD | Preact, or vanilla TypeScript | Small; works inside a shadow root |

**Lock-in note:** WXT only touches `apps/extension`. Every package is framework-free, so switching build tools would mean rewriting a thin shell, not the game.

---

## 5. Inside the game (content script runtime)

### 5.1 Layers

```
┌────────────────────────────────────────────────────────────┐
│ Input (keyboard, pointer)                                  │
├────────────────────────────────────────────────────────────┤
│ Engine (packages/sim): step(state, commands, dt)           │
│   → { state, events }, fixed 60 Hz, no I/O                 │
├──────────────────────────┬─────────────────────────────────┤
│ Level (geometry):        │ Effects (packages/effects):     │
│ platforms per density    │ saves via the service worker,   │
│ setting, solids, spatial │ sound, telemetry counters,      │
│ index                    │ command-log ring buffer         │
├──────────────────────────┴─────────────────────────────────┤
│ Renderer: document layer (world) + screen layer (HUD)      │
├────────────────────────────────────────────────────────────┤
│ Wikipedia adapter: eligibility, identity, content root,    │
│ block model, layout scanner                                │
├────────────────────────────────────────────────────────────┤
│ Platform bridge: messages, storage subscription, assets    │
└────────────────────────────────────────────────────────────┘
```

### 5.2 Start-up

1. The service worker injects `game.js` into the tab. That happens on the toolbar button or shortcut, or automatically when the active game tab finishes loading a new article (Section 7.3).
2. **Idempotency check:** if a game instance already exists in this isolated world, resume it and stop here.
3. **Eligibility:** main-namespace article in normal view. MediaWiki marks the namespace on `<body>` (for example, an `ns-0` class), and view modes carry action classes. The exact selectors live in the adapter and are verified in spike S4. If the page is ineligible, show a short toast and exit cleanly. **Edition:** Season 0 plays on the English edition only (`isSupportedEdition` in the adapter: `en.wikipedia.org`); on any other edition the game shows a toast from the locale file (`toastOtherEdition`, on its own host in a closed shadow root, gone after 4 s or on page hide) and exits without starting, so the page stays byte-identical. The required host permission still covers every edition (ADR doc, ADR-014); the game turns other editions away itself. *As built (M1, plan P5; ADR-024, decision 7): superseded. `isEligiblePage` accepts any page in normal view (`mediawiki` and `action-view` on `<body>`), every edition, every namespace, both skins; `isSupportedEdition`, `SEASON_EDITIONS` and its toast are gone. Special pages stay ineligible: their page ID is 0 and `PageRef` requires one (a format change decision 7 rules out), pending a ruling. Words are segmented in the text's language (the element's nearest `lang`, which ends at `<html lang>`); a right-to-left text prop keeps `dir: "rtl"` in its style (additive). On an edition outside `GOLDEN_EDITIONS` (`["en"]`, `adapters/wikipedia/anchors.ts`) an anchor resolves at most medium. Focus moving into a page input releases the keyboard (a held key stops). `anchorAt` skips blocks laid out but not shown (\`visibility: hidden\`): Vector's closed menu items overlapped the content and won grabs outside the article (found by P5's category test, a P4 bug). Fixtures: `pnpm capture --other --engine legacy [--lang <edition>]` saves pages to the manifest's `others` list (Hebrew, Japanese, German, a talk page, a category), outside the goldens, S11 and the start-up limits.* *As built (M1, plan K2; ADR-024, amendment 1): special pages are eligible and play with no page identity (no saves, ghost runs or anchors); those on `CLOSED_SPECIAL_PAGES` (`content`) show `toastPageClosed` and the game doesn't start. Fixtures: `pnpm capture --special` saves `specials/en/`, outside the goldens, S11 and the start-up limits.*
4. Request `game.ready` from the service worker. It returns the `activeGame` record (spawn hint, health, quest step), settings and consent.
5. Build the page identity, the block model (near the viewport first), the first level chunk, and both layers. Then start the loop.

### 5.3 Page identity

The key is **language + page ID + revision** (ADR-001 layer 1).

| Source | How | Notes |
|---|---|---|
| **Primary:** the page's inline config | MediaWiki writes a config object into an inline `<script>` in the page head, including the article ID and revision ID. The isolated world can read the script element's *text* (it can't read the page's JavaScript variables) and parse those fields | Fast, no network. The format is undocumented, so the parser must fail safely. Verify in S4. **Found 2026-12-02:** anonymous views now carry `"wgRevisionId":0`; the displayed revision is then the URL's `oldid` if present, otherwise `wgCurRevisionId`. With `diff` or `direction` in the URL the page shows another revision than `oldid` names, so the identity reads as unavailable there. |
| **Fallback:** Wikipedia's API | Same-site `fetch` to `/w/api.php` (`action=query`, `prop=info`, redirects resolved), sending an `Api-User-Agent` header that identifies the extension, as Wikimedia's User-Agent policy asks of browser scripts | Documented. Returns the page ID of the redirect *target* (ADR-001). |

### 5.4 Block model

- **Built with `protocol/normalize`,** following ADR-001's rules exactly. The adapter converts the content root into `protocol`'s DOM-free tree (`NormNode`), with each element's reference attached so blocks point back to their elements; `protocol` itself never touches the DOM.
- **Two runtime references:**
  - **Live work** (rescans, keeping the wizard on the same word) uses direct element references plus a normalized-text map. That's cheap.
  - **The full `BlockRef`** (53-bit hash, copy number, section, position, quote) is computed **lazily**, only when something needs a durable anchor: a saved item now, network messages later. Crash reports never include anchors (Section 10.3). That keeps ADR-001's format without paying for it every frame.

```ts
type Block = {
  localId: number;                 // index in source order
  kind: "p" | "heading" | "li" | "caption" | "cell" | "quote" | "figure" | "infobox-row";
  el: Element;
  text: string;                    // normalized
  textMap: TextSegment[];          // normalized offsets ↔ (Text node, DOM offset)
  ref?: BlockRef;                  // computed on first need, then cached
};
```

#### 5.4.1 Element classifier and profiles (ADR-010)

**Every element the wizard can touch gets a profile.** The classifier maps a DOM element to a profile using declarative rules in `content` (tag, role, Wikipedia class patterns → kind and material). It works **on contact**: an element is classified the first time the wizard touches, targets or hits it, and the result is cached in a `WeakMap`. Nothing is classified up front, so pages with thousands of elements cost nothing extra.

```ts
type ElementProfile = {
  kind: string;                 // "paragraph", "heading", "image", "list", "table", "link",
                                // "code", "quote", "button", "audio", "unknown", ...
  material: Material;           // drives tier-2 behavior and sounds
  geometry: "platform" | "solid" | "ladder" | "inline" | "none";
  abilities: Ability[];         // tier 2, e.g. "liftable", "breakable", "climbable", "tearable"
  pageAction?: PageActionKind;  // tier 3, only if the allowlist permits it (Section 5.13)
  inspectKey: string;           // which inspect text to show
  stableKey?: string;           // e.g. "ui:search" for interface elements (ADR-001 BlockRef.key)
};

type Material = "paper" | "stone" | "glass" | "wood" | "rope" | "rune" | "echo" | "switch" | "crate";
```

**Built, minimal (slice 3c):** `adapters/wikipedia/classifier.ts` with the rules in `content/classifier.ts`. Rules match tags; the first rule naming a tag wins; profiles are cached per element. A rule's `lift` says what a grab takes: the element (headings, images, links) or the single word under the point (paragraph text, `p` and `dd`; word boundaries from `Intl.Segmenter`). `liftableAt(reading, classifier, root, point)` returns the innermost liftable element under the point, with its box, text and source anchor (ADR-008), or null. Only what the reading holds is liftable: text normalization skips (citation markers, edit links, navigation) never is, and neither is an image no block holds (a multi-image template isn't a block in normalization v1). **A known gap for Season 0** (week 6, answer 4): reconsidered in M1 if playtests want those images; a `NORM_VERSION` bump before Season 1 is allowed through the freeze note (ADR doc, ADR-001). An image's source is a box anchor on its figure block. Checked on every full-page fixture in Chromium (`e2e/classifier.spec.ts`).

**As built, tier 1 (M1, plan C):** a rule matches by tag, Wikipedia class (any of `classes`) and ARIA `role`; rules without tags match any element, and the first match in rule order wins (class and role rules come first: edit links, citation markers, math, infoboxes, navigation boxes, notes). Every kind in the starting-materials table has a rule, as do inline text, table parts, figures, media, MathML, SVG, layout containers and markup that's never drawn (`style`, `link`, `meta`). Kinds whose material comes after M3 (lists, tables, code, quotes, controls) are **crates until then**, keeping their own kind and inspect key, so reactions (plan E) need effects for the four MVP materials and crates only.

**The three tiers:**

| Tier | Who gets it | What it means |
|---|---|---|
| **1** | **Every element**, including unknown ones | Presence (from `geometry`), a visual reaction when hit (wobble or glitch, drawn in our layer), and **inspect** |
| **2** | Elements whose material grants abilities | Game behavior by material; the starting set is below |
| **3** | Only elements whose page action passes the allowlist | A real effect on the page: navigation, a local toggle, playing audio |

**Starting materials** (the MVP ships the first four; the rest come after M3):

| Element | Material | Plays as |
|---|---|---|
| Paragraph | paper | Platform (per density preset); later tearable |
| Heading | stone | Heavy prop; platform |
| Image | glass | Liftable; later shatters and heals |
| Link | rope | Touch to travel (Section 5.11) |
| List | wood | Later a ladder (`climbable`) |
| Table | wood | Solid; later breaks into crates |
| Code block | rune | Solid; later a spell surface |
| Quote | echo | Platform; later repeats sounds and spells |
| Button | switch | Solid; may get a page action (allowlist) |
| Anything unknown | crate | Solid if it has a box, otherwise inline; can be lifted as a labeled crate |

**Inspect** is the teaching hook. Pointing at an element and pressing *inspect* opens a small HUD card with:
- the element's tag (`<table>`, `<a>`, `<figure>`)
- a one-line explanation in the Wizard's voice, from `content/inspect` (written with the writers room, for example: "That's a `<table>`. In 2004 we used these for page layout. It was a crime.")
- for curious players, a read-only "view source" with the tag and a few key computed CSS properties

**As built, inspect (M1, plan D):** the card is on the screen layer: the tag, one line from the locale (`inspect_<inspectKey>` once the writers room's texts arrive; until then `inspectFallback_<material>`, one per material), and four computed properties (`display`, `font-family`, `font-size`, `color`), all set with `textContent`. A polite live region (`role="status"`) announces the tag and the line.

**As built, hit reactions (M1, plan E):** the physics wrapper reports a hit when a flying prop's contact with a platform it lands on, or with a solid, begins at `hitSpeedMin` (150 px/s, `content/props.ts`) or faster, with the point it touched; a tumbling landing on the same platform or solid within 15 steps is the same hit, and the walls make none. In the task after the frame, at most 4 hits per frame (`content/reactions.ts`) are mapped to an element (`adapters/wikipedia/hits.ts`): a platform's point, 2 px below its line, through the reading's caret mapping to the innermost element holding that text; a solid's to the scan's outermost `figure`, `table` or `pre` over its box (with visible surfaces, to the element that drew it, Section 5.5). A plain inline wrapper (classified `text`: a `span`, `b`, `i`) gives way to the element around it, so a heading's headline span reacts as the heading; links, code, citations and formulas react as themselves. The element's material picks the effect (paper wobbles, rope sways, stone shakes off dust, glass glitches, a crate thuds; later materials play as crates), drawn over its box (an inline element's line box nearest the hit) from a pool of 8 in the document layer. With reduced motion, each effect is a still outline that fades. A crouch tapped together with the grab key (both in one frame) now drops, as the key held at the press counts. *(P1: superseded; there are no combos, and R puts down.)*

Inspect never changes anything, so it's safe on every element, including interface elements and ones the allowlist blocks.

### 5.5 Level geometry and platform density

**World units:** CSS pixels in **document coordinates**, the same space the document layer is drawn in. Engine positions map 1:1 to `transform` values, with no conversion each frame.

**Platform density is a setting** (`content/platformDensity`). Spike S1 picks the default:

| Preset | Platforms | Expected feel |
|---|---|---|
| **A: every line** | One one-way platform per line of text (from `Range.getClientRects()`) | Fine control, but falls are short (lines are ~22–26 px apart and the wizard is 44 px tall) and dense text feels like stairs |
| **B: block tops** | One platform per paragraph, heading or list *top edge*; text inside a block is open air | Big readable jumps and falls; paragraphs become ledges |
| **C: lines, fall-through at speed** | Every line, but a falling wizard passes through lines while above a speed threshold | Walk along sentences, but falls feel real |

- **Every platform keeps `{ blockId, charStart, charEnd }`,** in all presets. In preset B the range covers the whole block.
- **Every element's geometry comes from its profile** (Section 5.4.1): text blocks become platforms per the preset; images, figures, the infobox, tables, code blocks and buttons become solid boxes; inline elements inside text (links, words) ride on their line's platform and are reached by touch.
- **The scan stays inside the article for the MVP.** Interface elements (header, sidebar, footer) come after M3, with stable names instead of text hashes.
- **Moving platforms (after M3):** sticky and fixed elements, such as Wikipedia's sticky header, move with the screen rather than the article. Their geometry gets a `viewportAnchored` flag and is shifted by the scroll offset on every scroll event.
- **Spatial index:** a uniform grid hash with cells of about 256 px.
- **The Level is the single source of geometry.** The wizard controller and Planck's static bodies are both derived from it, never built separately.

**When to rescan:** the triggers are unchanged from v0.1:
- resize, zoom and devicePixelRatio changes
- `ResizeObserver` on the content root and figures
- image `load` events
- `MutationObserver` on the content root
- fonts finishing loading
- Wikipedia appearance classes changing on `<html>`

**Rescan rules:**
- **As built (slice 2):** triggers settle for 150 ms. A layout change (resize, zoom, `ResizeObserver` on the content root, image `load`, `document.fonts` finishing, a `class` change on `<html>`) re-measures the same blocks. A content change (a `MutationObserver` on the content root: nodes or text) re-reads the text first: the scan stops reading at once, since its text nodes may be stale, and a new scan starts once things settle. Either way the old level stays in play until the new one is complete. After a re-measure the wizard goes back on the same character (`reanchor`); after a re-read it keeps its position and lands again, since block numbers may have shifted.
- Layout reads are grouped together.
- ≤ 2 ms of scanning per frame.
- Anchored entities re-place themselves onto the same word afterward.
- The document layer is resized to the document's scroll size whenever that changes.

**As built (F0 week 2, `adapters/wikipedia/layout.ts`):**
- **Input:** `toNormTree` turns the content root into `protocol`'s tree (only `href` is copied of the attributes); `normalize(…, { spans: true })` gives each block a span per text node mapping DOM offsets to normalized offsets (ADR doc, ADR-001, "Offset map"). This is the block model's `textMap` (Section 5.4).
- **Lines:** per text node, `Range.getClientRects()` gives one box per line, and a binary search over character boxes finds the offset where each line starts. Collapsed whitespace has an empty box and counts on the line of the visible character before it, as the browser hangs it. Fragments are grouped into lines **in reading order**: a fragment starts a new line only when it begins left of the line's right end and its middle is below the line. Subscripts and stacked super/subscripts (chemistry templates such as HCO₃⁻) stick out of their line without starting a new one, and a line's top is the top of its widest fragment.
- **Platforms:** presets A and C give one `line` platform per line; the character ranges are contiguous, from 0 to the block's length. Preset B gives one `block-top` platform spanning the **first line**, because text beside a float wraps short and a wider edge would run under the float. A block whose text NFC changes has no spans, and gets a top-edge platform from its content's line boxes. As a last guard, every platform is cut where a solid crosses it, keeping the widest piece.
- **Solids** (until the classifier of Section 5.4.1 lands in slice 3): the outermost `figure`, `table` and `pre` elements in the content root. Text inside them and figure blocks get no platforms.
- **Incremental (ruling 4 on the week 2 report):** the scan is one queue of small units: reading the text a block at a time (`createNormalizer` in `protocol`, resumable, pausing every 32 elements, over a tree converted lazily from the DOM); finding the solids, one element at a time; placing the text blocks, one at a time, then sorting them nearest the viewport first; then measuring, **one line at a time**. Budgets: **8 ms a frame before the game is playable, 2 ms during play.** The scan runs in a task posted right after each frame, once the browser has laid the page out, so its reads never pay for a pending layout. Every read is turned into document coordinates when taken, so a scroll between frames can't shift half a block.
- **How a frame plans:** it ends when the next unit wouldn't fit before its plan. During play the plan is a fixed 1.5 ms of the 2 ms budget. Before playable it's the budget minus a reserve for pauses (the largest recent one, at most half the budget), because minor garbage collections land in about one loading frame in two (Chrome trace: 14 per summon on Photosynthesis, up to 2.7 ms). The first unit of a frame always runs, so the scan always moves. Before playable, a frame also ends as soon as enough is measured to play (asked each time a block finishes), so the units counted before playable are the work needed, the same on every machine (week 6).
- **The ruling 3 stall (found in week 4):** the play plan used to be "twice the budget minus the largest pause seen", to keep single frames under the old 2× cap. On a slow machine a pause over 4 ms made that negative, every frame ran one unit, and the first scan of Photosynthesis took 18–44 s at a 4× CPU slowdown (about 1 s normally); CI's slower machine sometimes crossed that line. It had nothing to do with restarts: the new restart counter read 0 in every run. With the fixed play plan, the same scan takes 4–6 s at 4× and 0.8 s normally.
- **Liveness:** rescan triggers settle for 150 ms; restarts are at least 500 ms apart, and a trigger never postpones a restart already pending, so a stream of triggers can delay a scan but not starve it. A layout rescan keeps every block whose box didn't move: its platforms are reused, not measured again (a preset switch measures everything). The game status counts rescan requests by trigger and restarts, and the e2e tests bound them.
- **Work counters (ADR-017):** each frame reports the units it ran and its layout reads; the hard per-frame check counts these, not time. A frame also has a work budget, the same on every machine: it stops before a unit once it has used 600 layout reads or 750 elements walked during play (1,800 and 3,000 before playable), so it ends within that plus the unit in hand, under the gate's 800 and 2,200. Bounded by the clock alone, a faster machine fit more cheap reads into its 1.5 ms: one CI frame read 815 (the placement pass reads one element box per unit, about 2 µs). A fake-clock test runs the same scan at two speeds and requires the same frames, read for read.
- **Measured** (8 pooled summons of Photosynthesis, 1280 × 800, locally, with the partial scan): before playable, p95 6.4–7.0 ms over 52–62 frames; during play, p95 1.5–1.6 ms over 830–1,400 frames; worst frames 7.2–8.8 ms and 2.8–3.7 ms; 8 of 8 runs passed. Before the partial scan, 1 run in 10 had a play frame of 5.7 ms (a pause over 4 ms): the residual risk. Photosynthesis has 285 text blocks and 1,034 line platforms in preset A. `contentEmPx` is the first paragraph's font size. Changing the preset rescans every block.
- **Partial scan before play (ruling 3, built in week 3):** blocks are measured nearest a focus first: the viewport's middle at the summon, then the wizard (re-aimed when it moves a quarter screen). The scanner reports the band around the focus where every block is measured. The sim starts once that band covers the viewport plus one screen above and below; until the first scan is complete, newly measured platforms join the level in play each frame (`Level.addPlatforms`, existing ids unchanged), and a wizard whose box leaves the band waits until the scan catches up. Rescans (resize, preset, content) work the same way: they measure around the wizard first, and the new level replaces the old one once it covers the viewport and a screen around it, then grows; until then the wizard plays on the old level. (Keeping the old level until the whole page was re-measured left the wizard on stale platforms for seconds at the play budget.) Measured: Photosynthesis playable after ~90 ms with 42 of 285 blocks measured (305 ms when the whole page came first; 560 ms in CI under ruling 4's slices, over the 500 ms budget).
- **Image loads:** an image that loads restarts the scan only if its size isn't fixed in the markup; Wikipedia's images carry `width` and `height`, and in CI, real image loads kept restarting a rescan that never finished.
- **Positions (ruling 2):** after a content change the wizard may keep its pixel position locally, but every stored or sent position resolves by `fp` + `occ`, never by block number; `protocol`'s schemas and guards refuse block numbers in positions (tested).

**As built, visible surfaces (M1, plan C; S1 round 1, ruling 1, which amends this section and ADR-010):** geometry comes from what the page draws, not from tags. Preset A is built this way and is the default (`content/tuning.ts`); B and C keep the tag-based geometry above as a future **semantic mode**, selectable in the tuning panel (`geometryOf` in `adapters/wikipedia/layout.ts`).
- **Text:** one surface per line fragment, at the top of the glyphs (the text's content box from `Range` rects, not the line-height box), ending where the text ends. A line splits where a gap wider than its height opens, and between table cells; narrower gaps hold something drawn (an external-link icon, a citation marker the reading skips) and are bridged, so an infobox's label and value are separate surfaces. Text placed off the page (screen-reader-only text) gets none. Text inside tables, figures and code now gets surfaces too. Notices (`ambox`) and cells holding only citations or styles have no surfaces because the reading skips their text, as before.
- **Boxes:** replaced elements (`img`, `svg`, `video`, `audio`, `canvas`, `iframe`, `object`, `embed`) are solids. Block-level elements with a visible background or border (computed style, read only for block-level candidates, in batches of 8 per unit, each read counted as a layout read within the scan's work caps) become solids when they hold no text; around text, each visible border side becomes a thin solid (at least 1 px), and a background alone adds nothing, so the text stays walkable. `hr` and table rules are thin solids the same way. Thin solids that touch along a line are merged. *As built (E3, ADR-023 decision 4):* after merging, thin horizontal lines (≤ 4 px tall, wider than tall: `hr`, a heading's bottom border, table rules, a frame's top and bottom) become one-way platforms of kind `rule` along their top edge (`blockId` −1, no characters, no ground anchor), jumpable from below. Thin vertical lines and thicker boxes stay solids. A prop hitting a rule reacts as the element that draws it. Grouping elements that draw nothing (`p`, `div`, `section`) have no geometry.
- **Ink, not the font's box (architect, 2026-12-29, owner playtest 12-30):** big text is trimmed to its ink, so Jay and the words that land on it stand on the letters.
  - **What gets trimmed:** a text run whose content box is at least `inkTrimMinPx` tall (24 px, data in `packages/content`), so headings and display text.
  - **How:** the scan reads the computed font of the run's element (one read per element, counted in the scan's units). It measures the run's own rendered text with `OffscreenCanvas` `measureText` (`actualBoundingBoxAscent` and `actualBoundingBoxDescent`), applying `text-transform` and `font-variant-caps` first. At most 256 runs per scan, cached per font and string.
  - **Where the surface goes:** the line's surface moves down from the rect's top to the ink's top. A loose word's box is trimmed at the top and bottom, and its mass follows the trimmed box.
  - **When the rect is kept, as before:**
    - runs under the threshold, so body text keeps its geometry unchanged;
    - no `OffscreenCanvas`;
    - a font that `document.fonts.check` says isn't loaded yet;
    - past the 256-run cap.
  - **Errors go upward:** a surface may float, never sink into the ink.
  - **Unchanged:** normalization, anchors, offsets, saved data, the reading, and the caret and hit mappings, which keep the rects.
- **Cuts:** a surface is cut wherever a solid crosses it, keeping every piece at least 4 px wide (semantic mode keeps only the widest).
- **Tags still decide material and abilities** (Section 5.4.1). A hit on a solid maps to the element that drew it (the scan keeps each solid's element), and a wrapper that means nothing (a `container`) around a single element gives way to that element (edit links beside it don't count), so a hit on the rule MediaWiki's `div.mw-heading` draws under its `h2` reacts as the heading.
- **Measured** (start-up, 5 runs, locally): the median of the slowest fixture rose from 264 ms to 462 ms (Hebrew alphabet; United States legacy 349 ms, Mount Everest 306–328 ms), every fixture within its unit limit. S1 round 2 compares glyph-trimmed lines with per-word segments. *As built (group 3 bisect; the architect's ask on the group 2 report):* that 462 ms was measured before C was finished. Measured back to back on one machine (start-up project, one worker, median of 5), C alone carries the whole rise: Hebrew alphabet 107–110 ms → 528–602 ms, United States 235–308 → 356–417, Emoji 91–103 → 203–213, Photosynthesis 78–81 → 150–233. Every merge from C to E2 (#66 to #73) is flat within noise (Hebrew 501–583 ms). Gap bridging (#70) and E2's text pieces (#73) cost nothing measurable. The cause is the boxes pass: a computed style for every replaced and box candidate, and a bounding rect for each one that draws. It takes 24–97 ms before playable on the full-page fixtures (Hebrew 97 ms of 163 ms of scan work, Mount Everest 57–64, Chinese characters 55, United States 43–61, Emoji 30, Photosynthesis 24–26, Pythagorean theorem 24–25). That is 37–60% of the scan's work on those pages. A unit costs 0.08–0.19 ms there, against 0.01–0.03 ms for a normalization unit. Units undercount it: Hebrew's units before playable went from 5,230 to 5,914, and its layout reads from 585 to 8,334. Its uneven units also keep the frame plan's pause reserve near its cap (half the 8 ms budget), so a loading frame does about 4 ms of scan: Hebrew's 163 ms of work took 40–42 frames (8 before C). The gate is unchanged until the architect folds this work into units and sets the limits.

### 5.6 Engine

```ts
// packages/sim: no DOM, no I/O, no clocks, no Math.random
function step(state: World, commands: Command[], dt: number): StepEvent[];
```

- **One accepted exception to "no clocks" (week 6, answer 3):** Planck's `World.step` reads `Date.now` to time itself for Planck's own profile. Nothing reads that profile and it never reaches the simulation; a `sim` test runs the same seeded throw with `Date.now` stubbed to a constant and requires an identical trace. Our own `sim` and `protocol` code still reads no clock (lint).
- **What "no I/O" means here.** Planck's world is a mutable object, so the engine isn't functionally pure. It's pure in the sense that matters: no side effects outside its own state, and given the same level, seed and commands it produces the same result on the same runtime.
- **Loop:** fixed 1/60 s timestep with an accumulator, capped at 5 substeps per frame. Drawing interpolates between steps. Pause on tab hidden, Esc or page fullscreen.

**System order:**
1. Input → commands
2. Controller
3. Abilities
4. AI
5. Physics
6. Collisions
7. Combat
8. Health
9. Camera intent

**Events out:** for example `ItemPickedUp`, `ItemDropped`, `Damaged`, `Died`, `LinkUsed`, `SpellCast`, `PropHealed`. The **effects layer** turns them into saves, sounds, HUD updates and telemetry counters. The engine itself never touches the outside world.

**Command log:** the effects layer keeps a ring buffer of the last ~60 s of commands, plus periodic engine snapshots. It's cheap from day one, and it's the base for clips and replays later. It also makes crash reports reproducible.

**As built (F0 week 2, slice 2):**
- **`fixedSteps(accumulator, elapsed)`** in `sim/loop.ts` does the loop's arithmetic: the caller owns the clock. After a stall beyond 5 steps, the backlog is dropped (keeping the phase), so a hidden tab or long task never comes back as a burst. *As built (R4; external review 2026-12-30, finding 7):* the steps are counted once, and the remainder is taken from that count, clamped to [0, `FIXED_DT`); the cap limits only the steps run. Before, taking `acc % FIXED_DT` again after the cap could leave almost a whole step, which the next frame ran with no time. `sim/test/loop.test.ts` sweeps n/60 s for n = 1…600 (±1e-12) and normal frame rates, and checks steps, remainder and alpha.
- **`apps/extension/lib/play.ts`** runs the loop: each animation frame scans within its budget, runs the steps (commands go to the first step of a frame), draws the wizard interpolated between the last two steps, and lets the camera nudge. Every frame runs inside the crash teardown. The loop stops while the tab is hidden and resumes with a fresh clock.
- **The sim starts once the first scan is complete,** so the wizard never falls through platforms not scanned yet. Measured summon → playable: 248–305 ms on Photosynthesis (285 blocks), 8–46 ms on the others; the budget is 500 ms. Until then the wizard waits where it appeared.
- **The command log** is `createCommandLog()` in `effects`: 1,024 entries `{ f, c }`, enough for 60 s of input changes and the crash report's cap. Engine snapshots come with replays.

### 5.7 Wizard movement controller

The rules are unchanged from v0.1:
- an axis-aligned box of 54 × 44 px (`wizardWidth` × `wizardHeight`). *As built (M3, the owner's ruling):* the box is his feet. Jay is drawn 220 px tall on it, so lines of text still fit him; the camera and his reach use the drawn body (`jayBody`), and hanging, his drawing moves so his hands meet the corner. It was about 18 × 44 px. *His drawing reads the world (M3), for presentation only, nothing back into the sim:* each foot on what's under it (`floorProbe` in `lib/play.ts`: the level's lines, box tops and prop edges, once a frame), his legs reaching for the surface he falls toward, a landing sink as deep as the fall was hard, a lean with his acceleration, his hands on the wall where it is, and his head turned toward the outlined target ahead of him.
- coyote time, jump buffering and variable jump height
- one-way platforms; down + jump drops through
- box collision with solids
- a ground anchor `{ blockId, charOffset }` that re-places the wizard after a rescan
- not a physics body, because rigid-body characters feel floaty and snag

**Addition:** in **preset C**, a falling wizard ignores line platforms while its fall speed is above `fallThroughSpeed` (tunable).

**As built (F0 week 2, `packages/sim`):**
- **Commands** are discrete input changes, so the command log stays small and replayable: `{ t: "move", x: -1 | 0 | 1 }`, `{ t: "jump", down }`, `{ t: "crouch", down }`. Events so far: `jumped`, `landed`.
- **The Level** (`buildLevel`) holds platforms (`line` or `block-top`, each with `blockId`, `charStart`, `charEnd`), solids, the page's size and `contentEmPx`, behind a 256 px grid index. Down + jump on a solid or the page bottom does nothing.
- **Tuning** (`content/tuning.ts`): the density preset, the wizard's size, run speed and accelerations, gravity, jump speed and cut, maximum fall speed, coyote time, jump buffer and `fallThroughSpeed`. The starting values are placeholders for S1 to settle.
- **`reanchor(world, level)`** swaps in a rescanned level and puts a standing wizard back on the same character; if the block is gone, the wizard keeps its position and falls.

**As built, S1 round 1 tuning (M1, ruling 3):**
- **Falling is heavier than rising:** gravity times `fallGravityMultiplier` (1.7) while the wizard moves down or hangs at the apex.
- **Run-up:** holding a direction starts at `walkSpeed` (220 px/s) and reaches `runSpeed` (290 px/s, +32%: "about 30%" on the panel slider's 10 px/s steps) over `runRampTime` (0.4 s). Releasing or turning round starts the run-up again; it counts in the air too.
- **Down alone drops through** the line the wizard stands on, once per press: holding Down doesn't fall through the next line. Down + Jump still drops and never jumps (*as built, M2 B2:* ADR-025 decision 4 reverses this; on the ground a jump pressed in the same step beats the drop). A solid or the page bottom holds the wizard. Down with the grab key (both at once) still lets go of a carried prop with no throw, and the wizard drops too when on a line.
- **Air jumps:** `airJumps` (default 0, 0–3 in the tuning panel) extra jumps before landing again; 1 is a double jump. *As built (M2 B3, ADR-025):* the default is 1, a double jump; the controls card lists "Double jump" on the jump keys. Tests: `sim/test/double-jump.test.ts`; the default in `apps/extension/test/tuning-defaults.test.ts`.
- **As built (M2 B1, ADR-025): wall slide and wall jump.** A wall is a solid's side or the level's left or right edge; text lines, one-way platforms and props aren't walls. In the air, holding toward a wall that touches the wizard's side sets `wizard.wall` (−1 or 1) and caps the fall at `wallSlideSpeed`; a rise along it isn't slowed. A jump then kicks off at `wallJumpAngle` above the horizontal and `wallJumpSpeed`, away from the wall, and gives the air jumps back. For `wallJumpLock` seconds after, sideways input is ignored and that wall can't be caught again; the opposite wall can, so a shaft is climbed by alternating. Landing ends the lock and the wall's coyote time, and so does a ground jump for the coyote time. Coyote time and jump buffering apply: a jump within `coyoteTime` of letting go still kicks off, and a press buffered before reaching the wall fires on contact (when no air jump spends it first). Ground jumps come first, then wall jumps, then air jumps. All four values are tuning with panel sliders (defaults 160 px/s, 760 px/s, 60°, 0.12 s). Tests: `sim/test/walls.test.ts`, including a wall-jump chain up a 300 px shaft. Since B2 the wall is `contact` `{ kind: "wall", side, surface }` (ADR-025, decision 4) rather than `wizard.wall`.
- **As built (M2 B2, ADR-025): ledge grab, on decision 4's representation.** The wizard's state is `contact` (ground, wall, ledge or air, one at a time, ground over ledge over wall), `posture`, `locomotion` and `hands`, with the timers beside them as numbers. A ledge is a solid's top corner, or a line or rule's own end with no other surface at its height within the wizard's width beside it; a hole's cut edges aren't ledges. Falling (never rising), with his side within `ledgeReach` of the end and his top crossing its top in the step, and not holding down or within `ledgeLetGoLock` of letting go, he catches it: he hangs beside it, top level with it, still, and the air jumps come back. He needs room to hang beside it and to stand on it. While hanging, W (or a press buffered before the catch) climbs onto the surface and the step reports `landed`; S lets go and starts `ledgeLetGoLock`, and beats W in the same step; A and D do nothing. Each step finds the ledge again; if its surface went (a grab's hole), he falls without coyote time. On the ground W beats S in the same step. Moving him by hand clears every contact and lock. Defaults 10 px and 0.25 s, with panel sliders. Tests: `sim/test/ledges.test.ts`, `pairwise.test.ts`, `review.test.ts`, `legal.test.ts`. *As built (B2 review rulings, ADR-025): a hole at least as wide as the wizard has a ledge at each cut end (B2-04); pressing away from a ledge's side doesn't catch it (B2-02); a fresh jump press always counts, with no buffer too (B2-01); a ledge is its element and edge (`edge`; solids and rules carry the scanner's `source`), followed through a reflow and dropped if a different element takes its place (B2-05); the hang has a pose and the climb is drawn over 80 ms without delaying input (B2-06); props have no ledges until B6 (B2-03). Tests: `sim/test/b2-review.test.ts`.* *As built (R4; external review 2026-12-30, finding 9): the `source` numbers' element map holds weak references, and each full scan prunes those whose element is gone (collected or out of the document) once it finishes; an element that comes back keeps its number. The game's teardown resets both maps (`resetSources`). Tests: `adapters/test/sources.test.ts`, and the scanner's "prunes dead source references".*
- **As built (M2 B4, ADR-025): sprint, crouch and slide.** Shift held sprints at `sprintSpeed` on the ground, standing, and a jump from a sprint or a slide keeps it in the air until landing. C held crouches: the box is `crouchHeight` tall with the feet in place, and the walk is `crouchSpeed`; he stands again on release only where neither a solid nor a line is over his head. C while sprinting (faster than `crouchSpeed`) slides: steering ignored, slowing by `slideFriction` to a crouch, or stopping at a wall. Jumping from a crouch needs room for no solid only. In the air he always stands. New commands `sprint` and `low` (protocol, guards and the crash schema); controls rows Sprint, Crouch and Slide ("Shift + C"). Tests: `sim/test/sprint-crouch.test.ts`, `pairwise-b4.test.ts`.

### 5.8 Props: grab, carry, throw

**Physics (Planck.js):**
- 32 px = 1 m
- static bodies derived from the Level near active props (≤ 300)
- one-way contacts through `pre-solve`
- thrown props are `bullet` bodies (continuous collision detection)
- sleeping on; ≤ 150 dynamic props (raised from 30 by the physics plan's budget ruling, P1; live pieces count)
- **Live pieces (physics plan P1, `docs/plans/physics.md`, under its laws L1–L8):** the plain words within 260 × 120 px of the wizard (≤ 60) are compound bodies, one per run of words on a line, one fixture per word, each word attached to the page on its own. Grabs and breaks claim the page's text through one ledger, synchronously; a word that breaks off keeps its body and its hole opens in the same step. A kick, a judged hard landing (270 px) and a thrown prop strike them as records along a path: impulse along the contact normal at the contact point, the first thing on the path taking it. Walking and jumping never strike. A piece in use never heals; idle for `healAfter` and out of view, it heals at once; a rescan drops attached pieces and heals unheld loose ones outside the zone.
- **Built (slice 3b):** `sim/src/physics.ts`, Planck 1.5.1 behind one file.
  - Fixed 1/60 s steps; static bodies rebuilt each step from the Level near props, in id order, up to the cap; the page's sides and bottom are walls.
  - The one-way rule is positional and decided once, when a contact begins (Box2D's one-way pattern): the contact counts if the prop's bottom, over the line's span, is at or above the line, within 2 px, at the moment the prop's box entered the span during the last step; it holds until the contact ends. A velocity test flickered on the solver's ±1e-15 at rest and kept props awake; deciding again every step let a prop tipping at a line's end lose the line mid-contact.
  - **The one-way rule is ours** (week 6, answer 2): it lives in this wrapper (ADR-007), with its unit tests; Planck isn't forked. The time-of-impact miss below is reported upstream with a reproduction.
  - A sweep after each step catches what Planck's continuous collision misses: a prop whose centre went from above a line to below it while over it, and that was on top when it entered the span, goes back to the pose where its lowest point over the line reached the line, its fall stopped. Planck misses when a prop's lowest corner passes through a line's end: Box2D clips the prop's bottom face to the line and keeps under two points, the impact pose has no manifold, and the contact begins only after the centre has crossed, where the two-sided edge pushes the prop down. Ghost vertices on the edge don't change it.
  - Props fall with the wizard's gravity (2200 px/s²). That adds 1.15 m/s per step, over Box2D's 1 m/s restitution threshold, so prop restitution stays 0 (`content`): any bounce would re-apply every step and nothing would rest.
  - A throw is capped at the lower of `throwSpeedMax` and the ADR-001 speed cap; its spin is the only randomness, from `protocol`'s seeded generator (`seededRng`, mulberry32, with test vectors).
  - Checked before adding it: MIT, no dependencies (`stage-js` is an optional peer for Planck's testbed only), no WebAssembly, no remote loading, no `eval` or `new Function`; `Math.random` only in a helper nothing calls; one `Date.now`, which times each step for Planck's own profile and never reaches the simulation. Wrapper and Planck bundle to about 47 KB gzipped.
- **Hits (M1, plan E):** `takeHits()` drains the hits since the last call (at most 16 wait): prop, platform or solid, its block, the point and the closing speed. See Section 5.4.1's as-built note on reactions.
- **Tunneling measured (slice 3f):** `e2e/tunneling.spec.ts` (`pnpm test:tunneling`, in CI's start-up job) takes the Level the game scans from each of the three longest legacy fixtures at density A (a platform per line of text). In Node, through this wrapper, it throws props of 10 × 16, 60 × 20 and 300 × 32 px at the cap (1,400 px/s), straight down and at 30° and 60° at a random point on each line with room above it, and at 60° inward at each of its ends, from a random sub-pixel height. A prop passes through if its centre first gets below the line while still over it, having been on top of the line the step before (one that reaches the line's height beside its end goes under it, as a one-way line allows). A throw *lands* if it comes to rest over its line or over a piece of the same line at the same height (visible surfaces split lines); the measurement checks that more than 75% of throws onto lines at least 120 px wide land, so its throws really meet their lines (on narrower lines, table cells, a 60° throw from an end overshoots by design; they are still thrown and checked for pass-throughs). The gate is zero; measured locally, 0 in 30,789 throws onto 3,052 lines (United States), 20,639 onto 2,025 (Mount Everest) and 4,962 onto 493 (Hebrew alphabet), and 0 in about 411,000 throws over 8 generator seeds on the first two pages. With visible surfaces (M1): 0 in 36,229 throws onto 3,817 lines (United States), 23,512 onto 2,506 (Mount Everest) and 11,096 onto 2,005 (Hebrew alphabet); on lines at least 120 px wide, 81%, 83% and 80% land. A throw that would start inside a solid (text lines in tables) is skipped and counted.
  - **Found and fixed by it:** the one-way rule measured the prop's lowest point anywhere. A prop tipping at a line's end hangs a corner past the end, below the line, so the contact switched off with most of the prop still on the line, and the prop dropped through (17 of 18,624 throws on United States, and 80 of 288 cases in a unit test of props tipping at an end). The rule now measures the lowest point of the part of the prop over the line. Throws aimed at the lines' ends then found two more, both at a line's start: a prop whose corner met the end from the side had the contact begin with it already 2.1 px into the line, past the tolerance (3 of 300 cases in a unit test; fixed by deciding at the moment the box entered the span, from the step's start and end poses), and a prop whose lowest corner passed through the end vertex itself, where Planck finds no contact at all (1 in 20,652 throws on Mount Everest, 7 of 400 cases in a unit test; fixed by the sweep after each step).

**Grab sequence:**
1. **Hit-test** within the wizard's reach and classify what's there (Section 5.4.1). An element can be grabbed if its profile has the `liftable` ability. The MVP grants it to headings, images, links and single words (found through `textMap`). After M3, any other element can be lifted as a **labeled crate**: a snapshot made of its tag, a short text excerpt and its sampled colors.
2. **Snapshot** the grabbed thing (ADR-008):

   ```ts
   type PropSnapshot = {
     kind: "heading" | "image" | "link" | "word" | "crate";
     text?: string;                       // ≤ 200 chars, via textContent
     imageFile?: string;                  // Wikipedia file name
     role: "h2" | "h3" | "body" | "link" | "crate"; // styled by OUR stylesheet
     label?: string;                      // crate only: the element's tag and a short excerpt
     colors?: { fg: string; bg: string }; // crate only: sampled from computed styles
     href?: string;                       // link only: a main-namespace path, "/wiki/Title" (E3, ADR-023)
     img?: { src: string; w: number; h: number }; // as built (M1 P3; ADR-024, decision 5): image only, its picture
     style?: { family: string; sizePx: number; weight: number; italic: boolean; color: string; dir?: "rtl" }; // text only (E3); dir: right-to-left sources (P5)
     w: number; h: number;                // content em
   };
   ```

   *As built (E3, ADR-023 decisions 5 and 6):* the wizard grabs words (`ABILITIES.wizard.grab` in `content/abilities.ts`) *(P1: `ABILITIES.wizard.grabs` allows character, word and element; E takes the word, a click in the reach ring the character)*, so a heading or a link gives the word under the point, kept to the element's own text, and keeps its kind (`heading`, `link`). Images are lifted whole. `style` is sampled from the source's computed style (`adapters/wikipedia/look.ts`) and kept only when every value fits the closed record: family names of letters, digits, spaces, hyphens and underscores, 1–200 px, a numeric weight, an `rgb()` color. Otherwise the prop wears the page's look. `href` comes from `mainNamespacePath` in `pageActions.ts` (same host, `/wiki/` and a title outside English Wikipedia's other namespaces, no query, never a full URL; *P5: `wikiPath`, any namespace but Special: and Media:*). Link travel with it is step H. Text props take pointer events and draw selectable text. The rest of the layer stays click-through.

3. **Draw the prop from the snapshot** in the document layer. Our stylesheet styles each role using the page's body font family and the text and link colors, sampled once per page from computed styles. Images use an `<img>` with the file's URL on Wikimedia's media hosts (`upload.wikimedia.org`, or `thumb.wikimedia.org` for article thumbnails), which the browser usually has cached already.
4. **Placeholder:** draw an **opaque, deliberately visible "missing" placeholder** over the original's spot. It's a glitch or static pattern in the HUD's colors, so it doesn't need to match the page background, and it reads as "this was taken, the page will heal." It's anchored to the block and follows rescans.
   - **As built (E2, ADR-023):** replaced by holes. There is no placeholder anywhere: text leaves a transparent `ww-hole` highlight, images and other elements a `visibility: hidden` rule with an exact structural selector, and an element that can't be matched exactly isn't lifted (counted as `refused`). See ADR-023's as-built notes.
5. **Create the physics body:** mass = area × density for the type (from `content`).
6. **Carry** (kinematic) → **throw** (dynamic bullet) → **heal:** after the timer or on dismiss, the prop floats home and the placeholder disappears.

**Every grab, settle and heal goes through the local authority** (ADR doc, ADR-011) as the ADR-002 messages (`grab.request` → `grab.granted`, `settle`, `heal`). In single-player it answers at once, or after the injected delay in dev and test builds, so the game never assumes instant success.

- **Built (slice 3d):** `apps/extension/lib/props.ts`, with the views in `render/src/props.ts`.
  - **E** grabs while empty-handed and throws while carrying (Section 5.11). The hit test reads layout, so a press is handled in the task after the frame, with the scan (ADR-019): reach points 14 px in front of the wizard at its middle, then under its feet; the first that `liftableAt` accepts wins.
  - Phases: reaching → carried → throwing → flying → settling → resting → healing. Each arrow that changes shared state waits for the authority: a grab lifts nothing until `grab.granted`, a heal removes nothing until it's confirmed. A rejected grab leaves the page as it was.
  - The game mints the `ObjectId`s for its local room with the prefix `l:` (`l:p1`, `l:p2`, …), so they never collide with the IDs a room server mints (week 6, answer 7; ADR doc, ObjectId).
  - A rest is a text anchor at the prop's resting spot when there's one under it, else its source anchor; the rest predicted at a throw is only the source anchor, refined when it settles. That's enough for single-player (week 6, answer 7); ADR-002's predicted landing is a multiplayer item.
  - A resting prop heals after 25 s (as built in E2: the `healAfter` tuning, 15 s by default then, 25 s since physics P1, and only once its hole is clear): it floats home over 0.5 s to its source's box, measured when the heal starts, and the placeholder goes with it. Dismiss removes our layers, and every prop and placeholder with them; the local room ends with the game, so no `heal` is sent.
  - Snapshots keep text to 200 characters (`textContent`) and an image's file name from its upload URL. Drawing an image uses the element's `currentSrc`, and the view refuses any source not on `upload.wikimedia.org` or `thumb.wikimedia.org` (as built in E2: every captured fixture serves its thumbnails from `thumb.`, so image grabs never worked on real pages before; owner ruling); carried items on other pages (slice 4) will build the URL from the file name.
  - Images in multi-image templates aren't inside any normalized block, so they have no anchor and can't be lifted (Section 5.4.1).
  - `grab.spec.ts` throws a heading, waits for it to settle and heal, and checks the page DOM is byte-identical after the dismiss, at 0 and 250 ms.

**Exactly the same snapshot renderer** draws carried items on other articles (ADR-002). There's one drawing path, and no page HTML ever enters our layer.

**The general rule (ADR-010):** whenever any element is affected beyond being static geometry (lifted, broken, hit by a spell), it gets a **projection** in our layer, drawn from its snapshot, and a placeholder over the original. Coding spells later act on that projection. Casting `transform: rotate(180deg)` on a heading spins its projection while the real page stays untouched.

**Teardown guarantee:** every element, listener and observer goes through one `Disposables` registry. Dismiss, crash and `pagehide` all run it.

### 5.9 Combat (M3: player vs. bots, on one screen)

Unchanged from v0.1:
- **damage** from Planck's `post-solve` contact impulse (`damage = clamp((impulse − threshold) × k)`, numbers in `content`)
- **after a hit:** knockback, then about 600 ms of invulnerability
- **respawn** at the nearest heading above, or the top of the article
- **bolt spell** with a slight homing pull
- **bots:** a state-machine AI that issues commands like a player

PvP is not in the MVP; when it comes, it follows ADR-003.

### 5.10 Rendering (ADR-007)

**Two hosts, both appended to `<html>`, both with closed shadow roots, random IDs and `pointer-events: none` by default:**

| Host | Positioning | Contains | Moved by |
|---|---|---|---|
| **Document layer** | `position: absolute; top: 0; left: 0`, sized to the document's scroll width and height, measured with the host collapsed so its own size never counts; `overflow: hidden`, so nothing drawn in it can widen the page; `z-index` at the maximum; `contain: layout style` | Wizard and bot sprites, props, placeholders, projectiles, world effects (pooled, ≤ 100 elements) | The browser's native scrolling, together with the page. Entities move by `transform: translate3d()` in document coordinates. |
| **Screen layer** | `position: fixed; inset: 0`; `z-index` at the maximum | HUD, pause menu, toasts, screen-wide effects (flash, vignette) on a small canvas, the accessible live region, the input catcher | Pinned to the screen; it's screen-space by nature |

**Why this works:**
- **The world layer is part of the document,** so the compositor scrolls it in the same frame as the article. Jitter is impossible by construction, and players can scroll with the wheel, trackpad or keyboard as usual.
- **A few dozen elements moved by `transform` per frame** is cheap for the compositor. There's no giant canvas (browsers cap canvas size far below the length of long articles) and no per-frame `scrollTo`.
- **Wikipedia's sticky header and its own pop-ups** are ordinary page elements, so a root-level host at the maximum `z-index` paints above them. Spike S3 confirms this on Vector 2022, including page previews and the sticky header.

**The camera nudges instead of controlling:**
- **Comfort box:** when the wizard leaves the middle ~60% of the viewport, the camera calls `scrollBy()` with smooth behavior to bring it back.
- **Detached mode:** if the player scrolls away on purpose, the camera detaches. An arrow at the screen edge points to the wizard, and a key re-centers. The camera re-attaches when the wizard re-enters the comfort box.
- **Reduced motion:** with `prefers-reduced-motion`, camera moves are instant and screen shake is off.
- **As built (slice 2):** `planCamera` in `render/camera.ts` is pure: the game passes in the wizard, the viewport and what happened, and applies the plan. A nudge centres the wizard on the axis it left by, and another can't start for 700 ms while a smooth scroll runs. **Only the player's own scroll input detaches the camera:** the wheel, touch, Page Up/Down, Home, End, or a press on the scrollbar, followed by a scroll within a second. A scroll by the browser itself doesn't count: Chrome's scroll anchoring moves the page when content above changes size, and the first version detached on it. The recenter key is C (H from M2 B1, ADR-025; the pause menu has a "Bring the camera back" entry too). The screen layer (`render/screen-layer.ts`, `position: fixed`, closed shadow root, click-through) holds the arrow for now.
- *As built (P2, owner, 2026-12-30): the build's stamp.* The pause menu's foot and the lab's header show the build as "0.4.0 · p1 · 29f1a9c": the manifest version, the physics preset and the commit, a `+` after it for uncommitted changes, as in the playtest ZIP's label (`lib/build-stamp.ts`). The commit is a build-time define (`__BUILD_COMMIT__`, read from git by `wxt.config.ts`); the words are the locale's `buildStamp`. Nothing is fetched.
- **As built, continuous follow (M1, S1 round 1, ruling 2, which amends ADR-007's camera row):** `planCamera` now follows the wizard every frame with a critically damped spring (ω = 8 rad/s, within 2% in about 0.7 s), holding the drawn wizard's centre 40% from the top of the screen. While the wizard falls, the target moves down by 0.25 s of its fall speed, up to a quarter of the screen; there is no look-ahead up a jump. Horizontally the same spring centres the wizard once it leaves the middle 60%. Every scroll is instant: a smooth one would fight the next frame's. The plan is pure and made in the frame; the `scrollTo` runs first in the task after the frame, where the page is laid out (a scroll after drawing forced a layout, which ADR-019's check caught). When something else scrolls the page (a link to a section, find in page, a page script), a scroll planned from the old position is dropped and the spring starts again from where the page is. **The player's own scroll detaches the camera** even with the wizard still in view, and nothing pulls the page back; it re-attaches on C (a glide back) or when the wizard comes back into the middle 60% from outside it, and then earlier scroll input no longer counts. **With reduced motion** the camera keeps the earlier behaviour: an instant move only when the wizard leaves the middle 60%, so the page doesn't bob with every jump.
- **Measured: the page's own scroll handlers** (live pages, anonymous, Vector 2022, 1280 × 800, headless Chromium; a spring scrolling once per frame for 20 s, about 1,090 `scroll` dispatches per page; the time in `scroll` event dispatch per frame): United States p95 0.063 ms (p99 0.088, worst 0.26), Mount Everest 0.078 (0.103, 0.33), Hebrew alphabet 0.068 (0.092, 0.19), Photosynthesis 0.060 (0.085, 0.21). Well under the 1 ms at which ruling 2 asked to revisit the approach. Not counted: `IntersectionObserver` callbacks (Vector's sticky header and table-of-contents highlighting use them) and logged-in gadgets. Rerun with `pnpm measure:scroll <Title>...` (`tools/scroll-handlers`), by hand only and never in CI, when a skin or a heavy gadget changes.

**Assets ship inside `game.js`:**
- **How:** sprites, fonts and sounds are imported at build time as bytes (Vite asset inlining or a small build plugin):
  - images → `createImageBitmap(new Blob([bytes]))`
  - fonts → `new FontFace(name, bytes)`
  - sounds → `audioContext.decodeAudioData(bytes)`
- **Why:** nothing is fetched by URL, so the page's Content Security Policy shouldn't come into play (spike S3 confirms), and there are no web-accessible resources at all.
- **Cost:** a larger injected script. It loads only on summon, and the atlas is kept small (Section 9).

**Accessibility:**
- The document layer and decorative parts are `aria-hidden="true"`.
- The HUD exposes real controls.
- An `aria-live="polite"` region announces events ("Picked up: *Etymology*", "Health low").
- We never move keyboard focus without the player asking.

**Styles:** a `<style>` element inside each shadow root (this avoids cross-world quirks some browsers have had with constructable stylesheets).

### 5.11 Input

- **Keyboard:** capture-phase listeners on `window`. While Playing, bound keys are handled with `preventDefault()`. Exception: focus in an input, textarea, select or contenteditable (for example, Wikipedia's search box).
- **Mouse:** while Playing, the screen layer's transparent input catcher takes **clicks** (aim, grab, throw), so the player doesn't follow a link or select text by accident. **Wheel events aren't intercepted, so the page still scrolls normally.** The catcher has no scrollable area of its own, so wheel scrolling should pass through to the document; spike S3 confirms this. Links are used through the game (touch a link + *interact*, see below). Esc pauses and frees the mouse.
- **Verbs:** move, jump, grab/throw, **inspect**, and **interact**.
- **Interact uses touch, not standing.** The wizard can use a link (or any element with an allowlisted page action) when its box **overlaps** the element's on-screen box, from `Range.getClientRects()` for inline links. That works with every platform-density preset; preset B never puts the wizard on an individual link, so standing-based use would quietly break there. When several elements overlap, the nearest to the wizard's hands wins, and the HUD shows which one is selected.
- **Affordance hints:** elements within reach get a subtle outline in the document layer, with small icons for the verbs available (inspect, grab, interact). At most 10 hints at a time, nearest first. Players can't learn "everything is interactable" without seeing what's possible.
- **Bindings:** stored in `storage.sync`.
- **As built, targeting (M1, plan D):** targets are searched in the task after the frame, when the wizard has moved 4 px or every 250 ms: the blocks of the level's platforms within reach (`level.platformsIn`), each block's element, the targets inside it (links, images, code, citations, controls) and around it (its table, list, figure); when the level has solids near the wizard, the article's images, tables and code blocks too (they have no block). Reach is 96 px between the wizard's box and the element's (`content/inspect.ts`); an inline element counts by its nearest line box. Nearest first, the smaller box first at a tie (the link before its paragraph), at most 10. The nearest is selected unless Tab picked another still in reach; the HUD names it (kind and up to 40 characters of its text, an image by its `alt`). **Q** toggles the inspect card for the selected target; it closes when the selection changes. Hints are dashed outlines in the document layer, the selected one solid; verb icons come with the art.
- **As built (slice 2):** the default bindings are data in `content/bindings.ts`, by `KeyboardEvent.code` so they follow key positions on any layout: arrows or A/D to move, Up, W or Space to jump, Down or S to crouch (alone, it drops through a line: S1 round 1), C to recenter (H from M2 B1, ADR-025), K for the keys card (every key, opened and closed while playing without pausing; ADR-025). Keys with Ctrl, Alt or Meta are left to the browser, and key-ups always count, so nothing sticks. E grabs and throws (slice 3d). `createKeyInput` turns key changes into commands at once, so a tap within one frame still jumps; the direction pressed last wins; every key is released when the window loses focus or the tab is hidden.

- **As built, controls (M1, plan P1; ADR-024, decisions 1 and 2):** one key, one meaning. S/Down only drops through (the sim's `crouch` command keeps its name; down + jump now jumps). E grabs what the one outline shows: the word of the selected target nearest the wizard's hands (the target's box is clamped to the hands' point, then the classifier takes the word there), or throws toward the pointer if it moved in the last 2 s (`AIM_RECENT_MS`), else forward. R puts the held prop down upright, just in front of his feet, its bottom on his line (`placeProp` in the physics wrapper), through the room's throw request with no launch. F follows the page link he touches, never the held prop; V travels through the held link prop. *As built (M2 S2): I opens the bag or stows the held item (Section 7.2).* Tab cycles up to 10 targets in reach (*T from M2, owner change: Tab is the page's while playing, so the browser's own focus order works; Tab still moves focus inside the pause menu and the bag*); the ten dashed hints are gone (`render/outline.ts`, one element). *P2 (owner change after playtesting B2): the outline is drawn as the grab cue, one canvas in the document layer (`render/cue.ts`), in one of the looks the owner chose from live studies (*eighteen with glints, bubble, clouds, confetti, party, gems, smoke, slime, magic smoke, beam, blaze and bolt*): iridescent liquid round the target, fireflies, fireflies that pool into the liquid, iridescent fire, a leaking drip, and "all in one" (the liquid as a rim, flames from its top edge and drops from its bottom edge, one field). "All in one" was the default; *the iridescent liquid is (owner, 2026-12-30)*; *liquid v2 (owner, 2026-12-30: "no elegance", "edges are cut off", "very blurry"): the film's colour turns with the surface's normal, so each droplet swirls (as in the studies); its skin is a fixed width in pixels (the field over its slope), so a big target's edge is as crisp as a word's; the field's margin covers its whole surface, so a single letter's liquid is never cut at the field's edge; and on a new target it flies from the old box to the new one rather than springing apart. About 2× the old field's script per draw.* *Amended (owner, 2026-12-30, after v2): the liquid is the studies' thick film again (a fixed width in pixels, so still crisp), its tinted inside swirling and fading out toward the word; on a new target its droplets part and come back together, each setting off at its own moment on its own curve, eased out of the old target and into the new one (at most 1.25 s). v2's thin skin is now the bubble. *Amended again (owner, 2026-12-30, "too perfect", "the white streak ... pops up out of nowhere"): the liquid's and the bubble's droplets differ more in size and each swells and shrinks on its own; in flight each keeps its own pace (0.8–1.2 of the flight), the liquid turns as it goes (by 70° to 290°, either way, a new amount each flight) and draws in a little, so it doesn't always arrive lying flat, a liquid droplet stretches along its way and small droplets trail some, and they land with a small push that wobbles; bubbles float up and sway on the way, 1.3× slower. The bubble's reflection is part of its skin: paler where it faces the light at the top left, faintly at the bottom right, nothing drawn on top. Clouds are their own look, painted as anime skies are: a cumulus over the target, big lobes topped by smaller ones on a flatter base, drawn as one silhouette (no lobe outlined on its own) in a shadow blue that deepens toward the base, with the lit white laid over it nudged up and in, so the shadow is a soft band under each lobe; a faint glow of sky round it, wisps the wind draws off its side; painted on its own canvas and laid over the page at 0.82, so the text reads through; on a new target the cloud drifts across whole, 1.4× slower, its wisps trailing. Confetti is on the wind: muted dots, strips and leaves that stream after the target in gusts, no bursts, no ribbon; the carnival confetti (bursts, rain, streamers) is kept as "party". Gems are many and mostly specks, a few small cut stones, each twinkling often, with glitter dust round the target.* *Smoke (owner, 2026-12-30, "more realistic ... I want smoke"): soft, lumpy puffs rise off the target as from something smouldering, born small and dense, lifted and curled by a slow turbulence and by a few small eddies that rise with the plume, each spinning its own way, swelling and thinning until gone; on a new target the old plume drifts off and a new one rises. Slime ("toxic neon green ... translucent"): the liquid's droplets and flight, filled: a darker skin and a body you half see through, neon toward the middle, a wet highlight at the top left, thinning toward the word.* *Amended (owner, 2026-12-30, "the cue should be in the front ... I don't care if it's unreadable"; "too fuzzy"): every blob look (liquid, slime, bubble, clouds, smoke, magic smoke) lies in front of the word, its fill over the text; the field is computed on a finer grid (0.9 to 1.2 px a cell, was up to 2.4), so edges stay crisp. No empty space: the liquid, slime and bubble fill the target's inside with droplets too, so a big target is covered whole, not ringed (in a flight those droplets travel too, each from its place in the old target to the same place in the new, so nothing fills in on landing). Slime jiggles (each droplet squashes and stretches), has light bent into veins inside, and small air bubbles rising through it. The bubble no longer parts in flight: it drifts across whole on a gentle rise, stretched along its way and wobbling. Magic smoke (owner: "smoke should not rise ... controlled, manipulated, magic"; "should be 1 ... flowy ... horizontally"; "some vortex"): one wisp swept sideways across and round the target on a lazy figure eight; the smoke it leaves streams on sideways the way the wisp was going, widens and thins, and now and then winds into a vortex; drawn as soft smoke laid close along the trail. Confetti is a ribbon in the wind (owner: "behave like a ribbon ... sometimes bursts ... sometimes vortexes"; "I like circles"): its head loops round the target and its body streams after it downwind, each piece keeping its place along and across the ribbon; now and then it bursts wide and gathers back, now and then its tail winds into a vortex; mostly round dots, some strips, a few leaves. The bubble's contour is 0.6 of the liquid's width. Glints are one warm gold light (owner: "should not be different colors ... light with aura"), each in a soft gold aura so it reads on white, with a white-hot heart, and thin rays thrown out when it flares; there are 2.6 times as many as before. Beam (owner: "a ribbon ... pure light"): a ribbon of light in a spell's green running round the target, a white core in a thin deep-green edge, a brighter green and a wide soft aura round it; it crackles, tapers to its tail and its head flashes now and then, throwing sparks. Blaze, the torch (owner: "one flame that has dynamic ascension ... the angle of rise should be dynamic"): one flame carried slowly round the target and flown to the next; its glows are left where they were born, so the flame streams back from the way it moves and stands up when it slows, rising along a direction that sways, gusts and whips at the tip; cooling white to yellow, orange and red; glows swell with speed so a flight stays one fireball. Bolt (owner: "electricity"): two to four jagged, forking arcs leaping between points of the target's rim, re-struck every 70 ms, white core in a deep-blue edge, pale blue and a wide glow; when the target changes, a bolt strikes from the old one to the new. The ribbon looks (magic smoke, beam, torch, bolt) travel to a new target (owner: "no transition ... jarring"): a point of the ribbon at time t lies on its loop round the old target before the hop, round the new one after it, and on an arc between them during it, so the head flies across and the rest streams after. Smoke and magic smoke have volume (owner: "fluffy ... volume"): each puff is laid as a darker underside, the body and a lit top. Magic smoke has a head and a body (owner: "the head should be 1/8 of the whole thing ... everything else is volume, far away from that path"): only the first eighth of the trail, measured along it (so also in flight), is thin and dense; behind it the core thins and the mass moves out into billows and loose clumps well off the path. Smoke and the torch follow the flow (owner: "particles ... following the vector related to the movements of the mouse"): a vector made of the target's motion (smoothed; the target follows the player's aim), pointing back from the way it moves, plus a slow wind turning from side to side when it is still; sampled each frame and kept for a second, so each particle goes the way the flow went when it was born. Plain smoke is heavier (more damping, slower growth, more and bigger puffs) and is born along the way to a new target. The torch is one long flame on the target, streaming along the flow and curling across it. The beam of light (owner: "a very faint green background, no borders ... an aura that moves out ... a swoop of green light, like Lift and Shine ... from one target to another a straight, thick path of pure light"): the target is lit a faint green, its edge soft with no line; every 1.8 s a glow swells out of it and fades; a band of brighter green sweeps across it every 2.4 s. To a new target a thick shaft of pure light (white core, green glow) shoots from where the light was, bouncing its way there off real things (owner: "light moves in 45-degree angles, bouncing around things"; "it bounces off real things, like the walls and other elements, not zigzagging by itself"): a ray is traced from where the light is, reflecting (angle in equals angle out) off the window's edges and off any obstacles the caller names (`createCue`'s optional `obstacles`, block boxes in the same coordinates as `show`, at most the 40 nearest, none that holds either end); of 720 launch angles that reach the target in one to three bounces, the one whose bounces come nearest 45° is taken, then the shortest; with no window to measure, the walls are a margin round the two targets. Each bounce flashes as the head passes. The game passes no obstacles yet (walls only); the studies page passes its blocks. the lit area riding its head and growing to the new size; the shaft's tail catches up and it is gone a quarter-second after landing. Electricity is one current bending round the target on the ribbon's path (owner: "bend like ribbon ... not triangles"; "no twins"), crackling, tapering and now and then forking at the head, and brittle as well (owner: "both flexible and brittle ... straight to the point"): every 70 ms or so a straight arc may jump from the current to a point on the word's far side, for a flash. Magic smoke's body wanders off its path more the older it is, with loose clumps drifting round it, so it spreads into a cloud (owner: "more chaos, more volume ... not one single file"). A target picked while a hop is still under way (owner: "no transition whatsoever"): the hops are kept as a list, so the cue flies on from where it had got to and the trail behind keeps the way it came; before, it snapped back to the last word. Swirls (owner: "more twirls ... vortexes ... even tornadoes ... if there's a very sudden movement"): every jump to a new target leaves two vortices in its wake, at the old target and halfway, spinning the way the move turned and stronger the farther it went; confetti also gets a tornado over its target every 5 to 9 s that whirls and lifts its pieces; smoke puffs are turned by them and magic smoke's trail is wound round them. Light page or dark (owner: light looks "work really well with dark background ... how can we make it work" on a light one): nothing is brighter than white, so the cue reads the page's background colour (read only: `getComputedStyle` of the body, then the root, falling back to `color-scheme`, else light), at creation and whenever the target changes. On a light page the light looks (fireflies, glints, electricity, beam) lay a faint dark halo behind each glow, so it reads as bright by contrast, and use deeper golds, blues and greens; on a dark page they keep their full glow and pale edges. Confetti and glints have depth (owner: "whenever something goes behind ... more transparent"): each drifts in front of the target and behind it, smaller and faint behind; confetti pieces keep their own wandering offsets from the ribbon, so it is looser than single file; glints fade in and out on their own beats. Gems swing round the target, in front and behind: behind they are smaller and faint, and hidden over the word.* The particle looks (fireflies, glints, pool, fire, drip, confetti, party, gems) keep the word clear. A seventh look, glints, is a choice: crystalline four-point sparkles in the film's colours on the fireflies' paths, plain paths, cheaper than the fireflies*; playtest builds and the lab pick the look from a menu under the frame meter. It draws only while there is a target (and its 0.15 s fade); each drop adds itself only to the pixels near it; nothing is drawn over the word itself (bar the bubble and the clouds); with reduced motion every look holds still.* *As built (P2, the S11 slow-CPU scan test): the default look on a word costs about 3–4 ms a frame of script (about 14 ms at a 4× slower CPU, measured), and on a slow machine those ms were the scan's: Photosynthesis's first scan took 20 s at 4×, where the page ran at 20 fps. So under load the cue holds still too, as with reduced motion, and draws only when its target or look changes and every 6th frame between. Loaded means frames over 25 ms apart, smoothed (under 40 fps), until they are under 20 ms again. At full frame rate it draws every frame, unchanged (its pixels are pinned in `render/test/cue.test.ts`).* *Amended (owner, 2026-12-27: fire and drip "don't work"): under load the cue still draws only every 6th frame, so its cost is as measured, but those draws move (each covers the frames skipped); held still, fire showed only faint stubs and the drip never dripped. Fire's sideways sway is damped so its tongues stay over the word. Reduced motion still holds every look still. Playtest builds pass the lab's time rate to the cue and the hit effects, so the lab's Stop holds them with the game.* **The reach ring** (`render/reach-ring.ts`, `lib/reach.ts`) is a circle of 118 px around the wizard's drawn centre (`REACH_RING_PX`), first in the document layer, `clip-path: circle()` so it takes pointer events only inside it, drawn faintly while the pointer is in it. A click on anything of ours inside it (the ring, a hole's catcher, a resting text prop) grabs the character under the pointer after 350 ms, a double click its word, and a click while holding throws toward the point; the page's listeners don't hear it. So prop text is selected and copied outside the ring. The pointer is followed with one passive `pointermove` listener; its document position uses the scroll play last read after a frame, so nothing reads layout in a handler (the frame-budget gate caught a `scrollX` read in a scroll listener). The page hit test (`pageElementAt`) skips elements hung on `<html>` other than `<body>`, since the ring now takes pointer events. The controls card lists the table, then the two mouse rows, then Esc.

- **As built, props in play (M1, plan P2; ADR-024, decision 3):** a prop surface is its upper edge, left to right: two points when level, three when tilted (through its highest corner; `upperEdge` in the physics wrapper), with its centre's move this step (`dx`, `dy`). The controller puts the feet on the segment under the foot centre, kept to the edge's ends while the feet still overlap it. A segment steeper than 50° (`MAX_SLOPE`) holds nothing: standing on one, the wizard is pushed downhill at 160 px/s and falls past that prop. A prop in hand is drawn over the wizard's drawn (interpolated) position every frame; its kinematic body follows his simulated position for collisions only. The status reports the drawn prop's drift from that place (0 by construction) and each text hole's length in graphemes, for the end-to-end checks.
- **As built, travel keeps everything (M1, plan P3; ADR-024, decisions 4 and 5):** every confirmed grab sends `game.held` with the item (a re-grab and an arrival too), and a confirmed throw or put down sends it with null; the worker writes it to `activeGame` through the write queue. An image's snapshot carries its picture (`img`, the `currentSrc` and natural size, only from Wikimedia's two media hosts); an image arriving on another page draws that picture through the same `createPropView` host check, and only an image saved without one draws its file name. The status reports each prop's `look` (`image` or `text`) for the end-to-end checks (`e2e/held.spec.ts`).
- **As built, the whole page (M1, plan P4; ADR-024, decision 6):** `createPageScanner` (`adapters/wikipedia/page-scan.ts`) runs two scanners as one. The article's runs first, unchanged, and is the only one the start-up gate counts. The rest of `body` around the article (header, tabs, sidebars, table of contents, footer; `toNormTree` and the boxes pass skip the article's subtree) is stepped only once the game is playable, in the same per-frame slices and caps. Its blocks are numbered from `REST_BLOCK_BASE` (1,000,000), so no blockId is shared. Its solids are all known when its boxes pass ends, before any of its text is placed. They join the level in play then, once, with its drawn rules (`Level.addSolids`); its lines follow block by block, like the article's. A grab tries the article's reading first, then a reading of the rest (`readPage(body, article)`). A prop from the rest (`outside`) leaves its hole like any other but has no saved anchor, so it never travels. Hole selectors are child positions from `body` (`HOLE_SELECTOR`: `body` then 1 to 64 `> *:nth-child(n)` steps), still checked to match exactly one element. Grabbing is not a page action; following a link still goes through the allowlist. The boxes pass now counts one unit per element (it was eight), so start-up limits were recalibrated with ADR-019's rule. The outline and the targets list still cover the article only; E's reach points and ring clicks grab anywhere. The rest scan skips elements laid out but not shown (`visibility: hidden` or `collapse`, such as Vector's closed tools menu), so nothing stands on text the player can't see; the article's scan doesn't need the check. The scan status reports `complete` once both scans are in the level. *Images, diagnosed:* standing on an image, smaller link words at distance 0 won the target ranking, and the automatic selection kept a stale target; beside a floated image, the nearest text is 58 to 84 px away (figure margins). Now an image within the reach (`IMAGE_PREFERENCE_PX`, 96 px, the full reach) ranks as if that much nearer, ties go to the image, and the selection follows the nearest target until the player picks one with Tab. *Group 4 checkpoint:* the boxes pass collected its candidates with one `querySelectorAll` over the root, a single unit of 6–18 ms on United States. With the rest of the page scanned during play, that unit now ran in play after every restart, and play p99 reached 6.4 ms (gate: 4). The candidates are now collected by a walk of `BOX_WALK` (1,024) elements per unit, matched by tag name; play p99 is 2.3 ms and the slowest loading frame 8.0 ms (was 13.9).

### 5.12 Audio

- WebAudio, with one `AudioContext` created on summon.
- It starts **suspended** until the player's first key press or click in the page. A toolbar click happens in browser chrome, so it isn't an in-page gesture.
- Channels: effects, music, UI.
- Sound is triggered from engine events by the effects layer.

### 5.13 Page actions and the allowlist (ADR-010, tier 3)

Some interactions affect the real page: following a link, opening a section, playing a pronunciation clip. These are the only times the game causes page scripts to run, so they're tightly controlled.

**The allowlist is code in `adapters/wikipedia/pageActions.ts`, not data.** Remote config can disable entries but can never add any.

| Allowed (MVP set) | How it's performed |
|---|---|
| Links to main-namespace articles on the same wiki (`/wiki/Title`, no `action=` parameter, not `Special:`, `File:`, `Talk:` or other namespaces) | `location.assign(href)`, after the service worker acknowledges (Section 7.3) |
| Local show/hide toggles inside the article (collapsible sections and boxes) | `element.click()` from the player's key press |
| Pronunciation and other audio players inside the article | `element.click()` from the player's key press |

**Always blocked, checked before every action:**
- anything inside a `<form>`, any `type="submit"`, any text input or editable field
- account and editing actions: watch/unwatch, edit, thank, rollback, undo, log in/out, preferences, and any link with an `action`-style parameter (`action=`, `veaction=`) or under `/w/`
- any special page (`Special:`, matched case-insensitively after percent-decoding, so aliases and encodings can't slip through). Localized namespace names (`Spezial:`) join when wikis other than English do
  - *As built (review fix, 2026-12-11):* a title's leading colons, spaces and underscores are dropped before its namespace is read, as MediaWiki drops them, so `/wiki/:Special:Preferences` is a special page too. Open: interwiki prefixes (`commons:`, `m:`, `wikt:`, language codes) still count as ordinary titles on editions in the namespaces table, and MediaWiki redirects them off the edition; blocking them needs the interwiki map in `content/namespaces.json`.
- links leaving the wiki. The game shows "This portal leads outside the Great Library," and the player can pause and click normally if they really want to go.
- anything not explicitly allowed (the default is deny)

**Rules:**
- **Every page action comes from a deliberate *interact* key press,** never from stepping on something. The press provides the user activation that audio needs.
- **After an action, expect layout changes.** The observers in Section 5.5 trigger a rescan.
- **Page actions are local in multiplayer.** A section opened by one player is open only on that player's screen. What's shared lives in our layer (ADR-002).
- **Pressure plates and levers for puzzles** are game objects in our layer. They never trigger real page actions.
- *As built (M1 PR H): the allowlist holds the first row only, as `article-link`, matched by `mainNamespacePath` (an encoded `/wiki/Title` path on the same host, no query, not another namespace, its aliases included). Toggles and audio wait for M2. A blocked link shows one of two toasts: "This portal leads outside the Great Library" for another site, and a "sealed door" line for everything else (special pages, other namespaces, editing and account links). Interact skips in-page links (`#…`, footnotes): they aren't travel. The page-action gate now requires every element it allows to be an article link; on its controls page that is the article link and the "Read" tab (the article itself).*
- *As built (M1, plan P5; ADR-024, decision 7): the row is `wiki-link`, matched by `wikiPath`: any `/wiki/` title on the same edition, every namespace (talk, user, category, file pages), no query. Blocked: `special-page` and a new `media` reason, by canonical name on every edition and by local names and aliases on the editions in `LOCAL_NAMES` (en, de, he, ja: read from siteinfo or captured pages). On an edition not listed, a title with a colon isn't followed (it could be that edition's special page): default deny. The talk tab left the account-or-edit selectors. The gate now also allows the controls page's file-page link, and covers the local names and the unlisted-edition rule.*
- *As built (M1, plan K2; ADR-024, amendment 1): `LOCAL_NAMES` is gone. The local names come from `content/namespaces.json` (`pnpm namespaces`, every edition in enwiki's interwiki map), passed in as an `EditionNamespaces` table; an edition missing from the table still follows no title with a colon. `test/namespaces.test.ts` runs the gate over every edition in the file.*
- *As built (M2 A1): the second row, `local-toggle`, matched by `toggleOf`.* A toggle is MediaWiki's `.mw-collapsible-toggle` (a link-like span or a `type="button"` button), inside the article (`.mw-parser-output`), on a box that is `.mw-collapsible`. Every blocked category still wins: inside a form, an edit control, a submit button (a `<button>` with no type) or an editable area, nothing is pressed. A toggle that wraps a link or a control isn't a plain toggle, so it's denied whole, and a link inside a toggle is decided as a link. F finds touched toggles alongside links (nearest to the hands wins) and calls `click()` on the toggle, so the page's own script shows or hides the box; the level rescans through the root's ResizeObserver (Section 5.5). The gate's controls page has both toggle forms and one toggle per blocked category. Fixtures keep no page scripts, so they have no toggles: `e2e/toggles.spec.ts` (latency core) installs a stand-in for `jquery.makeCollapsible` in the page's own world (`e2e/support/collapsible.ts`), presses the Multiple issues box and a navbox open and shut, checks the rescan, and compares the page after dismiss with the same two clicks made with no game. The stand-in's markup follows the toggle as described above; it has not been checked against a live page in this session.*
- *As built (M2 A2): the third row, `audio`, matched by `audioOf`.* An audio player is an `<audio>` inside the article (`.mw-parser-output`), as MediaWiki serves its players (TimedMediaHandler: `<audio controls data-mw-tmh>`); a blocked category still wins, and video is not an audio player. F plays the touched player with `play()`, or pauses it if it's playing: `click()` on a native media element plays nothing, so the media element's own methods are the press, with the key press as the user activation. **Pronunciation buttons (Phonos) are not covered:** without their page script they are links to the sound file on upload.wikimedia.org, so the link rule blocks them (`leaves-wiki`), and the game can't tell whether the script is there. No fixture has one. `e2e/audio.spec.ts` (latency core) stands the wizard on Kettle's player: nothing plays; F plays it (a `play` event), F again pauses it, and the page restores byte-identical. Whether TimedMediaHandler's script hides the `<audio>` behind its own button on live pages has not been checked in this session; if it does, F finds no player there (nothing happens, safely).*
- *As built (R5; follow-up review 2026-12-30): `<a download>` is blocked (`download`): the browser would save, not navigate (rule 8). A link's address must resolve the same way against the page, against the document's `<base>` and as the element itself resolves it, or it leaves the wiki; userinfo (`user@`, `user:pass@`) leaves the wiki too, as does any other host (punycode and homoglyph look-alikes included). Following is frozen at F (`lib/links.ts`): the touched link must be visible (`checkVisibility`) and on top at the middle of one of its line boxes on screen (`pageElementAt`), or F is blocked (a link off screen is too, and the e2e builds' `interactPath` says so); its element and resolved address are kept, and after the worker's acknowledgment, just before `location.assign`, the game checks again that it is connected, visible, uncovered, at the same resolved address, still allowed and to the same path. Any change aborts as refused. Cases in the page-action gate (`adapters/test/pageActions.test.ts`) and `test/links.test.ts`.*

---

## 6. Service worker

### 6.1 Rules

- **Every listener is registered synchronously at the top level** (an event that restarts the worker is missed if its listener is added asynchronously).
- **No state in variables.**
- **Every message is validated.**
- **It listens only for player actions, install and start-up, and messages** (from the game, and from the relay while a game is active). No browsing-event listeners such as `tabs.onUpdated`: Chrome wakes the worker for every event that has a listener, and those fire during normal reading (ADR-016).

### 6.2 Modules

| Module | Responsibility |
|---|---|
| **Router** | Typed, schema-validated message dispatch |
| **Store** | The only writer of `chrome.storage`; schema versions; migrations; revisions; the local authority for saved data (ADR-011) |
| **Game coordinator** | Summon and dismiss; the `activeGame` record; injection on summon; **registering the relay on summon and unregistering it when the game ends; re-injection when `relay.pageLoaded` comes from the game tab's top frame** (ADR-016); ending the game when a relay message shows the game tab is gone |
| **Commands** | Toolbar click and shortcut → toggle in the current tab (if it's a Wikipedia article) |
| **Lifecycle** | `onInstalled`: defaults, migrations, first-run consent screen; on an update, unregister the relay and clear `activeGame` (the running game is orphaned anyway, Section 7.4). **No re-injection into open tabs is needed,** because nothing runs on pages until summoned |
| **Telemetry** (opt-in) | Counters and timing histograms buffered in `storage.local`, sent in batches (at most once an hour, and on browser start) via `fetch` to our endpoint; crash reports scrubbed (Section 10.3) |
| **Config** (post-MVP) | Declarative remote config (feature flags, off switches), cached with safe defaults |

### 6.3 The `activeGame` record (replaces v0.1's hand-off records)

```ts
type ActiveGame = {
  tabId: number;
  startedAt: number;
  hp: number;
  questStep?: string;
  spawn: { kind: "top" } | { kind: "fromLink"; linkText: string };  // where to appear next
  lastPage: { lang: string; pageId: number; rev: number };
};
```

- *As built (M1, plan K2): `lastPage` is `null` while the game is on a special page, which has no page identity (ADR-024, amendment 1); `game.ready`'s `page` is nullable the same way.*
- *As built (H1b, docs/plans/H1.md "Claims"): the record also names the holder: `documentId` (Chrome's, from 106), `epoch`, `ns` (a `crypto.randomUUID()` per committed claim), `activation` (system-clock ms) and `state` (`starting` after a summon, `transferring` after a page's claim, `active` after its `game.ready`).*
- *As built (H1b, docs/plans/H1.md "Claims" and "The boundary"):*
  - *One queue (`lib/sw/serial.ts`) runs every state-changing task in the worker: claims, Store operations, the hand, link travel, ending the game. A task reads `activeGame` and `inventory` and writes with nothing in between.*
  - *The holder is the document named by `activeGame.documentId`, messaging from frame 0. A message whose `documentLifecycle` was `cached` or `prerender` at sending never holds the game. Every write the game asks for (`store.op`, `game.held`, `game.linkUsed`, `inventory.*`, inserting holes, Escape) is admitted only from the holder.*
  - *Claims (`lib/sw/claims.ts`, pure): a later activation commits (epoch + 1, a fresh `crypto.randomUUID()` namespace, state `transferring`), the holder at the same activation is a duplicate, and an equal or earlier one is `superseded`. A summon always commits, at the click: the toolbar's probe returns the document's ID, and `game.js` and `relay.js` are injected into that document only (`documentIds`).*
  - *Activation: the relay reports `performance.timeOrigin + performance.now()` when it runs on a load, without waiting for the load event; it reports a restore at the `pageshow` time, which `game.resume` also sends, so whichever arrives first commits and the other is a duplicate. A prerendered page reports on `prerenderingchange`.*
  - *`game.ready` makes the holder `active` and returns the namespace in the arrival. From another document in the holder's tab it's refused (`stale`), and that game tears down (T8). While the game runs in another tab it answers `elsewhere` and commits nothing (T10); the answer "yes" (`game.claim`) is that summon's commit.*
  - *`store.op` is the operation message (H1a's `decideOp` with the holder's namespace, or none). The game still sends the M2 `inventory.*` messages; H1c moves it to `store.op` and removes them.*
- *As built (M2 S1): `activeGame` no longer holds the item in hand; the hand lives in `inventory` (Section 7.1), so it outlives the game and the browser session. A summon arrives holding whatever is in hand.*

- **Stored in `storage.session`,** written only by the service worker. That area isn't exposed to content scripts by default.
- **Stored as `{ rev, game }`** and written only through the write queue (Section 7.2): `rev` rises on every write, and ending the game stores `game: null` at the next revision rather than removing the key, so a write computed from an older record can't land after it. The worker acts on a change (the old tab's `game.stop`, the relay) only after the write resolved.
- **Written when the game sends `game.ready`** (with its page), not at the summon itself: only a game that actually started on an eligible article becomes active, and registers the relay (ADR-016).
- **Kept up to date** from the game's events (health change, quest step, link used), so it's always current. There's no "use exactly once" logic.
- *As built (M1 PR H; ADR-021, decision 5): `held?: Item` is the item the wizard carries through a link. `game.linkUsed` writes it with the spawn hint (empty hands clear an older one; since R2 the hand first, then the spawn), and the next `game.ready` hands it over and clears it in the same write. That one field is used exactly once, on purpose: a reload, or the page after next, starts empty-handed instead of holding a copy of something already thrown.*
- *As built (M1 P3; ADR-024, decision 4), superseding the line above: `held` is kept while held. `game.held` writes it on every confirmed grab and clears it (null) on a confirmed throw or put down, and `game.ready` returns it without clearing it. So any navigation (F or V, a plain click on a page link, Back, a reload) arrives holding the item, and on its own page it takes its hole again, never on the page twice. Nothing is copied: once thrown or put down, the record no longer has it.*
- **One game at a time is enforced by its existence.** Summoning in another tab asks "Move the wizard here?" On confirm, the old tab gets `game.stop` and the record moves. **F0 implements the minimal form:** the move happens without asking (the confirm dialog needs the screen layer's UI).
- *As built (M2 N3): the full form.* `game.ready` from another tab, while the game still runs in the tab the record names (the worker probes it), writes nothing and answers `{ elsewhere: true }`. The new tab's game then waits, paused, behind the claim card (a view of the pause menu's panel): "Your wizard is in another tab. Bring him here?" **Bring him here** sends `game.claim { confirm: true, page }`: the worker moves the record exactly as `game.ready` would, the old tab gets `game.stop` "moved", and the reply is the `Arrival`, so the wizard arrives holding the item in hand (the Store's hand; nothing is copied). **Leave him there**, or Esc, sends `game.claim { confirm: false }` (reply null, nothing changes) and tears that tab's game down; the first tab plays on. Where the record's tab no longer runs a game (closed, dismissed, gone to another page, or its page in the back/forward cache), `game.ready` moves the game without asking, as before. `e2e/where.spec.ts` (latency core) checks both answers with two tabs.

---

## 7. Saved data and navigation

### 7.1 Storage layout

| Area | Key | Content |
|---|---|---|
| `local` | `meta` | `{ schemaVersion }` |
| `local` | `profile` | `{ wizardName, createdAt }` |
| `local` | `inventory` | `{ rev, items: Item[] }`, where `rev` increases on every change |
| `local` | `progress` | Quests, stats |
| `local` | `consent` | `{ telemetry: boolean, crashReports: boolean, askedAt }`, stored as `{ rev, consent }` (null until the card is answered; M1 PR I) |
| `local` | `telemetryBuffer` | Pending anonymous counters (only if consented), stored as `{ rev, samples, crashes, added }`: at most 512 samples and 4 scrubbed reports (M1 PR I) |
| `local` | `notices` | As built (M2 N3): `{ rev, shown: Notice[] }`, the once-per-profile notices already shown, from a closed list (`NOTICES` in protocol; today only `"badges"`) |
| `local` | `ghostRuns` | Ghost runs (spike S12; ADR-021, decision 8), stored as `{ rev, pages: [{ lang, pageId, runs }] }`: the last 3 runs of each page, newest first, for the 10 pages recorded most recently; at most 64 KB a run. Page IDs are fine here: nothing is sent (M1 PR J). Runs of another format version are dropped on read (M2 G1: version 2) |
| `sync` | `settings` | Bindings, volume, reduced effects |
| `session` | `activeGame` | `{ rev, game: ActiveGame \| null }` (Section 6.3) |

- **The service worker is the only writer** (ADR-006).
- **Never use the content script's `localStorage` or IndexedDB.** Those belong to Wikipedia's origin.

```ts
type Item = {
  id: string;
  snapshot: PropSnapshot;                                            // the only drawing source (ADR-008)
  source: { lang: string; pageId: number; rev: number; anchor: Anchor };  // ADR-001, computed lazily
  // As built (M1 PR G): source also has normVersion, the anchor's BlockRef has copies (1 included),
  // and a text anchor has context: { before, after } (≤ 16 UTF-16 units each). protocol's savedSource builds it.
  // As built (M1 K2): source is optional; an item lifted on a special page has none (ADR-024, amendment 1).
  held: boolean;
  resting?: true;                                                    // as built (M2 S3): left on a page it has no home on; never with held
  acquiredAt: number;
  origin: "local";                                                   // Season 0: never economy data (ADR-011)
  season: "s0";
};
```

- **What the `protocol` schemas accept** for snapshots, items and `activeGame`, beyond the types above:
  - snapshot `text` and `linkText` up to 200 UTF-16 code units; a crate `label` up to 80
  - `colors` only as `rgb()` or `rgba()`, the form computed styles take, because they end up in our stylesheet
  - `role` is `crate` exactly when `kind` is; `label` and `colors` only on crates; images need `imageFile`, a file name without path characters
  - *as built (M1 P3):* `img` only on images: `src` up to 2048 characters, `https://` on exactly `upload.wikimedia.org` or `thumb.wikimedia.org` (no port, no credentials, no quotes or spaces), `w` and `h` its natural size in px, whole numbers 1 to 100 000. The game's hand-written guard (`isImageSrc`) and the schema agree on the same cases (`guards.test`)
  - `w` and `h` positive; `id` and `questStep` are tokens (1 to 64 letters, digits, `:`, `_` or `-`), never free text
  - `lang` is a wiki language code (`en`, `simple`, `zh-min-nan`); page and revision IDs are positive integers; `tabId` isn't negative
- **Season 0 saves carry over as badges only** (ADR-011). Badge eligibility comes from the tester roster on our side, not from these fields, which anyone can edit.

### 7.2 Writes

- **Optimistic concurrency:** `inventory.add { item, expectedRev }` → the service worker checks `rev`, writes, awaits the write, and replies with the new `rev`. A stale `expectedRev` is rejected and the game re-reads.
- **Write queue (owner decision D3, ratified with conditions on the week 3 report):** `chrome.storage` has no transactions, so the worker passes each record's writes through a small in-memory queue, one at a time, to keep read-check-write from interleaving. The queue only orders; `expectedRev` stays the correctness mechanism. A conflict retries (re-read, re-apply) at most 3 times, then the caller gets `stale`. Nothing is confirmed to the game before `storage.set` has resolved, so a worker that stops with writes still queued loses only writes nobody was told about. The queue lives in the coordinator's instance, never in a module-level variable. `activeGame` is the first record written this way (slice 3, built: `lib/sw/record-queue.ts`). A write is checked again right before `storage.set` and read back after it; inside the worker that makes each write atomic, and a write from outside the queue is caught when it lands before the read-back. Without transactions, one landing after the read-back can't be caught; only the one worker writes.
- **The HUD updates optimistically** and rolls back on `stale`.
- **Migrations** run in `onInstalled` and on startup.
- **Corrupt data** is copied to `quarantine:<timestamp>` and reset to defaults.
- *As built (M2 S1):*
  - *`inventory` is `{ rev, items }`: the hand is the one item with `held: true`, the bag every other item, at most 40 (`MAX_BAG_ITEMS`), so the record holds at most 41. Hand and bag share one record, so every move between them is one write and an item can't be in two places. The rules are pure functions in `protocol/inventory.ts` (`addToBag`, `removeItem`, `takeInHand`, `stowHand`, `putInHand`); `lib/sw/inventory.ts` applies them in the write queue. The game's requests carry `expectedRev`; `game.held` and `game.linkUsed` write the hand from the record as it stands (the active tab's confirmed grab is the authority). Every Store write needs the active game's tab; reads don't.*
  - *`take` with an item in hand swaps the two (nothing is dropped, even with a full bag); `stow` with a full bag, `add` to a full bag and a grab while holding with a full bag answer `full` (a new `Res` error).*
  - *Migrations run in `onInstalled` and before the Store's first read in each worker instance, not from an `onStartup` listener (the zero-idle-cost list stays as it is). `meta` absent reads as version 1 (M1 kept none); 1 → 2 moves nothing. A `meta` newer than the build is left alone; unreadable `meta` is quarantined.*
  - *Quarantine is built for `inventory` and `meta` (`RecordQueueOptions.quarantineAt`); other records are still only removed when corrupt.*
  - *Two tabs reach the one worker, so their writes share one queue; unit tests run 2 tabs × 25 seeded requests at once on interleaving storage and check that no item is lost or duplicated. Two worker instances on one storage aren't guarded beyond the read-back (record-queue.ts): Chrome runs one.*
- *As built (M2 S2), the bag:*
  - ***I** (`KeyI`, the `bag` action in `content/bindings.ts`) opens the bag with empty hands, closes it, or stows what's held. Esc closes an open bag before it would open the pause menu. A prop lifted around the article can't be kept (no saved anchor): I answers with a toast. While a grab or a throw waits for its answer, I does nothing.*
  - *The bag is a dialog in the screen layer (`render/bag.ts`), never the document layer, so the element budget doesn't see it (the gate checks this with 40 items). Each cell draws its item with the props' own drawing path (`drawLook`, `PROP_CSS`, the page's look), from the snapshot only (`itemLook` in `lib/props.ts`): an image draws its saved picture, from Wikimedia's hosts only. Items are scaled down to fit a 64 px cell, never up. Arrows, Home and End move between cells, Tab stays in the panel, Enter or Space or a click takes an item, and focus returns where it was on close. Opening, taking and stowing are announced in the HUD's live region (`Hud.announce`); the texts are in the locale file.*
  - *The loop pauses from the key press until the bag closes (`play.pause()`, as the pause menu does).*
  - *Nothing is optimistic: the game's requests go through `SaveAuthority` (`lib/store.ts`, the worker's messages, replies checked with protocol's `isInventory` and `isRev` guards; the latency build wraps it in `withLatency`), and the bag shows a change only once the Store confirms it. A take answered `stale` reads the record again and redraws the bag. While a take waits, I and Esc are ignored, so the bag can't close on an item the Store already moved to the hand. A stow reads the rev first and retries up to 3 times (a `stale` answer, or a hand that `game.held` hasn't written yet); a full bag answers with a toast and the item stays in hand. The hands are locked meanwhile (`props.lockHands`), so nothing already in the bag can be thrown.*
  - *A confirmed stow takes the prop out of the hands and off the page: its view and body go, its hole closes, and the room lets the object go (`heal`). A taken item arrives in hand as a link arrival does (`props.arrive`): on its own page it finds its spot and leaves its hole there; anywhere else it has no home.*

- *As built (M2 S3), where items live:*
  - *An item put down or thrown on its own page heals home as before; the throw clears the hand (`game.held` null) and the item leaves the Store.*
  - *One put down or thrown where it has no home (a prop with no target here: carried in through a link, or taken from the bag away from its page) rests on that page: `resting: true` on the item, out of the hand and out of the bag view (`bagOf`), still in the record. The game asks the Store first (`inventory.rest`, `SaveAuthority.restHeld`, a hand write from the active tab like `game.held`, with no rev), then the room's throw. A room refusal puts it back in the Store's hand; a Store refusal (`full`) keeps it in hand, with a toast.*
  - *Resting items count toward the 40, so there's always room for them to come back: `restHand` answers `full` with 40 out of hand. The 40 now counts the bag and the resting items together (`isConsistentInventory`, `addToBag`, `stowHand`, `putInHand`).*
  - *They come back to the bag (`returnResting`) whenever the worker sees the wizard leave: on every `game.ready` (a link, a reload, any navigation the relay follows, a summon in another tab) and when the game ends. A closed tab or a crash leaves them resting until the next `game.ready`, which brings them back. Nothing is ever lost.*
  - *Grabbed again on the page, a resting item goes back to the hand (`putInHand` takes it from wherever it is). It can't be taken from the bag or stowed while it rests.*
  - *Back on its own page, a bagged item's hole stays closed: holes are cut only for props in play, and a stow closes its hole at once (S2).*
  - *`resting` is an optional field on the saved item. `schemaVersion` stays 2: no build has saved a version 2 record without it, and version 2 records without it read as before.*
  - *The write queue's read-back now compares records as data, whatever the key order (`canonical` in `record-queue.ts`). An item gaining `resting` was written, read back with its keys in the schema's order, judged "different", retried, and refused by its own second application. Older updates happened to keep the schema's key order.*

- *As built (H1a, docs/plans/H1.md "Operations"):*
  - *`inventory` is `{ rev, items, ops, hw }` from `SCHEMA_VERSION` 3. `ops` keeps the last 64 decisions `{ ns, seq, payloadHash, status, committedRev }`; `hw` maps the last 8 namespaces to their highest decided `seq`, the most recently decided last. The 2 → 3 migration adds `ops: []` and `hw: {}`, keeping `rev` and the items; it writes the inventory before `meta`, so a migration stopped in between finds a version-3 record and leaves it.*
  - *`decideOp` (protocol `store-ops.ts`, pure) is the admission table: in the current namespace `hw + 1` is decided, recorded and written with the state in one record; at or below `hw` the record answers (same payload hash: its status; another: `conflict`), and a pruned one is `expired`, never applied; above `hw + 1` is a `gap`. Another namespace, or none, is never admitted. Every decision, `invalid`, `full` and `stale` included, advances `hw`. `stale` is the `expectedRev` check, kept as one of the payload's checks.*
  - *Replies are `{ seq, status, committedRev, currentRev, state }`, the state always the one at `currentRev` (sending it on every reply is a superset of "when state changed", and keeps one shape).*
  - *The worker runs it as `inventory.apply(op, currentNs)` inside the write queue's task; the queue's update now receives the record's revision. The worker's own writes (returning resting items, the hand on an update, `setHand`) change only the items and keep `ops` and `hw`. H1b supplies `currentNs` and the `store.op` message; H1c moves the game's requests onto it.*
- *As built (H1c, docs/plans/H1.md "Operations", I8–I11, "Recovery"):*
  - *The game changes the Store only by `store.op`. `game.held` and `inventory.add`, `remove`, `take`, `stow` and `rest` are gone from the schemas and the router; `inventory.get` stays for reads. `lib/store-session.ts` replaces `lib/store.ts`: it numbers operations from 1 in the namespace the Arrival carries (`game.ready`, `game.claim`, `game.resume`), keeps one in flight and queues the rest, and repeats an unanswered one with the same `seq` and payload (after 250 ms when the send failed outright). An operation in flight when a new namespace arrives keeps its own; queued ones take the new one. The `SaveAuthority` the bag and putting down use is a facade over it (`ok` → the new `rev`; `full`, `invalid` as themselves; `stale`, `conflict`, `expired`, `gap` → `stale`), and a hand write is `{ kind: "hand", item }`. `game.linkUsed` waits until no operation is in flight or queued. The latency build delays the session's messages through `withLatency`, as before.*
  - *The view (I8): a state from any reply or read is applied only when its `rev` is above the view's. A rejection (I9) applies the state its reply carries before the caller hears of it, so the first frame after it shows the Store; the items it names take no new operation until the view reaches its `currentRev` (answered at once with `locked`, without a message). A message the router refuses names no revision: its items wait for the re-read it triggers. The game shows a toast (`toastStoreRejected`) only for a refused hand write and puts the Store's hand back in the props (`props.reconcile`); the bag, stow and rest already say why themselves.*
  - *Reconnecting (I11): an operation unanswered for 2 s (`RECONNECT_MS`) pauses play, shows `noticeReconnecting` and sends it again; the first answer clears it, play resumes unless the pause menu, the bag or the claim card is open, and the session reads the Store again. A context that is gone still tears down through the existing orphan check (Section 7.4).*
  - *Recovery: `inventory.recoverHand()` (was `stowOnUpdate`) moves an item in hand to the bag, or leaves it in hand when the bag is full and answers `kept`. It runs in the worker's queue wherever no live game holds the hand: a summon's commit at the click, a `game.ready` takeover of a game that stopped, `onInstalled`, and `runtime.onStartup` (allowed by the zero-idle gate; it does nothing while an `activeGame` is recorded). A summon's game therefore no longer arrives holding what an ended game held, unless the bag was full: then the Arrival's `keptInHand` is true and the game shows `toastHeldBecauseFull`. A transfer (a link, a reload, Back) and `game.claim` from a running game carry the hand as before.*
- *As built (H1d, docs/plans/H1.md "Tests"):*
  - *The harness (`apps/extension/test/h1/harness.ts`) runs the real router, coordinator and Store over the in-memory browser (`test/support/fake-browser.ts`, shared with `coordinator.test.ts`) and real store sessions as games, joined by a simulated network in virtual time that delays, reorders, duplicates, drops and tampers with messages, can restart the worker between any two of them, and can stop it just before or just after its storage write. The worker handles one delivered message at a time; after each, an independent reference model (`test/h1/model.ts`, no Store code) takes the same step and storage must equal it (I1–I7). Every game's view is checked on every simulated frame (I8), every rejection against its reply (I9), and the holder's view against storage once everything settles (I10).*
  - *`named.test.ts` holds T1–T22, each at 0 and 250 ms. T20 as built: an operation of the old namespace that was never decided answers `expired`; one that was decided answers its recorded status, as the Operations table says for a record still present; neither writes. T15 covers the rejections a live game can be shown (`stale`, `invalid`, `full`, `conflict`); `expired` only reaches a game that no longer holds the session, which tears down (T9, T12, T14). T23: `packages/protocol/vitest.config.ts` replaces `globalThis.Function` with a counter in every protocol test file, and each file must end with zero calls, so every schema's valid and invalid samples (guards.test's mutants included) parse without generating code.*
  - *`random.test.ts` runs seeded sequences of 30 player and browser actions (grab, throw, stow, take, put down, add, remove, read; summon in two tabs, dismiss, crash, links, reloads, Back and Forward, "Bring him here", worker restarts and deaths, updates, browser restarts, closed tabs, late relay reports) with every fault on, and must reach every operation status, claim decision and fault. `pnpm test` runs 1,000 seeds per latency; the H1 evidence run is `H1_SEEDS=10000 H1_STATS=<file>` (about a minute).*
  - *The worker's direct Store methods (`add`, `remove`, `take`, `stow`, `rest`) are gone; `inventory.test.ts` drives the Store through `apply`, and its two-writers test gave way to the harness.*

### 7.3 Following a link with the wizard

```
Game (article A)                    Service worker                Tab (article B)
────────────────                    ──────────────                ───────────────
wizard touches a link + interact
game.linkUsed { linkText } ───────▶ activeGame.spawn = fromLink
                                    (await the write)
              ◀─────────────── ok
location.assign(link.href)  (only after the ok)
                                                                   page loads
                                                                   relay runs (registered
                                    relay.pageLoaded ◀──────────── during play)
                                    sender.tab.id ===
                                     activeGame.tabId, top frame
                                    inject game.js ──────────────▶ game starts
                                                                   game.ready → gets
                                                                   activeGame, spawns
                                                                   the wizard, still
                                                                   holding its item
                                                                   (inventory.held)
```

- **Navigation waits for the acknowledgment,** so the spawn hint is never lost.
- **If the article loaded isn't eligible** (for example, a special page), the game shows a toast and stays paused until the player returns to an article.
- *As built (M1 PR H):*
  - *Interact is **F**. The touched link is the nearest to the wizard's hands among page links whose line boxes (`Range.getClientRects`) meet the wizard's box, 4 px of slack, and link props whose box does. A click on a link prop follows it too, and the page under it gets no click. The click waits 350 ms first: a double click, or a click that ends a text selection, selects the prop's text instead (ADR-023, as built E3).*
  - *What goes along is the prop in hand, granted and not being thrown, as an `Item` with its saved anchor (`savedSource`, computed at the grant). Empty hands send `held: null`.*
  - *`game.ready`'s reply is `{ held: Item | null }`. The new page's game takes the item in hand through the room authority, like a grab, once the first level is in.*
  - *Back on the item's own page (same language and page ID), it finds its spot again from the saved anchor (`liftableAtAnchor`, on screen or not) and, if the kind and text still match, opens its hole there and heals home as usual. The item is never on the page twice. Anywhere else it has no home: thrown, it rests where it lands until it's grabbed again or the wizard leaves without it, and then it's gone (one held item, ADR-021 decision 5; the M2 Store keeps items).* *As built (M2 S3, replacing #83 decision 3): it's no longer gone. It rests there until the wizard leaves the page, then it's back in the bag (Section 7.2).*
  - *An image from another page draws its file name in a frame, until drawing images from file names arrives with the Store (M2).*
  - *A refused `linkUsed` (another tab holds the game) navigates nowhere.*
  - *Not built yet: the toast and pause on an ineligible destination (the game just doesn't start there, as on any ineligible page).*
- **Page-transition animation (spike S6):** cross-document View Transitions need both pages to opt in. A `document_start` CSS opt-in can be registered with `scripting.registerContentScripts` only while a game is active. Caveat: while registered, it also applies to the player's other Wikipedia tabs, and the spike decides whether that's acceptable.

### 7.4 Back/forward cache, updates, crashes

- **Back/forward cache:** pause on `pagehide`. Content scripts don't run again on a restored page, so the relay sends `relay.pageLoaded` again on a `pageshow` with `persisted: true`; the re-injection is harmless because injection is idempotent. The summon page gets the relay by injection when the game starts there (ADR-016, amendment 5). The existing instance re-reads `inventory` and `activeGame` before resuming.
  - *As built (M2 N1):* a `pagehide` with `persisted` parks the game (`play.park`, a hold of its own, so the pause menu and a tab shown again can't start the loop), closes the bag and saves the ghost run so far; a new run starts with the resume. A `pagehide` without it (the page unloads) tears down as before. On `pageshow` with `persisted`, the game asks `game.resume`: the worker answers like `game.ready` (the page becomes the game's `lastPage`, resting items go back to the bag, the hand comes back) while the game is still this tab's, and `null`, changing nothing, if it ended or moved to another tab meanwhile. On `null` the page tears down, which restores it. Otherwise `props.reconcile` matches the page to the Store's hand: carried-in props not in hand leave the page (they are in the bag now), a prop in hand the Store no longer holds leaves the hands and its hole closes, and the Store's hand, if the page doesn't hold it, arrives as through a link. Link travel can follow links again. The relay's `relay.pageLoaded` still injects `game.js`, which finds the instance and stops. M1's teardown on every `pagehide` is gone.
- **Extension update while playing:** the running script is orphaned and extension APIs start throwing ("Extension context invalidated"). The game checks `chrome.runtime.id` before every bridge call. If it's gone, it tears down and shows "The wizard was updated. Press the toolbar button to continue." The new worker's `onInstalled` unregisters the relay and clears `activeGame`, so nothing of the old game lingers.
  - *As built (M2 N2):* `onInstalled` first puts the item in hand into the bag (`inventory.stowOnUpdate`, since H1c `recoverHand`; with the bag full it stays in hand, still kept, and the next summon arrives holding it, saying why), then ends the game. The game reads its toast text at start, since `chrome.i18n` throws once the extension is gone. It checks `chrome.runtime.id` before every request and, because play can go a long while without one, once a second (`ORPHAN_CHECK_MS`). On loss it tears down once and shows `toastUpdated`. An extension API throwing inside a frame for the same reason ends the game the same way, not as "The wizard tripped". Every `getMessage` call in the game falls back to the key instead of throwing. The e2e test reloads the extension with chrome://extensions' reload button in developer mode, since `chrome.runtime.reload()` only unloads an extension loaded from the command line.
- **Crash:**
  - error boundary per frame → teardown → "The wizard tripped" toast
  - with consent, a scrubbed crash report, including the last 60 s of commands, which makes the crash reproducible in Node
- **Degradation watchdog:** frames over 50 ms for 2 s straight → fewer props, no world effects, lower-resolution screen effects.

---

## 8. Messages (game ↔ service worker)

```ts
type Req =                                                    // game → service worker
  | { v: 1; t: "game.ready"; page: PageRef }                 // the game started on an eligible article; reply null until
                                                              // the Store (slice 4) returns activeGame, settings, consent.
                                                              // As built (M1 PR H): reply { held: Item | null }, the item
                                                              // in hand (kept while held, M1 P3)
  | { v: 1; t: "game.resume"; page: PageRef }                // as built (M2 N1): back from the back/forward cache;
                                                              // reply as game.ready, or null if the game ended or moved
  | { v: 1; t: "game.toggle" }
  | { v: 1; t: "game.shortcut" }                              // reply { shortcut: string }: the summon shortcut, "" if
                                                              // Chrome assigned none (M1 PR F, the pause menu's Controls)
  | { v: 1; t: "game.claim"; confirm: boolean }               // "move the wizard here?"
                                                              // as built (M2 N3): { confirm, page: PageRef | null }; asked
                                                              // after game.ready answered { elsewhere: true }. Reply: the
                                                              // Arrival (confirm) or null
  | { v: 1; t: "notice.once"; notice: Notice }                // as built (M2 N3): reply { show: boolean }, true the first
                                                              // time only (the `notices` record, Section 7.1)
  | { v: 1; t: "game.linkUsed"; linkText: string; held: Item | null }   // as built (M1 PR H): the item in hand goes along
  | { v: 1; t: "game.held"; held: Item | null }             // as built (M1 P3): what's in hand, on every confirmed grab;
                                                              // null after a throw or put down. Stale from another tab.
                                                              // Removed in H1c with inventory.add/remove/take/stow/rest:
                                                              // every change is a store.op (Section 7.2)
  | { v: 1; t: "game.state"; hp?: number; questStep?: string }
  | { v: 1; t: "inventory.get" }
  | { v: 1; t: "inventory.add"; item: Item; expectedRev: number }
  | { v: 1; t: "inventory.remove"; itemId: string; expectedRev: number }
  | { v: 1; t: "inventory.setHeld"; itemId: string | null; expectedRev: number }   // as built (M2 S1): replaced by
                                                              // inventory.take { itemId, expectedRev } and inventory.stow { expectedRev }
  | { v: 1; t: "inventory.rest"; itemId: string }             // as built (M2 S3): the hand left resting on a page it has no
                                                              // home on; reply { rev }, or "full" / "invalid" (Section 7.2)
  | { v: 1; t: "progress.update"; patch: ProgressPatch }
  | { v: 1; t: "telemetry.count"; metric: MetricName; value: number }   // dropped if no consent
  | { v: 1; t: "crash.report"; report: ScrubbedReport }                 // dropped if no consent
  | { v: 1; t: "consent.set"; telemetry?: boolean; crashReports?: boolean }  // R3: the switches that changed, at least one; reply: ConsentState as saved
  | { v: 1; t: "consent.get" }                              // R3: reply ConsentState
  | { v: 1; t: "ghost.save"; run: GhostRun }                  // S12: kept on the device, never sent
  | { v: 1; t: "ghost.list"; page: PageRef }                  // reply: { runs: GhostRun[] }, newest first
  | { v: 1; t: "relay.pageLoaded" };                         // from the relay, not the game (ADR-016)

type Res<T> = { ok: true; data: T } | { ok: false; error: "stale" | "invalid" | "locked" | "internal" };
                                                              // as built (M2 S1): also "full" (the bag holds 40)

type Push =                                                   // service worker → game
  | { v: 1; t: "game.stop"; reason: "dismiss" | "moved" | "update" }
  | { v: 1; t: "game.claimRequest" };
```

- **`MetricName` is a closed list** defined in `protocol` (`METRICS_VERSION` 1). The telemetry pipe can't carry free text, so it can't carry page data even by accident. Each sample is a name and one bounded number, with no other fields:

  | Metric | Value |
  |---|---|
  | `session_length_s` | Whole seconds of one play session, 0 to 86,400 |
  | `summons` | Count since the last batch, 0 to 65,535 |
  | `items_carried` | Items carried to another article since the last batch, 0 to 65,535 |
  | `frame_ms_bucket` | One frame's duration as its bucket: 8, 16, 33, 50, 100 or 250 ms (an upper bound), or 1000 for anything slower |

  Ratified as metric list v1 (2026-12-01). Adding a metric bumps `METRICS_VERSION` and updates the privacy disclosures in the same PR (ADR-014).
- **No long-lived ports.**
- **Implemented in `protocol/messages`** (`MESSAGES_VERSION` 1), with every request, reply and push schema-validated. Still missing because their payloads aren't specified yet: `progress.update` (`ProgressPatch`) and the rest of the `game.ready` reply (its settings shape, Section 7.1; M1 PR H added `held`). They're added together with those definitions. `crash.report` landed in F0 week 2 (Section 10.3).

---

## 9. Performance budgets

| Item | Budget |
|---|---|
| Cost while no game is active | **Zero:** nothing injected or registered, service worker not woken |
| Cost while a game is active, per Wikipedia page load in any tab | The relay (under 1 KB, no work beyond one message) and one service-worker wake-up |
| `game.js` including assets | ≤ 400 KB gzipped (Planck is reported at about 70 KB gzipped; the asset atlas is kept ≤ 150 KB) |
| Summon → playable | ≤ 500 ms on a typical article: the median of 5 summons on every full-page fixture, checked on the reference machine before each tester build (`pnpm startup:reference`; ADR-019 amendment 2). In CI: the scan's units before playable within each fixture's counted limit (the hard gate), and the median recorded, failing only above 1,000 ms |
| Per frame | Engine ≤ 3 ms, physics ≤ 2 ms, drawing ≤ 2 ms. Engine + drawing + camera (ADR-019): wall clock p95 ≤ 5 ms and p99 ≤ 8 ms over at least 1,000 play frames; in every frame at most 5 sim steps and one document-layer write per drawn entity; no layout read in the frame. Scanning (week 2 ruling 4, week 3 rulings 1 and 2; the unit of work is a line): before playable, wall clock p95 ≤ 8 ms and no frame over 16 ms; during play, wall clock p95 ≤ 2 ms and p99 ≤ 4 ms; in every frame, the scan's own work within its caps (ADR-017, amendment 1: before playable ≤ 2,200 layout reads and ≤ 4,000 elements walked, during play ≤ 800 and ≤ 1,000). Pooled over at least 60 loading frames and 1,000 play frames on the longest fixture (United States while the long article is pinned); for the wall-clock percentiles (the nightly `timing` project), pooled until the sample is stable (week 6, answer 5): at least 3,000 play frames and the running play p99 after each of the last 3 summons within ±0.1 ms; a sample that hasn't settled by 40 summons fails |
| Elements in the document layer | ≤ 100 (pooled) |
| Dynamic props / active static bodies | ≤ 150 / ≤ 300 |
| Live pieces (physics P1) | ≤ 60 words in the zone; dynamic props (pieces included) ≤ 150 (measured: 150 awake holds the frame-budget gate on United States) |
| Extra memory while playing | ≤ 100 MB |
| Longest article in the fixtures | ≥ 50 fps |
| Element classification | ≤ 0.2 ms per element, on contact only; cached |
| Affordance hints on screen | ≤ 10 |

---

## 10. Security and privacy

### 10.1 Threats

| Threat | Mitigation |
|---|---|
| Page scripts tamper with the game | Isolated world (separate globals and prototypes); we never listen to `window.postMessage` |
| Page detects our layers | Closed shadow roots, random IDs, nothing web-accessible, nothing injected unless summoned. Accepted: while playing, a page can tell elements were added |
| Malicious content in Wikipedia text | Only `textContent` is read. Props are drawn from snapshots by our stylesheet, so **no page HTML ever enters our layers** |
| Forged messages | Accept only `sender.id === chrome.runtime.id`, from a tab whose URL matches `https://*.wikipedia.org/*`; schema validation on every message |
| Remote code | None. Remote config (later) is declarative and schema-validated |
| Supply chain | Lockfile, a short audited dependency list, a CI check for WebAssembly or remote loading in bundles |
| Telemetry leaking reading history | Closed metric list; no free-text fields; reports scrubbed (Section 10.3); opt-in only |
| The game triggers a harmful page action (an account change, a form submission, leaving the site) | Code-level allowlist with default deny; blocked-category checks before every action; deliberate key press required; dedicated safety tests (Section 11) |

### 10.2 Privacy

- **Without consent:** the only network traffic is same-site calls to Wikipedia's API.
- **With consent:** anonymous counters and timing ranges, plus scrubbed crash reports, go to our endpoint.
- **Never sent:** no URLs, titles, page IDs, revision IDs or text content, ever.
- *As built (review fix, 2026-12-11):* the worker reads consent again just before it sends a batch and drops what a switch that's off no longer covers, so a sample counted while consent was being withdrawn never goes out.
- *As built (R3; external review 2026-12-30, findings 4 and 8):*
  - **The switches show the worker's consent.** `lib/consent-client.ts` holds the game's view. On arrival and on a back/forward restore (`game.resume`), the menu takes the worker's consent, so a page that sat in the cache while the player changed consent elsewhere shows the change.
  - **One switch, one field.** A Privacy switch sends only its own field; the consent card answers both. The worker merges the change into the record and replies with consent as saved, which the menu shows. A reply older than the latest change shows nothing. A write the game can't confirm re-reads consent (`consent.get`); with no answer at all, the menu goes back to the last consent the worker confirmed.
  - **An opt-out fails closed (R5).** Turning stats off sets a latch in the game at once: stats stop, and the switch shows off. Only the worker's acknowledgment of a later opt-in (the reply to the latest request that set stats) clears it; no failed write, re-read, `game.resume` or `game.ready` does. While the worker still has stats on, Privacy shows "Not saved yet." with Try again, which sends the opt-out again. A disposed client sends nothing, not even the re-read.
  - **Stats on the safe side.** Frame samples stop the moment stats are turned off, and start only once the worker confirms they're on.
  - **Delivery outside the queue.** A queued task (a game ending, a summon) only stores its samples; `flush` sends from the stored buffer without holding the queue. Each try is aborted after 5 s (`SEND_DEADLINE_MS`, an `AbortSignal`); a batch gets 3 tries (`SEND_TRIES`), 1 s and then 2 s apart, consent read again before each. Whatever the endpoint didn't accept stays for the next batch. A summon's batch now carries the summon's own count (it used to go in the next batch).
  - **Before any endpoint is set (architect, 12-30):** a stored outbox with a batch id is required. A batch is sealed with its id in `chrome.storage` before it's sent, and the endpoint drops a repeated id, so a send whose answer was lost can't count its samples twice. Until then the endpoint stays empty in every build but e2e.
- **Telemetry endpoint:** doesn't log IP addresses; it may use them briefly for rate limiting.
- **Data controls:** a pause-menu entry (and later the options page) for export, delete and changing consent.

### 10.3 Crash report scrubbing

- **Stack traces** are reduced to our own file names and line numbers.
- **Error messages are never sent,** because they can quote page text or URLs. Only the error's class name (`TypeError`) travels, and `ScrubbedReport` is a closed schema like the metric list.
- **Command logs** contain commands only (`move`, `jump`, `grab#3`…), with block IDs replaced by local indexes. No text, no anchors.
- **Environment:** extension version, browser version, OS family, skin name, and the platform density setting.

**As built (F0 week 2):** `ScrubbedReport` is in `protocol` (vocabulary in `crash.ts`, Zod schema in `schemas/crash.ts`, guard `isScrubbedReport`), and travels as the `crash.report` message. Every field is a closed list, a bounded number or a pattern that can't hold words:
- `where`: `game`, `worker` or `relay`.
- `errorClass`: the built-in error classes and the DOMException names the game can meet (`QuotaExceededError`…), else `Other`. Only real `Error` and `DOMException` objects count; a thrown object posing as one is `Other`.
- `frames`: at most 32 `{ file, line, col }`, from our own extension URLs only; `file` is `game.js`, `background.js`, `relay.js` or `chunk`. No function names.
- `commands`: at most 1,024 `{ f, c }` (fixed-step frame, command), enough for the last 60 s of input changes, each command rebuilt from its known fields. The command vocabulary (`move`, `jump`, `crouch`) now lives in `protocol/commands.ts`; the sim uses it from there.
- `env`: `ext` (one to four dot-separated numbers), `browser` (`chrome`, `edge` or `other`, and a major version, from `userAgentData.brands`), `os` (from `userAgentData.platform`), `skin` (from the body's `skin-*` class; Vector 2022 wins over the `skin-vector` class its body also has), `density`.

The scrubber is `scrubCrash` in `effects`. *As built (M1 PR I):* the service worker keeps a valid report only with consent to crash reports, and sends it at once with whatever else waits (a crash ends the game, like a dismissal).

**Store listing permission justifications:**
- `storage`: save progress and settings
- `scripting`: load the game only when summoned
- Wikipedia access: the game only works on Wikipedia

---

## 11. Testing

| Level | What | Tools |
|---|---|---|
| **Unit** | Engine systems, controller (all three density presets), combat math, normalization, anchor codec, Store migrations | Vitest |
| **Replay** | Recorded command logs replayed on saved levels must produce identical events (same runtime) | Vitest + fixtures |
| **Golden** | Normalization identical across both HTML engines (ADR-001 cross-engine test); output matches golden files stamped with `normVersion`. Synthetic page pairs live in `packages/protocol/test/golden`; every page captured in both engines is compared too (`packages/protocol/test/normalize.engines.test.ts`), reference lists as a set (ADR-001) | Vitest + fixtures |
| **Property** | Anchor round-trips; two-tab and back/forward-cache interleavings never duplicate items | fast-check |
| **Anchor invariance and survival** | Spike S11, then permanent: random anchors resolve to the same character across widths, text sizes, skins and desktop/mobile; revision pairs re-anchor at the target rate | Playwright + Vitest on fixtures |
| **Layout** | Real Chromium, widths 360–2560 px, every text size, light and dark, Vector 2022 and old Vector: platforms produced per preset; layers stay above the sticky header and page previews | Playwright on locally served fixtures |
| **Restore** | See below | Playwright |
| **End-to-end** | Summon → play → grab → use a link carrying the item → dismiss | Playwright, Chromium with the unpacked extension |
| **Latency** | The end-to-end suite rerun with the local authority delaying replies by 250 ms (ADR-011) | Playwright |
| **Zero idle cost** | Browse fixture pages without summoning: no injection, no service-worker wake-ups. After a dismiss, no registered content scripts remain | Playwright + service-worker event tracing |
| **Performance** | Section 9 budgets | Playwright traces |
| **Live canary** | Daily summon on several live articles; alert on scan failures | Scheduled CI |
| **Page-action safety** | Fixture pages containing every kind of Wikipedia control (watch star, edit links, search form, collapsibles, audio): only allowlisted actions can fire. A property test sends *interact* to every element on every fixture: no form submission, no navigation outside main-namespace articles, no account endpoint is ever hit | Playwright + request interception |
| **Classifier coverage** | Every element on every fixture gets a profile; unknown elements fall back to `crate` without errors | Playwright + Vitest |

**The restore test, made reliable:**
- **On fixtures:** fixtures are saved **with Wikipedia's scripts removed**, so the DOM can't change by itself. The one exception is MediaWiki's inline config script in the head: the game reads its page identity from that script's text (Section 5.3). It runs once while the page parses and never again, so the DOM still can't change by itself. After any session and a dismiss, the DOM must be byte-identical to before summon.
- **On live pages:** the comparison isn't against "before," because Wikipedia's scripts change the page over time. It's against a **control tab** that loads the same article at the same time and waits the same duration without the extension acting. Expected difference: none attributable to us.

### 11.1 CI gates (from the first commit)

**Which lane runs each gate (pull request, nightly, weekly) is set by ADR-022.** Every gate below still exists; ADR-022 only decides when it runs.

These checks fail the build. They're cheap to set up while the codebase is small, and they keep the architecture from eroding.

| Gate | Fails the build when | Runs in (`.github/workflows/ci.yml`) |
|---|---|---|
| Zero idle cost | Browsing fixture pages without summoning injects anything or wakes the service worker | `pnpm test`: the worker may only register listeners for player actions, install and start-up (`apps/extension/test/zero-idle-listeners.test.ts`), because any event with a listener wakes it. `pnpm test:e2e`: pages browsed without a summon are byte-identical to the same pages in a browser without the extension, and after a summon and a dismiss `scripting.getRegisteredContentScripts()` is empty (ADR-016) |
| Restore | A fixture's DOM after a session and dismiss differs from before summon | `pnpm test:e2e` (`e2e/restore.spec.ts`) |
| Import rules | A package imports across a forbidden boundary (Section 4.2) | `pnpm lint`: the boundary table in `eslint.config.mjs` mirrors Section 4.2 (type-only edges included), plus no relative imports between packages, no clocks or `Math.random` in `sim` and `protocol`, no `eval`, no `innerHTML`, no page storage |
| Bundle budget | `game.js` exceeds 400 KB gzipped, or `relay.js` exceeds 1 KB (ADR-016) | `pnpm gates` (`tools/gates/bundle-size.ts`) |
| No playtest tools in production | The production build contains the S1 tuning panel or level inspector | `pnpm gates` (`tools/gates/playtest-tools.ts`) |
| Telemetry endpoint empty | The production build carries a telemetry endpoint, or the marker that lets the gate read it is missing | `pnpm gates` (`tools/gates/endpoint.ts`; M1 PR I) |
| Default shortcut | The built manifest has no `suggested_key` for `toggle-game`, or it uses Alt on a MediaWiki access key or matches a Chrome, Edge or text-editing default (Section 3) | `pnpm gates` (`tools/gates/shortcut.ts`) |
| Classifier coverage (S10) | On a full-page fixture, an element inside the article content gets no complete profile or classification throws; the nightly `timing` project also fails a p95 above 0.2 ms per element | `pnpm test:e2e` (`e2e/classifier.spec.ts`) |
| Element budget | The document layer holds more than 100 elements at any after-frame check while playing on the longest fixture, with hints and thrown props (ADR-021, decision 10) | `pnpm test:e2e` (`e2e/element-budget.spec.ts`) |
| Hit reactions | A prop dropped on a paragraph, a heading or a table makes no reaction there or more than one, or more than 4 hits are classified in one frame (ADR-021, decisions 1 and 2) | `pnpm test:e2e` (`e2e/reactions.spec.ts`); `pnpm test` (`apps/extension/test/reactions.test.ts`) |
| Frame budget | The longest fixture runs below 50 fps, or a per-frame budget in Section 9 is exceeded | `pnpm test:e2e` (`e2e/frame-budget.spec.ts`): on the longest captured page while the wizard runs and jumps for at least 1,000 frames: ≥ 50 fps, ADR-019's checks (game frame p95 and p99, steps and draws per frame, and no layout forced from `game.js` while playing, by Chrome trace); minor collections logged; the scan budgets of Section 9 over at least 60 loading frames and 1,000 play frames pooled from summons of the longest fixture (in the `timing` project, until stable: at least 3,000 play frames and the running play p99 within ±0.1 ms over the last 3 summons, at most 40 summons; answer 5), with the work caps of ADR-017 in every frame, rescan restarts bounded, and the first scan finishing at a 4× CPU slowdown (`e2e/layout-scan.spec.ts`); the scanner's yield after every unit and its frame plans proven on a fake clock (`packages/adapters/test/scanner.test.ts`). Physics joins the frame budget with slice 3 **As built (ADR-022, plan A0):** every lane asserts the counted checks (frames recorded, steps and draws per frame, forced layouts, the scan's work caps and restarts); the fps and the game and scan wall-clock percentiles are asserted only by the nightly `timing` project (the `@timing` tests, one worker; `pnpm test:timing`) |
| Start-up | The scan's units before playable over the fixture's limit, or summon → playable over 1,000 ms at the median of 5 summons (a catastrophe guard; ADR-019 amendment 2) | `pnpm test:startup` (`e2e/startup.spec.ts`, ADR-019 amendments 1 and 2), its own CI job beside the gates (week 5, ruling 4): every full-page fixture, both engines, at 0 ms and, since slice 3, at 250 ms (project `startup-250`, against the latency build; week 5, ruling 4). The limits are the same at both: units before playable don't depend on latency (measured locally on every fixture, identical at 0 and 250 ms; at 250 ms the slowest median is United States, 313 ms legacy, 288 ms parsoid); p90 reported; limits in the spec's table (1.5× the most units seen in 10 local runs); a fixture without a limit fails. United States and List of tea companies also report the scan's work before playable and minor and major collections, from a sixth, traced summon The 500 ms median is checked on the reference machine before each tester build: `pnpm startup:reference` (the same spec with `STARTUP_BUDGET_MS=500`; it logs the machine's CPU) |
| Page-action safety | Any action outside the allowlist fires (Section 5.13) | `pnpm test` (`packages/adapters/test/pageActions.test.ts`): every element of a page holding every kind of Wikipedia control |
| Latency | The end-to-end suite fails with the local authority delaying replies by 250 ms (ADR-011) | `pnpm test:latency`, its own CI job, `latency`, beside the gates (week 6: the suite at 0 ms and at 250 ms no longer fit the gates job's 20 minutes together; the gates job runs it at 0 ms, `test:e2e:zero`). The suite runs against a second build, with `WXT_LATENCY_MS=250`; `pnpm test:e2e` runs both locally. It checks that the build carries the delay, and `latency.spec.ts` times a real grab: `grab.granted` comes back no sooner than the build's delay (250.9 ms measured locally at 250, 0.1 ms at 0), and nothing is lifted before it |
| Telemetry | A metric outside the closed list, or any page identifier, enters the telemetry pipe | `pnpm test`: the closed list and sample schemas in `protocol`; the service worker's telemetry module (`lib/sw/telemetry.ts`: nothing kept or sent without consent; the game may send frame buckets only) |
| Permissions | The manifest's required permissions change (ADR-014) | `pnpm gates` (`tools/gates/permissions.ts`), which also fails on `content_scripts`, `web_accessible_resources` or a popup |
| Normalization | Golden outputs change without a `normVersion` bump (ADR-001) | `pnpm test` (`packages/protocol/test/normalize.golden.test.ts`) |
| Anchor invariance (S11) | An exact anchor fails a check in a layout of the matrix (ADR-020, decision 4), or a skin's capture normalizes to other blocks than Vector 2022 (decision 3) | Text: `pnpm test` (`packages/protocol/test/normalize.skins.test.ts`). Geometry: the `s11-matrix` job, beside the gates (`pnpm test:matrix`, `e2e/anchors-matrix.spec.ts`): a pairwise cover of ADR-020's matrix on pull requests (37 layouts), the full matrix on pushes to `main` (360 layouts), 200 anchors each, pass bar 100%; every full page at 1280 and 360 px also runs in `pnpm test:e2e` (`e2e/anchors.spec.ts`). Revisions: `pnpm test` (`packages/protocol/test/resolve.revisions.test.ts`; decision 6): nothing wrong or deleted at high confidence, and the right-at-high targets |
| No WebAssembly or remote code | A bundle contains WebAssembly or loads code from a URL (Section 10.1) | `pnpm gates` (`tools/gates/remote-code.ts`) |
| No code generation in the game | `game.js` or `relay.js` contains a call to `Function` (with or without `new`), an alias of `Function` or `eval`, `eval(`, either one reached through the global object (`window.eval(`), by name (`["eval"]`) or as `(0, eval)`, or a string-argument `setTimeout`/`setInterval`; or `background.js` contains more such sites than the count recorded for the pinned Zod version (Section 4.3). Minified Zod spells it `Function(``)` and `let e=Function … new e(…)`, which a literal `new Function(` pattern misses; the gate's own tests cover those forms | `pnpm gates` (`tools/gates/codegen.ts`; the count and Zod version are in `tools/gates/codegen-baseline.json`, re-recorded in review whenever either changes) |

End-to-end tests serve pages in place of `*.wikipedia.org`, so CI never touches the network: synthetic pages (`apps/extension/e2e/pages`) and pages captured by `tools/fixture-capture` (`packages/test-fixtures`: gzip-compressed, with their saved stylesheets, a manifest and `ATTRIBUTION.md` for CC BY-SA 4.0). Images are served as blank images of the same size. The first three captures (Toaster, Kettle, Photosynthesis) run the skeleton and the restore gate on real markup; the gates move onto the full fixture set in 3b. **Engines (owner decision D4, ratified on the week 3 report):** every page is captured from its normal page view with the engine named explicitly, `?useparsoid=0` for the legacy parser and `?useparsoid=1` for Parsoid, and the manifest records which; nothing relies on a wiki's default. Fixtures stay in the repository under a 30 MB gate (ADR-018).

---

## 12. Build, release and operations

- **Builds:** `wxt build` for Chrome and Edge; `-b firefox` later; `wxt zip` and automated store submission.
- **Channels:** local unpacked → **one** Chrome Web Store listing, unlisted for testers → the same listing made public. One listing keeps the extension ID, so testers keep their saves (ADR-014).
- **Before the first tester build:**
  - privacy policy and store disclosures published (ADR-014)
  - the tester invite says plainly that only badges carry over (ADR-011)
  - the tester roster holds email only and is deleted once badges are granted
- **Versioning:** semantic versions; the message protocol, storage schema and metric list have their own versions.
- **Release checklist:**
  - all CI gates green (Section 11.1)
  - required permissions unchanged; any new access only as optional permissions (ADR-014)
  - privacy disclosures match the metric list
- **Remote config (post-MVP):** declarative feature flags and per-skin off switches.
- **Wikimedia access for tools:** `tools/fixture-capture` (and later the server) authenticates **API** requests with an OAuth 2 owner-only consumer token, sent as `Authorization: Bearer`, plus a descriptive `User-Agent` (contact details only from `WIKIMEDIA_CONTACT`, set by the owner). **Page views can't use OAuth:** Wikipedia answers "OAuth can only be used with the API" with a 400, so full pages are captured anonymously, which is allowed and rare. Never save the token as a proxy-injected network secret for a Wikipedia host: it would be added to page views too and break them (found in F0 week 2). The token lives only in an environment variable read by the capture tool, and GitHub's Actions secrets (`WIKIMEDIA_TOKEN`). **The extension never carries a token:** anything shipped in the package can be read by anyone who unzips it, and players' rare API fallback requests come from their own addresses (ADR doc, ADR-014).

---

## 13. Hooks for multiplayer, built now

| Hook | In the MVP | Later |
|---|---|---|
| Page identity | Saves | Room key (ADR-001, ADR-004) |
| `protocol` (normalize, lazy `BlockRef`, anchors, distance) | Saved items | Shared with the server's block-table service |
| Engine as `step(state, commands, dt)` | Local play, replays, crash repro | Replication; prediction; server referee for skirmishes (ADR-003) |
| Command log | Crash repro, future clips | Network input stream |
| Prop state machine + snapshots | Local | ADR-002 ownership, keyframes, settle; snapshots draw remote props |
| `NetClient` interface | `LocalLoopback` | WebSocket; location decided in spike S9 |
| Projections for affected elements (ADR-010) | Local | Shared through ADR-002 like props; real page actions stay local |
| Local authority (ADR-011) | Answers grabs, settles, heals and saves; latency injection in CI | A `RemoteAuthority` replaces it for shared state |
| Run recording (spike S12) | Ghost runs of your own play | Echoes for other players (ADR-012); the remote-wizard renderer for multiplayer and for ADR-003's skirmish prototype |

---

## 14. Spikes (before production code)

| # | Question | Pass criteria |
|---|---|---|
| **S1** | **Which platform density feels best: A (every line), B (block tops) or C (lines with fall-through)?** | Five testers × 10 minutes per preset; a clear winner, or a per-situation rule; numbers recorded in `content` |
| **S2** | Do snapshot-styled props (our stylesheet + sampled font and colors) look good next to the real text, in light and dark mode? | Testers find them readable and fitting; the art lead signs off |
| **S3** | Do the document layer and screen layer stay above Vector 2022's sticky header and page previews? Does wheel scrolling pass through the input catcher? Do bytes-bundled images, fonts and sounds load with no CSP errors? | All visible; page scrolls normally while playing; no console errors |
| **S4** | Page ID and revision from the inline config, with the API fallback; eligibility selectors | 100% correct on 50 fixtures, redirects included |
| **S5** | Normalization identical across both HTML engines | Identical blocks and hashes on 50 page pairs (inside reference lists, compared as a set; known engine differences listed by block: ADR doc, ADR-001). **Result:** 48 of 50 identical; 2 known differences, one note each (Water, Python) |
| **S6** | Cross-document View Transitions with dynamically registered opt-in CSS; side effects on the player's other tabs | Works, or side effects documented and judged acceptable |
| **S7** | Planck with 300 static and 30 dynamic bodies on the longest article | Physics ≤ 2 ms per frame |
| **S8** | Audio resumes on the first in-page gesture | No warnings; sound on first key press |
| **S9** (post-MVP) | Where the multiplayer socket lives (content script, service worker, offscreen document) | Decision record |
| **S10** | Can the classifier handle everything on real pages, quickly? Do touch-based links feel natural with each density preset? | Every element on 50 fixtures classified (unknowns become crates), ≤ 0.2 ms each; testers use links without confusion in presets A, B and C |
| **S11** | Do anchors land on the same character in every layout, and survive edits? (ADR-001 action items 3 and 4; designed in ADR-020) | Random anchors resolved at widths 360–2560 px, every text size, both skins, desktop and mobile land on the same character; consecutive revision pairs from 50 article histories re-anchor at high confidence, and the measured rate becomes the target; normalization v1 frozen. **Progress:** exact anchors (`anchorAt`, `pointOf`) pass all three checks on 200 anchors at every width from 360 to 2560 px on the 10 full pages (both engines where captured; Vector 2022, text size standard), Hebrew alphabet, Chinese characters and Emoji included; text invariance across skins passes on the six matrix pages, legacy Vector and mobile (3c-4: two rules, and the mobile lead section compared as a set); the layout matrix passes in full (3c-5): 360 layouts, 72,000 anchors, 100%; per layout at most 6 collapsed, 6 boundary spaces, 3 covered, and 1 each of hidden, invisible and unspaced characters excluded (after review: any other character without a box fails); 324 right-to-left run edges checked on one side only. After `NORM_VERSION` 5 (formulas, week 5): the full matrix passes again (360 layouts, 100%); every formula on Pythagorean theorem passes; S5 and text invariance across skins pass unchanged. The redrawn sample shows up to 7 covered characters per layout on Hebrew alphabet (narrow glyphs at a link's or italic's edge, and screen-reader-only text), against at most 2 before: the sample is ordered by block hash, so v5 draws other characters there. Revision test (week 5; ADR-020, decision 6): 50 consecutive revision pairs, nothing wrong at high confidence; right at high confidence on 99.8% of anchors anywhere and 73.7% of anchors on blocks the edit touched (the targets). Normalization v1 frozen at `NORM_VERSION` 5 (ADR doc, ADR-001, freeze note) |
| **S12** | Ghost runs: record a run in the multiplayer format (ADR-001 positions, ADR-002 keyframes) and replay it at another width, zoom, theme and a later revision. Do remote wizards look right? | Testers judge replays at three widths as plausible (hops at line breaks, jumps that fit, objects landing on the same words); the remote-wizard renderer is reusable for multiplayer and for ADR-003's skirmish prototype |

**S1 as built (F0 week 3):** the playtest build (`pnpm --filter @webwiz/extension zip:playtest`; CI uploads it as `webwiz-s1-playtest` on every run) adds the tuning panel (backquote: every movement value and the three presets, live; "Copy values" as JSON; values in memory only, owner decision D5) and the level inspector (backslash: the level in play drawn over the page, one svg). The guide for testers is `docs/playtest/S1.md`. The numbers S1 settles on go into `content/tuning.ts`. *As built (M2, owner's request): a playtest build carries a label in the manifest's `version_name`, which chrome://extensions shows in place of the version: `pnpm --filter @webwiz/extension zip:playtest <name>` builds with `WEBWIZ_BUILD_LABEL` set to "version · name · commit · date" (a `+` after the commit when the tree has changes) and writes `.output/webwiz-<name>-<commit>.zip`; the nightly passes `nightly`. Other builds have no `version_name`.*

*S3 runs inside the walking skeleton (Section 16.1). S11 and S12 are new in v0.4.*

---

## ADR-005 (revised): Where the game runs and how it gets there

**Status:** Accepted by the architect on the F0 exit review (2026-12-08), with ADR-016 (revised in v0.2; how re-injection is triggered is amended by ADR-016 in v0.5) · **Date:** 2026-11-30 · **Deciders:** Project owner, lead engineer

### Context

The game must read the page's layout every frame, draw over it, take input, and stay safe from page scripts. v0.1 used a tiny resident bootstrap on every article, but it messaged the service worker on *every* Wikipedia page view, waking it during normal reading. It also left a script on every page and needed re-injecting after updates.

### Decision

**Run the game in the extension's isolated world, injected only on demand by the service worker:**
- on the toolbar button or shortcut
- on each article the active game tab loads, when the relay reports it (ADR-016; v0.2's `tabs.onUpdated` listener woke the worker during normal reading)

There are no manifest content scripts, and injection is idempotent.

### Options considered

| Option | Complexity | Idle cost | Safety from page scripts | Verdict |
|---|---|---|---|---|
| **Isolated world, injected only on demand** | Medium | **Zero** | Strong | **Choose** |
| Isolated world + resident bootstrap (v0.1) | Medium | Wakes the service worker on every Wikipedia page view | Strong | Superseded |
| Full game always loaded | Low | High | Strong | Reject |
| Page's main world | Low | Same as chosen | Weak; no extension APIs | Reject |
| Extension iframe over the page | High | Low | Strong; can't read layout | Reject |

### Trade-off analysis

Continuity now depends on the service worker hearing about the active tab's page loads, through the relay registered only during play (ADR-016). In exchange: true zero idle cost, nothing of ours on pages people merely read, no re-injection after updates, and less for sites to detect. The small delay between page load and injection (the page finishes loading first) is hidden by the spawn animation.

### Consequences

- **Easier:** privacy and performance story; store review; update handling.
- **Harder:** the game appears just *after* the next article loads, not at the very first paint (S6 may smooth this over).
- **Revisit:** if View Transitions (S6) need earlier injection, use dynamically registered scripts, but only while a game is active.

### Action items

1. [ ] Game coordinator: summon, the relay (ADR-016), idempotent injection.
2. [ ] Zero-idle-cost test in CI.

---

## ADR-006: The service worker is the only writer of saved data

**Status:** Proposed · **Date:** 2026-11-30

The decision is unchanged from v0.1: all writes go through the Store, with revisions (`expectedRev`) and awaited writes; tabs read and subscribe. v0.2 adds two things:
- The `activeGame` session record replaces per-navigation hand-off records (Section 6.3).
- Navigation waits for the acknowledgment (Section 7.3).

**Options rejected (as in v0.1):**
- direct writes from content scripts (races)
- the content script's `localStorage` or IndexedDB (Wikipedia's origin)
- a server from day one (out of scope)

---

## ADR-007: Draw the world in document space

**Status:** Accepted by the architect on the F0 exit review (2026-12-08) · **Date:** 2026-11-30 · **Deciders:** Project owner, lead engineer

### Context

v0.1 drew everything in a screen-pinned layer and made the game control scrolling, calling `scrollTo()` every frame. That makes Wikipedia's own scroll handling (sticky header, table-of-contents highlighting) run 60 times a second, blocks the player's normal scrolling, and needs careful camera code to avoid jitter that the design itself creates. A single canvas covering the article isn't an option either: browsers cap canvas size far below the length of long articles.

### Decision

**Two layers:**
- a **document layer**, absolutely positioned and sized to the document, holding all world entities as transformed elements; the browser scrolls it natively with the article
- a **screen layer**, fixed, holding the HUD, screen effects and input

**The camera nudges** (comfort box, detach and re-center) instead of controlling scrolling.

*As built (M1, S1 round 1, ruling 2):* the camera now follows continuously, holding the wizard 40% from the top with a critically damped spring and scrolling every frame while it moves; the player's own scroll still detaches it. Measured, the page's own scroll handlers take p95 under 0.08 ms per frame on the longest pages (Section 5.10).

### Options considered

| Option | Complexity | Jitter | Player can scroll | Page scroll handlers | Verdict |
|---|---|---|---|---|---|
| **Document layer + screen layer** | Medium | None, by construction | Yes | Fire only on real scrolls | **Choose** |
| Screen-pinned canvas + game-controlled scrolling (v0.1) | Medium | Avoidable only with careful ordering | No (wheel blocked) | Fire every frame | Superseded |
| One canvas covering the whole document | Low | None | Yes | Normal | Reject: exceeds browser canvas limits on long articles; huge memory |
| Screen-pinned canvas, native scrolling | Low | Visible lag during scrolls | Yes | Normal | Reject |

### Trade-off analysis

World entities become DOM elements instead of canvas drawings. That's fine for the expected count (≤ 100), and `transform` keeps them on the compositor. Particle-heavy effects are limited to the screen layer or kept small. In exchange, scrolling is native, smooth and accessible, the page does less work, and the camera code shrinks.

### Consequences

- **Easier:** no jitter; normal scrolling; less load on Wikipedia's scripts.
- **Harder:** many-particle effects need budgeting; the document layer must be resized when the document's size changes.
- **Revisit:** if effects ever need hundreds of particles, add a small canvas *tile* that follows the camera inside the document layer.

### Action items

1. [ ] Implement both hosts and the comfort-box camera.
2. [ ] Spike S3: stacking above the sticky header and page previews.

---

## ADR-008: Draw props only from snapshots

**Status:** Proposed · **Date:** 2026-11-30 · **Deciders:** Project owner, lead engineer, art lead

### Context

v0.1 drew a grabbed element as a cloned copy of the page's HTML with hundreds of copied computed styles, sanitized, while carried items on other pages were drawn from snapshots. That's two drawing paths, fidelity edge cases (pseudo-elements, fonts, links), and page HTML entering our layer. v0.1 also hid the original with a patch in the page's background color, which breaks on images, gradients, dark-mode switches and every rescan.

### Decision

- **Every prop, everywhere, is drawn from a `PropSnapshot`** (kind, text via `textContent`, image file name, role, size in content em), styled by our own stylesheet with the page's font and colors sampled once.
- **The original's spot gets an opaque, deliberately visible "missing" placeholder.**

### Options considered

| Option | Complexity | Fidelity | Security | Verdict |
|---|---|---|---|---|
| **Snapshot-only drawing + visible placeholder** | Low | Stylized, consistent everywhere | No page HTML in our layer | **Choose** |
| Cloned HTML + copied styles + background-colored patch (v0.1) | High | High on the source page only | Sanitization required | Superseded |
| Moving the real element with CSS transforms | Low | Perfect | Modifies the page | Reject (breaks the never-modify rule) |
| Screenshots of the element | Medium | Perfect | Fine | Reject (screenshot API capped at 2 calls per second; visible area only) |

### Trade-off analysis

Props no longer look *exactly* like the page. They look like game objects made of the page, which fits the art direction (the bible's gorgeous front end over 8-bit back end). In exchange, the code is simpler, there's one drawing path, no sanitizer, and the placeholder is robust and readable as part of the game.

### Consequences

- **Easier:** security; consistency between pages; fewer edge cases.
- **Harder:** the art lead must design the prop styles and the placeholder.
- **Revisit:** if testers miss exact fidelity for some element type, add a per-type style rather than reintroducing clones.

### Action items

1. [ ] Prop stylesheet per role; placeholder art (glitch or static).
2. [ ] Spike S2.

---

## ADR-009: Opt-in, anonymous usage stats and crash reports

**Status:** Proposed · **Date:** 2026-11-30 · **Deciders:** Project owner, lead engineer

### Context

The MVP exists to prove that players come back, play long enough, and don't crash. v0.1 collected nothing, so the MVP couldn't answer its own questions. Collecting anything on a reading site is privacy-sensitive, and the store requires disclosure.

### Decision

- **Opt-in at first run**, with separate switches for usage stats and crash reports.
- **Usage stats** are a closed list of counters and timing ranges.
- **Crash reports** are scrubbed: our own stack frames, a commands-only log, and environment info.
- **Never sent:** URLs, titles, page or revision IDs, or any text.
- **Transport:** batched from the service worker to our endpoint.

### Options considered

| Option | Verdict |
|---|---|
| Nothing (v0.1) | ✗ The MVP can't measure retention, session length or stability |
| **Opt-in, closed metric list, scrubbed crash reports** | ✓ Answers the MVP's questions with the smallest privacy footprint |
| Opt-out analytics | ✗ Wrong for a reading site and a young audience; store and legal risk |
| A third-party analytics SDK | ✗ Usually remote code or broad data collection; conflicts with store policy and our privacy stance |

### Trade-off analysis

Opt-in means only a fraction of players report, so numbers are directional, not exact. That's enough to tell whether people come back and whether the game crashes. The closed metric list costs a protocol change whenever a new metric is added; that friction is intentional.

### Consequences

- **Easier:** go/no-go decisions after the tester phase; crash fixing (reports replay in Node).
- **Harder:** a small endpoint to run; privacy disclosures to keep accurate.
- **Revisit:** before any public launch to young audiences, legal review of consent flows (ADR doc, risk 8).

### Action items

1. [ ] Closed metric list in `protocol`; consent screen; telemetry module.
2. [ ] Crash report scrubber with unit tests asserting no URL, title or text fields.
3. [ ] A minimal endpoint that only accepts the closed list.

---

## ADR-010: Every element is interactable, in tiers

**Status:** Proposed · **Date:** 2026-11-30 · **Deciders:** Project owner, lead engineer, game designer, writers room

### Context

The original pitch is a game where players "interact with literally all elements of the page." v0.2 only turned text into platforms, a few element types into solid blocks, and four types into props. A button, for example, did nothing, and link use assumed the wizard stood on the link, which breaks with platform-density preset B. Making everything interactive carries risks:
- the page turns into noise
- the code fills with special cases
- the game could trigger real page actions with consequences on the player's account (the watchlist, edits, thanks, logging out)

### Decision

**Every element is interactable somehow, through three tiers:**
1. **Tier 1, all elements:** presence, a reaction when hit, and inspect (the teaching hook).
2. **Tier 2, many elements:** game abilities by material.
3. **Tier 3, a few elements:** real page actions, from a code-level allowlist with default deny.

**How it's built:**
- **Classification:** declarative rules, applied on contact and cached.
- **Affected elements become projections** drawn from snapshots, with a generic labeled-crate fallback, so no page HTML is ever copied.
- **Links and page actions are used by touch,** not by standing on them.
- **Affordance hints** show what's possible.

*As built (M1, S1 round 1, ruling 1):* geometry comes from what is drawn (Section 5.5, visible surfaces); classification by tag still decides material, abilities and inspect. Tag-based geometry stays as the semantic mode (presets B and C).

### Options considered

| Option | Complexity | Fun | Safety | Verdict |
|---|---|---|---|---|
| A fixed list of interactive types (v0.2) | Low | Limited; many elements are dead | High | Superseded |
| **Tiers: everything has presence and inspect, materials by type, a page-action allowlist** | Medium | High, with consistent rules players can learn | High (default deny) | **Choose** |
| Every element does everything (including clicking real controls) | High | Chaotic | Low: account actions, form submissions | Reject |
| Classify every element up front on summon | Medium | Same as chosen | Same | Reject: slow on large pages; classifying on contact is enough |

### Trade-off analysis

Tiers keep the promise ("everything responds") while spending effort where it pays off: one generic fallback (crate) covers the long tail, and materials give the common elements consistent, learnable behavior. The allowlist costs some fun (no pressing arbitrary buttons), but it's the only defensible position when the game runs on a site where clicks can change the player's account. Inspect turns the whole page into teaching material at almost no engineering cost. It needs writing, not code.

### Consequences

- **Easier:** honoring the pitch; teaching through play; adding new element types (a rule plus a material); safety reviews (one allowlist file).
- **Harder:** the writers room needs to produce inspect texts; the art lead needs per-material reactions; the safety tests must cover every Wikipedia control.
- **Revisit:** before supporting sites other than Wikipedia, each site adapter needs its own allowlist. On sites built with frameworks like React, pressing controls changes app state, so the default must stay deny.

### Action items

1. [ ] Implement the classifier, profiles, materials (the MVP four) and the crate fallback.
2. [ ] Implement inspect (HUD card) and affordance hints.
3. [ ] Implement touch-based interact and `pageActions.ts` with its blocked categories.
4. [ ] Write page-action safety tests and classifier coverage tests.
5. [ ] Writers room: the first 30 inspect texts (most common tags first).
6. [ ] Spike S10.

---

## ADR-016: Re-injection after link travel: a relay registered only during play

**Status:** Accepted by the architect (2026-12-01), amends ADR-005; amendments 5–7 ratified on the week 2 report (2026-12-02), amendment 5 revised since (see its text) · **Date:** 2026-12-01 · **Deciders:** Project owner, lead engineer

### Context

- **The F0 week 1 report found a flaw in ADR-005.** It re-injected the game through a top-level `tabs.onUpdated` listener that returns early for other tabs. Chrome wakes the service worker for every event that has a listener, and `tabs.onUpdated` fires on every tab update, so the worker would wake during normal reading. That breaks the zero-idle-cost requirement (Section 1.2), and the gate fails on it.
- **Listeners must be registered synchronously at the top level** (Section 6.1). A listener added later, only while a game is active, is lost when the worker restarts, and the event that restarted it is missed.
- **Required permissions are frozen** (ADR-014). `webNavigation`, which supports URL filters, would add a permission with a warning.

### Decision

**While a game is active, a tiny relay script, registered at runtime, tells the service worker when a page loads. The worker re-injects the game if that page is in the game tab.**

```
summon ─▶ worker: inject game.js; registerContentScripts([{
            id: "relay", js: ["relay.js"], matches: ["https://*.wikipedia.org/*"],
            runAt: "document_idle", allFrames: false, persistAcrossSessions: false }])
page load in any Wikipedia tab, game active ─▶ relay.js: send { v:1, t:"relay.pageLoaded" }
worker: sender.tab.id === activeGame.tabId and sender.frameId === 0 ? inject game.js : ignore
          activeGame missing, or the game tab gone ─▶ end the game, unregister the relay
pageshow with persisted: true ─▶ relay.js sends relay.pageLoaded again (back/forward cache)
game.ready in a new tab ─▶ worker: executeScript relay.js into that page too (it loaded before the registration)
relay.pageLoaded with no game active ─▶ worker answers stale ─▶ relay.js removes its pageshow listener
dismiss, game moved and ended, extension update ─▶ unregister the relay
browser restart ─▶ registration gone (persistAcrossSessions: false); storage.session cleared too
```

1. **The relay does nothing else:** one message, plus the `pageshow` listener. It reads no page content and keeps no game state (only a flag so it runs once per page, however often it's injected). It ships as its own entry point, kept under 1 KB.
2. **The worker validates the relay's message like any other:** `sender.id`, a Wikipedia URL, the schema. The page's scripts can't send extension messages.
3. **`pagehide` teardown (the slice 1 shortcut) must not end the game.** It removes our layers but leaves `activeGame` and the relay registration in place; only dismiss ends the game.
4. **Rule 2 in `CLAUDE.md` gains one sentence:** the relay may be registered at runtime while a game is active, and is unregistered when it ends.

**Amendments (F0 week 2 code review):**

5. **The page a game starts in gets the relay too.** A registration only reaches pages loaded after it, so the summon page had no `pageshow` listener, and coming back to it from the back/forward cache didn't bring the game back. The worker injects `relay.js` into that page with `executeScript` **at the summon, right behind `game.js`** (revised in week 3: it first did so after `game.ready`, and #23's CI showed a link followed within ~350 ms beating it; a test now holds the worker busy while a link is followed). On a page that already runs a game, or whose game just ended, the relay doesn't report the load; it only listens for later restores. On an ineligible page it reports once, hears `stale` and removes itself. **Pages earlier in the tab's history than the summon page** have no relay (accepted for F0, week 2 ruling 5): the game returns at the next page load in that tab, or on a toolbar press. Playwright turns the back/forward cache off by default, so the end-to-end tests of restores turn it back on.
6. **A relay stops once the game is over.** Pages loaded during play keep the relay's listener after the registration is gone. The worker answers `relay.pageLoaded` with `stale` when no game is active, and the relay removes its listener: each page from a finished game wakes the worker once at most, on its first restore.
7. **No lock against interleaving.** The worker keeps no state in variables, so its handlers can interleave at every `await`: a second toolbar click during start-up could leave a game recorded with nothing on screen, or the relay registered with no game. Instead, `game.ready` records first and checks second: it asks the tab whether the game runs, has ended, or is absent (a page still loading). A game that ends (Escape, the toolbar, a crash) leaves a mark in its page's isolated world (`__webwizGameEnded`) and sends `game.toggle`; a page hide or a move doesn't. If the check finds the mark, the worker ends the game, unless another tab holds it by then. A dismissal after the check finds the record and ends the game itself. An end-to-end test clicks twice at gaps from 0 to 250 ms and requires the game, the record and the relay to be all on or all off; the 2–4 ms gaps caught a version that left the relay behind. `game.ready` registers the relay alongside its write, not after it (week 6): the write queue (Section 7.2) added a read-back before the registration, and a link followed in that window loaded its page with no relay (1 failure in 30–40 runs at 250 ms on a slower start-up, and once in CI). Registering early is safe because the write is already queued and the worker reads the record only behind queued writes.

### Options considered

| Option | Idle cost | Survives a worker restart | Permissions | Verdict |
|---|---|---|---|---|
| `tabs.onUpdated` at the top level (ADR-005 v0.2) | Wakes the worker on every tab update | Yes | None new | ✗ Breaks zero idle cost |
| Register `tabs.onUpdated` only during play | Zero | No: the listener and the waking event are lost | None new | ✗ Link travel silently fails |
| **Relay registered only during play** | Zero without a game; one wake-up per Wikipedia page load during play | Yes: registrations live in the browser, not the worker | None new | **✓** |
| `webNavigation.onCompleted` with URL filters | Wakes on Wikipedia loads in any tab, always | Yes | Adds a warning-bearing permission | ✗ Frozen permissions; still wakes during normal reading |
| The game navigates through the worker, which waits for the load | Zero | No: the worker can be shut down mid-wait; back/forward and manual navigation are missed | None new | ✗ Fragile |

### Trade-off analysis

The relay accepts small costs during play: a few hundred bytes of script in each Wikipedia page load in any of the player's tabs, and one worker wake-up per load. In exchange, there's no cost at all while nobody plays, no new permission, and re-injection survives worker restarts and the back/forward cache. Spike S6 (View Transitions) can reuse the same runtime-registration mechanism.

### Consequences

- **Easier:** honest zero idle cost; one code path for link travel, back/forward and manual navigation within the game tab.
- **Harder:** another entry point to build and test; cleanup paths (dismiss, update, a closed game tab) must unregister reliably, which the zero-idle-cost gate now checks.
- **Revisit:** if Chrome adds event filters to `tabs.onUpdated`; if testers notice the relay's wake-ups during play (unlikely at one per page load).

### Action items

1. [x] `relay.ts` entry point (610 bytes); the `relay.pageLoaded` message in `protocol/messages`.
2. [x] Game coordinator: register on `game.ready`, unregister on every path that ends the game (dismiss by toolbar or Escape, the game tab closed or off Wikipedia, `onInstalled`); a stale registration with no active game is removed on its first message; summoning in a second tab moves the game.
3. [x] Zero-idle-cost gate: no registered content scripts after a dismiss. One wake per page load at most is checked by counting relay messages in the end-to-end build: three page loads in another tab produce exactly three.
4. [ ] `CLAUDE.md` Rule 2 sentence (done with this ADR).

---

## ADR-017: The scan's own work per frame is counted, not timed

**Status:** Accepted by the owner on the architect's recommendation (2026-12-02) · **Date:** 2026-12-02 · **Deciders:** architect, project owner, lead engineer

### Context

Ruling 2 on the week 3 report separates what the game controls (the scanner's work in a frame) from what it doesn't (garbage collection, a shared CI machine stalling the renderer), and asks for a hard check on the first. No browser clock can subtract a collection that lands inside a unit, so a hard limit on "our time" measured by the clock would really measure the machine: the single-frame cap it replaces failed for exactly that reason.

### Decision

Count the scan's own work per frame in units that are the same on every machine: the units of work it ran (a line, 32 elements of text, one block's or solid's box) and its layout reads (`getClientRects`, character boxes, element boxes). Bound both in every frame, as the hard check. Time is checked only as percentiles: wall clock p95 ≤ 2 ms and p99 ≤ 4 ms during play. A fake-clock unit test proves the scanner checks the clock after every unit, so a frame never runs past its plan plus the unit in hand.

### Options considered

| Option | Machine-independent | Covers real pages | Flakiness | Verdict |
|---|---|---|---|---|
| Fake-clock unit test only | Yes | No | None | Kept, as the yield proof |
| Subtract collections using a Chrome trace | Partly | Yes | High: timestamp alignment, and stalls the trace doesn't show | ✗ |
| **Work counters, capped per frame** | **Yes** | **Yes** | **None** | **✓** |

### Consequences

- The caps are calibrated on the longest fixture with a 2× margin (Section 9); raising one needs a ruling, like any budget.
- The largest frame time the scanner measured itself is recorded for information, never asserted.
- Collections per summon are tracked on the long article (step 3), so allocation work can be judged by numbers.

### Amendment 1 (2026-12-02, accepted by the owner on the architect's recommendation): count costly work, not units

Units differ about 100× in cost: placing a block is one element-box read (~2 µs), measuring a line a binary search over character boxes (~200 µs). On United States, with 4× Photosynthesis's blocks, "units" reached 2,070 against a cap of 2,000 while every time budget passed: the count measured the page's shape, not the scanner. The hard caps are now **layout reads** (element boxes, text-node line boxes, character boxes) and **elements walked** by normalization (counted by `createNormalizer`, which pauses at least every 32). Units stay in the status for information. Caps are calibrated on the longest fixture at 2× the most seen; a new longest fixture recalibrates them in its own PR, with the old and new numbers stated, and the owner's approval of that PR is the ruling.

## ADR-019: The game's frame: hard limits on work, time as percentiles

**Status:** Accepted by the owner on the architect's recommendation (2026-12-02) · **Date:** 2026-12-02 · **Deciders:** architect, project owner, lead engineer

### Context

Section 9's "engine ≤ 3 ms, drawing ≤ 2 ms" was checked as the worst wall-clock frame (≤ 5 ms). On United States the game's own work is under a millisecond, yet one frame in three runs reached 6.1 ms: the same failure ruling 2 removed from the scan.

### Decision

- **Hard, every frame:** at most 5 sim steps (`MAX_SUBSTEPS`); at most one document-layer write per drawn entity; no layout read in the frame (counted like the scan's: none at all).
- **Wall clock:** engine + drawing + camera p95 ≤ 5 ms and p99 ≤ 8 ms over at least 1,000 play frames on the longest fixture.
- **Unchanged:** at least 50 fps, summon → playable ≤ 500 ms. Minor collections per summon are logged.

| Option | Catches real regressions | Flaky on a shared CI machine | Verdict |
|---|---|---|---|
| Single-frame wall-clock maximum | Yes | Yes | ✗ |
| A higher maximum | Weakly | Less | ✗ |
| **Work limits + percentiles** | **Yes** | **No** | **✓** |

### What the check found at once

A Chrome trace of play on United States showed one layout per run forced from `game.js`: the camera read the scroll position after drawing, and then (moved to the frame's start) still paid for layout that something else had left pending. The viewport is now read in the task right after the frame, once the browser has laid the page out (where the scan's reads run too), and only after a `scroll` or `resize` event marked it stale; the camera's own instant scrolls update it at once. Reading it in the `scroll` event itself still forced a layout later in play (the trace found it once its window moved past the start of play). Forced layouts while playing went to 0, and the game frame's worst case from 5–15 ms to 1–3.4 ms (p99 0.3 ms). The spikes blamed on garbage collection were mostly these. *As built (E3):* in about one run in six of the frame-budget test, one layout was still forced. An invalidation trace showed two after-frame tasks back to back: one had slipped past the next frame, which posted another. The first wrote the hint outlines, and the second's first read (the viewport) paid for that layout, with no rendering between. Only one after-frame task now waits at a time, so each one follows a frame that came after the previous task. 0 forced layouts in 14 of 14 runs.

The check's phases never overlap: frames per second are counted first, untraced, as before ADR-019; then play continues to 1,000 game frames; then the trace runs. On CI, the one count that overlapped a trace read 47.6 fps (untraced counts on the same page read 60.3 and 60.4).

### Consequences

One principle for every per-frame budget: count work, measure time as percentiles. The physics budget (slice 3) follows it from the start.

### Amendment 1 (2026-12-03, the architect's ruling on week 4): start-up, counted and taken as a median

Summon → playable missed 500 ms twice on slow CI runners (503 ms and once before), with a byte-identical `game.js` that took 294–337 ms on other runners: one summon's wall clock measures the runner as much as the game.

- **The budget stays 500 ms**, gated on the **median of 5 summons per fixture**; p90 is reported, not gated.
- **Hard, counted:** a limit on scan units before playable, per fixture (the ADR-019 way: work is counted, time is a statistic). Each fixture's limit is calibrated at 1.5× the most seen in 10 local runs and kept in the gate's table; the table changes only with this amendment. A failure means fixing the code, not raising the limit. Calibrated in week 5 (`e2e/startup.spec.ts`): the most units seen run from 849 (Toaster, Parsoid) to 5,743 (Hebrew alphabet); the limits from 1,274 to 8,615. **Week 6:** main's CI after #38 measured 1,564 units on Toaster (Parsoid), over its 1,274. The cause was in the count, not the scan: playability was checked only after each frame, so the last frame's leftover budget (8 ms of units) counted too, and a faster runner counted more. The scan now stops inside the frame once it's playable. Every fixture's count is then the same on every run (Toaster 522 and 519, Hebrew alphabet 5,230, United States 4,975 and 5,008, locally over 2 × 5 summons), 6–50% under the old most-seen figures. The limits are unchanged. *As built, M2 group 1:* the eight pages S3's kitchen walk added (Coffeemaker to Rice cooker, legacy) were calibrated the same way in their own PR: the most units seen run from 506 (Food processor) to 868 (Rice cooker), the limits from 759 to 1,302. No existing limit changed.
- **Reported** for United States and List of tea companies: summon → playable (median, p90), the scan's budgets, and minor collections.

### Amendment 2 (2026-12-08, the architect's answer 8 on week 6): time on a reference machine, units in CI

On hosted runners, United States' summon → playable median at 0 ms ran from 150 to 542 ms across 10 CI runs of code that changed nothing at start-up; its units before playable were identical every time (a slow runner takes more frames at the same per-frame budget: 46 against 26).

- **In CI, units are the hard gate:** each fixture's counted limit (amendment 1), at 0 and 250 ms.
- **In CI, time is recorded** (median and p90 of 5 summons) and fails only above **1,000 ms**, a catastrophe guard.
- **The 500 ms median is checked on a reference machine before each tester build:** `pnpm startup:reference` runs the same spec with `STARTUP_BUDGET_MS=500` and logs the machine's CPU; the run's output goes with the build's notes. Reruns of a failed CI job are not a policy (answer 5).

### Amendment 3, as built (group `physical-web`, PR #203): geometry reads after layout, before paint

The Physical Web's play reads more geometry than slice 3 did (hole measures, the live text zone, reaction boxes, the camera's viewport), and a read in a task after the frame raced the page's own layout: the frame-budget gate caught forced layouts of 8.8 ms on CI (#160, #163).

- **One probe owns ordinary play geometry** (`lib/viewport-probe.ts`). A `ResizeObserver` callback runs after layout and before paint, where reading the scroll position and sizes and calling `scrollTo` force nothing. The probe keeps a 1 px sentinel inside a 4 px `contain: strict` box in our closed shadow root; the frame callback toggles its width when the game wants a read or has a scroll waiting, never from inside the observer (that would ask for a second observation and report a "ResizeObserver loop" error to the page). The `MessageChannel` after-paint task is gone.
- **Two lanes per opportunity** (`lib/layout-lane.ts`, pure). *Background:* the scanner, the level snapshot, the live text zone, hole measures, target and inspect card, hit-effect boxes; then the camera's scroll; then publishing what was measured, the level last (a scan can heal pieces and change our sheet). No geometry read follows those writes in the lane. *Interaction:* one props or link action alone, since it may write (a toast, an allowed page action); the camera skips that opportunity and replans next frame. With both lanes busy they alternate, and so do the two action families.
- **Paused, parked or hidden,** the callback runs no gameplay; resuming drops any stale scroll plan and asks for a fresh viewport.
- **A content change rescans; an appearance change remeasures** (`Scanner.remeasure`): our sheet, an image loading or a style change keeps the normalized text and its blocks and re-reads the lines, so the wizard isn't detached from the article (ADR-025) by a change that moved nothing.
- **Measured, not budgeted:** the frame-budget spec reports the pre-paint callback's full cost (`pre-paint layout phase: n callbacks, p95, p99, max`). Every existing timing and counted threshold is unchanged. The architect's condition for keeping scanning in the callback: **p95 ≤ 4 ms on the reference machine**; above that, scanning moves back to a task after paint and only the viewport, camera and hole reads stay in the callback.
- **The outline's lookup** (architect's ruling 4 on #203). The outline preview runs every opportunity the target or pointer moves, and its anchor search (`anchorAt`) measured every block's box: about 1,900 on United States, 4 to 14 ms in a callback where one to three blocks span the point. The preview now uses `anchorFrom` (`adapters/wikipedia/anchors.ts`): the hit element's own block when one of its lines is under the point, else `anchorAt`'s search over the blocks whose remembered box spans the point's height (2 px to spare), each measured again. The boxes (`blockExtents`, document px) are measured once per reading and forgotten on every rescan trigger (`props.geometryChanged`) and any scroll inside the page; scrolling the page moves nothing in document px. Saved anchors and grabs keep `anchorAt`'s full search. Proof: ADR-020's geometry test checks (d), the preview's lookup equals `anchorAt`, at each of the 200 anchors and at 300 seeded points per layout (100 in the matrix); a 2 px margin planted as −3 px fails it. Measured in the cloud container (slower than the reference machine): pre-paint p95 7.4–8.5 ms before, 4.2–4.7 ms after, over five runs.
- **The longest callback is the first after playable:** the page's reading (`readPage` over the whole article, 58–77 ms in the cloud container, the reference machine's 53 ms callback) is built on first use, by the live text zone or the target search, whichever comes first. Once per summon, and again only after a content change (`props.textChanged`). The same task, with that frame's rAF and a minor collection, is the reference run's 133 ms longest gap when the fps window starts before it (a Chrome trace from summon, four runs: one task of 96 to 136 ms at 540 to 640 ms after summon, every run).
- Tests: `test/layout-lane.test.ts` (1,000 opportunities under contention), `test/viewport-probe.test.ts`, `e2e/frame-budget.spec.ts` (zero forced layouts, the e2e forced-layout probe of #171 as its positive control), `e2e/live-geometry.spec.ts` (an image's height changing across frames while the wizard runs).

## ADR-020: Anchor resolution in the page, and the S11 layout test

**Status:** Accepted by the owner (2026-12-02) · **Date:** 2026-12-02 · **Deciders:** architect, project owner, lead engineer · **Implements:** ADR doc, ADR-001 action items 2 (the resolver, all six steps), 3 (layout test) and 4 (revision test, built in week 5)

### Context

S11 asks whether a random anchor lands on the same character in every layout. Four things can break that:

| Source | What changes | Can it break an anchor? |
|---|---|---|
| Width, text size, zoom | Line breaks, glyph positions | Only through the pixel ↔ character mapping: normalization reads markup only, so the text is identical |
| Desktop skin (Vector 2022, legacy Vector) | The page around the content | Unlikely; checked cheaply |
| Mobile (Minerva: `?useformat=mobile`; Wikipedia retired the `en.m.` host, which now redirects) | MobileFrontend rewrites the HTML: wrapped sections, lazy-image placeholders without `src`, collapsed references | Yes, at the text level, like S5 between desktop and mobile |
| Our mapping | `sim/anchor.ts` maps a pixel to a character by linear interpolation along the line | Yes: off by several characters mid-line in a proportional font, yet self-consistent in one layout, so a round trip alone can't catch it |

`sim` is pure, the frame reads no layout (ADR-017, ADR-019), and durable anchors are computed lazily (Section 5.4).

### Decision

1. **Two mappings.** `sim` keeps its linear `GroundAnchor` for putting the wizard back after a rescan (local, per frame; week 2 ruling 2). Every stored or sent `Pos` goes through `adapters/wikipedia/anchors.ts`: `anchorAt(point)` (line fragment, then a binary search over character boxes, snapped to a grapheme) and `pointOf(anchor)` (resolve the block, map the offset through its spans, read a `Range`). On demand only, never in the frame.
2. **A pure resolver in `protocol`:** `blockTable(blocks).resolve(ref)`: step 1 (a stable name no other block shares; normalization already leaves shared names off), step 2 (text hash + copy number, confirmed by the quote), then, after an edit (built in week 5 with the revision test): step 3, a block in the same section within 3 positions of the old one whose text holds the quote, or whose first characters are at least 60% alike (medium; never for a block without text, whose quote is empty); step 4, the quote (at least 8 units) in the section (medium), else in exactly one block on the page, else within 20% edits of one block, the section first, a tie no answer (low); step 5, the section's heading (low); else lost (step 6). A text anchor whose block's text changed follows the quote: its offset moves by where the quote now starts, found exactly or within step 4's 20% edits (`relocate`), then `adapters` snaps it to a grapheme. Boundaries: the protocol guarantees only code points (`codePointStart`: never half a surrogate pair), the same on every engine. Grapheme snapping (`graphemeStarts`, `snapToGrapheme` in `adapters`) follows the browser's Unicode tables, which change between versions, so it runs once, where an anchor is made, and the stored offset is never snapped again when it resolves.
3. **Text invariance across skins** (Vitest, a gate): legacy Vector and Minerva captures of one revision normalize to the same blocks as Vector 2022; each difference is fixed by a rule or listed as a known difference (owner ruling on S5). Built in 3c-4 (`protocol/test/normalize.skins.test.ts`): two rules (`NORM_VERSION` 4) drop the table of contents (`toc`: inside the article on legacy Vector only) and content marked `nomobile` (sidebars and timelines, which the mobile skin removes). The one difference left: the mobile skin moves the lead paragraph ahead of the infobox or lead image, so on that skin the lead section is compared as a set, every field but `ord` (owner ruling, week 4); anchors there resolve by text hash and copy number.
4. **Geometry across layouts** (Playwright): 200 seeded anchors on grapheme boundaries per layout must pass (a) `anchorAt(pointOf(a)) = a`, (b) the browser's own hit test (`caretPositionFromPoint`, mapped back through the spans) at the grapheme's two halves, along its line, gives its two edges, and (c) the same `BlockRef` resolves at high confidence in every layout of the page. (d) The outline preview's lookup (`anchorFrom`, ADR-019 amendment 3) gives the same anchor as `anchorAt`, at each anchor and at seeded points anywhere in shown blocks. Each character is scrolled into view first, scroll boxes included. Pass bar: 100%. Excluded by definition, and counted in the test's output: collapsed whitespace at a line wrap or a block's edge (it has no box: an anchor there resolves to the end of the line above); blocks, and text inside a block, that aren't laid out (`display: none`, such as a citation's hidden error message); a space that only element boundaries made (between table cells or math tokens: no character of its own, so its box is the zero-width end of the character before); default-ignorable characters such as a word joiner (no glyph by design); a nonspacing mark with no base, such as a Hebrew vowel point shown alone in a table (drawn, but with no width, so no point lies between its edges); and characters nobody can see at their own box, because other content covers them or they're clipped out of view (the browser's topmost element at a probe point isn't the character's own). Neither the browser's hit test nor a player can point at those. In right-to-left text, the browser's caret is ambiguous where a run meets the line around it and at word spaces inside a run (both logical ends share one visual spot), so a grapheme edge there isn't checked against the caret, on either side of the run's edge; a run is an element whose direction differs from its parent's, or right-to-left letters that no element marks (a Hebrew word in an English paragraph); the grapheme's other edge still is, and these are counted (owner ruling, week 4). On the captured pages, a few characters per layout are covered (at most 3 of 200 on Photosynthesis and United States); Photosynthesis's life timeline, positioned labels over each other (8 of 200), was the most until `NORM_VERSION` 4 dropped it as `nomobile`. Two details found by the full matrix (3c-5): a grapheme never crosses a text node, because the browser's caret never does (a skin-tone modifier that starts its own `<span>`, after a space in the element before, is a character of its own, where `Intl.Segmenter` over the block's joined text would join the two; within one text node the modifier joins the character before it, as Unicode and the browser both have it; corrected in week 5, see the change log, v0.9 item 2; pinned by `grapheme-caret.spec.ts`); and a caret at the start of text normalization skips (a citation marker after a full stop) is the same position as the end of the text just before it, and at its end the start of the text after it. Reported, not gated: the linear mapping's distance from the real glyph, in characters (p50, p95). **The exclusions are a closed list** (the architect's ruling on week 4): collapsed, hidden, boundary, invisible, unspaced, covered, and the right-to-left run edges; a new category needs an amendment to this decision. **Formulas** (week 4 rulings, 4): each `<math>` is one U+FFFC in the block text, and offsets inside a formula aren't addressable; that one character's box is the whole formula, and check (b) for it is that the browser's caret at its two halves lands inside that `<math>` element (a definition for one character, not an exclusion). Built with `NORM_VERSION` 5 (week 5): a formula's span is its `math` element; a point anywhere on a formula gives that one character, and a caret inside it maps to it. Random samples draw few formulas, so `e2e/anchors.spec.ts` also checks every formula on Pythagorean theorem (100, both engines, 1280 and 360 px) against all three checks.
5. **Matrix:** Photosynthesis, Pythagorean theorem, Hebrew alphabet, Chinese characters, Emoji, United States × widths 360, 768, 1280, 1920, 2560 × text sizes (Vector 2022 small/standard/large; Minerva small/regular/large/x-large) × skins (Vector 2022 and legacy Vector at desktop widths, Minerva at 360 and 768) × device pixel ratio 1 and 2. A pairwise cover on pull requests, in a parallel CI job; the full matrix on pushes to `main`. The text-size class is set by the test harness, as the reader's own setting would; the game never does. Legacy Vector has no text-size setting of its own (only the browser's), so it runs at standard size. On the mobile skin the harness also turns on the reader's "expand all sections" setting: below 640 px the skin collapses every section but the lead, and text in a collapsed section has no layout to point at. Built in 3c-5: 360 layouts in full (Vector 2022 in both engines where captured; the other skins are captured in the legacy engine), and a greedy pairwise cover of 37 layouts, chosen from the valid layouts so every valid pair of values is covered (`e2e/support/matrix.ts`).
6. **Revisions** (Vitest, a gate; built in week 5): for 50 articles, the revision before a captured legacy page (`pnpm capture --revisions`: an anonymous page view of `oldid=…&direction=prev`, stepping back past edits that change no article text, at most three times). Anchors made on the older revision resolve on the newer one; ground truth comes from a diff, never from the resolver's clues: exact text matched by a longest common subsequence, then an element named the same once on each side (an infobox row), then a unique exact text elsewhere (a move), then in each changed run a block that keeps half its text at its ends or half its words (an edit or a reformatted citation); a block with no partner was deleted. Two samples per page: 200 anchors anywhere, and 3 on every block the edit touched (changed, moved, renumbered or deleted). **Gate:** no anchor resolves to a wrong block at high confidence, and no deleted block resolves at high confidence. **Floors** (ruling 6 on the week 5 report: regression floors, not targets; the measured rates, right at high confidence; a fall below either fails): 99.8% of anchors anywhere (9,980 of 9,997) and 73.7% on touched blocks (429 of 582; 25.8% more right at medium, 0.5% at low; none wrong at any confidence). Reported: offsets in right blocks against the diff (anywhere: 9,991 right, 5 wrong; touched: 520 right, 37 wrong, 25 inside the edit). **Ceilings on excluded characters** (ruling 6): the layout tests (`e2e/anchors.spec.ts` and the S11 matrix) also fail when a page excludes more sampled characters in a category than its ceiling: the most main's CI excluded at `normVersion` 5, per page and category (per page, engine and skin in the matrix), plus max(2, 10%); a category never seen allows 2 (`e2e/support/exclusion-ceilings.ts`). A ceiling is raised only with the change that causes it, in the same PR.

| Option | Catches the linear error | Catches mobile HTML | Independent of our code | Verdict |
|---|---|---|---|---|
| Anchor equality only | No | No | n/a | ✗ |
| Our round trip only | No | No | No | ✗ |
| **Round trip + browser hit test + text invariance** | **Yes** | **Yes** | **Yes** | **✓** |

### Consequences

- Saved items and later messages get one exact boundary; S11 answers "the same character on screen", not "the same number".
- Three skins of full pages add about 3–4 MB of fixtures (3c-3 added about 2 MB: 16 MB of 30 in all); the capture tool and the e2e server learn the skins (`?useskin=vector`, `?useformat=mobile`).
- **Duplicate blocks (week 6, answer 10; found in #50's review):** step 2 matches text hash and copy number, so deleting the first of two identical paragraphs hands an anchor on it to the survivor at high confidence. **Decided, lands with slice 4's saved-anchor fields:** when a block's text appears more than once, the `BlockRef` saves the number of copies (`copies`). Step 2 stays high only if the page still has that many copies; otherwise it drops to medium and chooses by section and position. A unit test deletes the first of two identical paragraphs. *As built (M1 PR G): every saved ref records `copies`, 1 included, so a unique text that gains a copy drops to medium too. A ref without it was made and resolved in one reading (the game's own anchors) and keeps the old rule. Copies are counted where the anchor is saved (`BlockTable.copiesOf`), so `blockRef`, normalization's output and the goldens are unchanged. Medium step 2 prefers the ref's section, then the nearest position.*
- **Offsets after an edit inside a block** drift by the edit's length: a `BlockRef` carries only the block's first characters, so an edit between them and the anchor can't be seen (37 of 582 anchors on touched blocks; 5 of 9,997 anywhere). Fixing that needs a second quote around the anchor in the anchor itself, a protocol change, proposed in the week 5 report rather than made here. **Ruling 1 (week 5):** saved items carry that context and the `normVersion` from slice 4 (M1). Until then, an offset that `relocate` had to move (the block's fingerprint or quote no longer match) resolves at medium confidence at most: `protocol`'s `resolveOffset`, used by `adapters`' `locateAnchor`. On the revision test, no offset is wrong at high confidence any more (anywhere: 9,979 right, 0 wrong at high; 12 right, 5 wrong at medium. Touched blocks: 411 right, 0 wrong at high; 108 right, 32 wrong at medium), and the test gates that. *As built (M1 PR G): a saved text anchor carries about 16 code units on each side of the spot (`anchorContext`, never splitting a surrogate pair). `relocate` places the offset by the context first, when it occurs exactly once, and such an offset keeps the block's confidence. Context found nowhere or more than once falls back to the quote, at medium at most. The revision test now saves its anchors the way items are saved. Offsets wrong, anywhere: 5 → 1, all at medium; on touched blocks: 33 → 13, all at medium or low; right at high on touched blocks 411 → 421. Still 0 wrong at high, and both floors hold.*
- **Revisit:** if the reported linear error is visible (p95 over 2 characters), give `sim` exact x for the standing wizard. Normalization froze for English at `NORM_VERSION` 5, after the revision test and the formula rule (ADR doc, ADR-001, freeze note).

### Build order

3c-1 resolver, code point rule, graphemes in adapters · 3c-2 `anchorAt` and `pointOf` · 3c-3 captures by skin (`pnpm capture --skin`, the manifest's `skins`) · 3c-4 text invariance across skins · 3c-5 the layout test · week 5: revision captures (`pnpm capture --revisions`, the manifest's `revisions`), steps 3–5 and `relocate`, the revision test, results into Section 14.

## ADR-018: Test fixtures stay in the repository

**Status:** Accepted by the owner on the architect's recommendation (2026-12-02) · **Date:** 2026-12-02 · **Deciders:** architect, project owner

### Context

The gates must be hermetic and reproducible, and fixtures are never edited by hand. S5's page pairs and the long article add about 6–10 MB gzipped; S11's skins and mobile captures will add more.

### Decision

Fixtures stay in the repository, gzipped. S5's pairs store only the article content, in both engines. A fixture-size gate holds them to 30 MB in total; past that, the move to pinned release assets is a new ADR, not a raised limit.

### Options considered

| Option | Hermetic | Durable | New tooling | Verdict |
|---|---|---|---|---|
| **In the repository, gzipped, with a size gate** | **Yes** | **Yes** | **None** | **✓** |
| Git LFS | Yes | Yes | LFS in CI; 1 GB of free bandwidth a month | Later, if the gate is reached |
| CI cache, refilled by the capture tool | No: a miss needs Wikipedia from CI | No: evicted after 7 days | A token in CI | ✗ |
| A fixtures repository or release asset, pinned by hash | Yes | Yes | A download step | Later, if needed |

### Consequences

Every gate runs offline in CI; clones grow by about 10 MB; the gate forces a decision before fixtures sprawl.

## ADR-021: M1, the playground: design decisions before building

**Status:** Accepted by the architect (2026-12-08) · **Date:** 2026-12-08 · **Deciders:** Project owner, lead engineer

### Context

F0 built the hard parts: injection, both layers, the scanner, the frozen text protocol, and grab, throw and heal through the local authority. M1 makes it a playground: **every element responds**, the player can travel by link, and the game asks for consent and reports stats. Sections 5.4.1, 5.11, 5.13, 7.3 and ADR-009 and ADR-010 already describe most of it. Eight gaps stood between them and code:
- how a hit reaction is drawn for an element we may not touch, inside the document layer's 100-element budget;
- which element a hit lands on, when the Level only knows blocks and lines;
- how the player picks what to inspect or interact with;
- where the held item lives during link travel, given that M1 and M2 both listed "saving";
- what the pause menu holds, now that Escape stops dismissing;
- how consent and stats work with no endpoint yet, and frozen permissions;
- what S12 records, where, and whether it ever leaves the device;
- which default shortcut is safe, given that Wikipedia uses Alt+Shift letters as access keys (Alt+Shift+W watches the page).

### Decision

1. **Hit reactions are effects over a box, not projections.** A hit draws a short-lived effect (wobble outline, glitch flicker, dust) over the element's box in the document layer. The element itself is never projected unless it's displaced (grab). Reactions come from a pool of **8**; when the pool is full, the oldest ends early. Material picks the effect and its sound.
2. **Which element was hit:** the contact point goes through `anchorOfCaret` (ADR-020) to a text position, and from there to the innermost element holding it; a solid's hit uses the solid's own element. Classification happens then, on contact (Section 5.4.1), and is cached. **At most 4 classifications per frame;** the rest wait a frame. No `elementFromPoint`: our layers are click-through, and the reading already knows the page.
3. **Targeting is keyboard-first.** Affordance hints (Section 5.11) mark up to 10 elements in reach, nearest first. One of them is **selected** (highlighted, named in the HUD); Tab cycles. **E** grabs or throws, **F** interacts (use a link), **Q** inspects, Esc pauses. Bindings stay data in `content/bindings.ts`.
4. **Inspect is a HUD card** in the screen layer: the tag, one line in the Wizard's voice from `content/inspect` through the locale files (rule 14), and a short read-only view of a few computed CSS properties. The writers room supplies the first 30 texts, most common tags first; until then a fallback line per material ships. Inspect never changes anything.
5. **Link travel in M1 carries one held item in `activeGame`** (session storage), not in an inventory. The M2 Store adds `inventory` in `local` storage, so items survive closing the browser. That ends the M1/M2 double-booking: M1 proves travel with a held item; M2 makes items persistent. Only main-namespace article links are allowed in M1 (Section 5.13's first row); toggles and audio come in M2. **Saved anchors gain their context now:** about 16 characters on each side, the revision, `normVersion` and `copies` (how many blocks share the text hash). Resolver step 2 stays high confidence only when the page still has that many copies; otherwise it drops to medium and chooses by section and position.
6. **The pause menu** (screen layer): Resume, Controls, Privacy (the two consent switches), Dismiss. Esc opens it and moves focus into it, because the player asked; Esc again resumes. Paused means the loop stops and input is freed (Section 2.3). `pagehide` keeps tearing down until M2's back/forward cache work. *As built (M1, plan F): a dialog in the screen layer that takes clicks and covers nothing else, so the page is the player's while paused. Tab stays inside it, and closing it gives focus back to what had it. Controls lists each action with its keys, built from `content/bindings.ts`, and the summon shortcut, which the worker reads with `chrome.commands.getAll()` (new message `game.shortcut`, Section 8). When Chrome assigned none, it says to set one at chrome://extensions/shortcuts. Privacy holds the two consent switches (M1 PR I). *As built (M2 B1, ADR-025):* "Bring the camera back" sits before Dismiss; it resumes and recenters, as H does in play. Showing a hidden tab doesn't resume a paused game. A crash ends the game as a dismissal does and shows the toast "The wizard tripped".*
7. **Consent and stats, end to end, without a real endpoint.** The consent card appears on the **first summon** (not a tab opened at install), both switches off, and the game plays whatever the answer. Counters go to `telemetryBuffer`; the service worker sends batches to `TELEMETRY_ENDPOINT`, a build-time constant. **Production builds ship it empty: nothing is sent until the tester package sets it, after the privacy policy (ADR-014).** End-to-end tests point it at a local sink. Required permissions are frozen, so the endpoint must answer CORS for the extension's origin; no host permission is added for it. *As built (M1 PR I, worker side):* `lib/sw/telemetry.ts` keeps `consent` and `telemetryBuffer` through their write queues. The worker counts `summons` (a game record created), `items_carried` (arriving on another page holding an item, whether by F, a click or Back) and `session_length_s` (from `activeGame.startedAt` when the game ends) itself. The game may send only `frame_ms_bucket`; the router refuses any other metric from it, so nothing is counted twice. A batch is `{ v: METRICS_VERSION, samples, crashes }`, POSTed as JSON with no credentials or referrer. It sums the counters into one sample each, and its samples leave the buffer only once the endpoint answers ok. Batches go when a game ends, on the next summon (since R3 with that summon's count in it), every 50 samples, and at once for a crash report. Turning a switch off drops what waited under it. The `game.ready` reply carries `consent: { telemetry, crashReports, asked }`. The endpoint is `lib/sw/endpoint.ts`: from `WXT_TELEMETRY_ENDPOINT` in the e2e build only; otherwise one marked literal, `ww-endpoint:`, which the gate "Telemetry endpoint empty" requires to be empty in the production build. *As built (M1 PR I, game side):* when the `game.ready` reply says the player wasn't asked, the game pauses behind the consent card, a view of the pause menu's panel. The card shows two switches, both off, and a Play button; Play and Esc both answer it with the switches as they stand, and the game plays either way. Privacy in the pause menu shows the same two switches and sends `consent.set` on each change. The game sends `frame_ms_bucket` only while the player shares stats: one sample per 600 play frames (about 10 s at 60 fps), the bucket of that window's slowest frame, so a stutter isn't averaged away. A crash sends its scrubbed report (`scrubCrash`; skin from `skinOf`, browser and OS from `userAgentData`) before the game ends. The e2e build's endpoint is a local sink (`apps/extension/.env.e2e`), and `e2e/consent.spec.ts` checks the following. Nothing arrives before consent or after declining. After consent, only closed-list samples and one scrubbed report arrive, with no URL, title, page or revision ID, or text. Turning stats off in Privacy stops them. Every other spec starts with the card already answered (both off), through the worker (the `consentAnswered` fixture option). Chrome sent the batch without a CORS preflight, but the worker could read the answer only because the sink sent `Access-Control-Allow-Origin`; without it the batch stayed and was sent again. So the endpoint must answer CORS, as decided.
8. **S12 ghost runs stay on the device.** A run is recorded in the multiplayer format: ADR-001 positions at 10 Hz and ADR-002 keyframes for props, ≤ 64 KB per run, the last 3 runs per page in `local` storage (page IDs are fine there; nothing is sent). The replay uses the remote-wizard renderer (an interpolation buffer of two update intervals) and is drawn as a labeled, translucent echo (ADR-012). In Season 0 it can be a "race your past self" toy; sharing runs is Season 1, opt-in. *As built (M1 PR J, format and storage):* a run is `GhostRun { v, page, recordedAt, widthPx, blocks, frames, events }` (`protocol/ghost.ts`, schema `GhostRunSchema`, guard `isGhostRun`). `frames` is base64 of ADR-001 wire updates back to back, one every 100 ms from the run's start (each update knows its length from its flags); their u16 block IDs index the run's own `blocks` table, as they will index a room's canonical table. `events` are the ADR-002 room messages as confirmed (`grab` with the snapshot viewers draw from, `throw`, `settle`, `heal`), `t` ms after the start. Size is UTF-8 JSON; the recorder (`effects/ghost.ts`) counts it exactly as it grows and stops at 64 KB, so a replay keeps its start. A tick where the wizard hangs on no block repeats the last position, so a frame's index stays its time. Ticks missed in a stall hold the last observed position too (sample-and-hold, R5): only the tick a late position falls in takes it, so an echo never arrives before the player did. The worker keeps runs in `ghostRuns` (Section 7.1) and caps it at the 10 pages recorded most recently, about 2 MB of local storage's 10 MB. `ghost.save` is taken from any of our game's tabs, not only the active one: a dismiss from the shortcut ends the record before the game sends its run. *As built (M1 PR J, game side):* positions come from the level, with no layout read: on a line, the sim's ground anchor (Section 5.7) names the block and character; in the air or on anything without characters (an image, a prop, a rule, the floor), the position hangs on the nearest article line as an air position in content em, and none is recorded beyond the 64 em re-anchor limit (the recorder repeats the last one). The scanner gives a platform's `BlockRef` and back (`blockRefOf`, `blockIdOf`), for the article's blocks only: the rest of the page (header, sidebars, contents) has no anchors of its own in a run, so positions there hang on the article's nearest line and drift between widths. Props report confirmed messages through an observer (`PropObserver`). A throw is reported once it settles, with the bounces it made as keyframes (a fall turned upward, anchored at the nearest article line) and its real flight time: the live message still predicts none. The run is sent with `ghost.save` when the game leaves the page (dismiss, link, page hide), if it lasts 3 s or more. The pause menu's **Race your echo** (before Dismiss) asks `ghost.list` and replays the newest run beside the player. The replay is `createRemoteWizard` and `createInterpolationBuffer` (`render/remote-wizard.ts`): positions arrive at their time and are drawn 200 ms behind, one element labeled "Your echo" (its label is the element's own attribute, so the echo stays one element of the budget). Its props are drawn from their snapshot's words, carried over its head, along their keyframes with the owner's timing (straight across, a gravity arc down), then at rest; a box anchor (an image) falls back to the page's reading. `e2e/ghost.spec.ts` records at 1280 px, replays at 768, 1280 and 1920 px through the pause menu, checks that every position is placed and the thrown heading rests on a line of the block it landed on, and saves screenshots and a video of each replay to `s12-replays/`, uploaded by CI as the `s12-replays` artifact. *As built (M2 G1; ADR-024, amendment 1): a run is version 2 (`GHOST_VERSION`), and a table entry is an article block or an element outside the article, `{ el }`: its structural path from `body`, the holes' selector form (`ELEMENT_PATH`, the same pattern as `HOLE_SELECTOR`; `structuralPath` and `elementAtPath` in `adapters/wikipedia/paths.ts`, which `holes.ts` now uses too). A frame on an element takes a box anchor (`checkGhostRun` refuses a text anchor there): u and v across the box its block's lines cover in the level, plus the air offset in em, so recording still reads no layout. Standing on a line of the header, a sidebar or the footer records that element; in the air, a point inside the box the article's lines cover still hangs on the nearest article line, and a point outside it on the nearest line of any kind. The scanner gives a rest-of-page block's element and back (`elementOfBlock`, `blockIdOfElement`); the game reads each element's path once. A replay finds the element by its path and its block's lines in its own level; where the element isn't shown (Vector 2022 hides the sidebar at 768 px) or its lines aren't scanned yet, the position places nothing and the echo holds, never drawn over the article. Version 1 runs are dropped as the worker reads `ghostRuns`, not migrated. `e2e/ghost-sidebar.spec.ts` records a walk on the table of contents at 1280 px and replays it at 768 (nothing placed), 1280 and 1920 px (every position on the sidebar); `ghost.spec.ts`'s run ends on the sidebar, so at 768 px exactly its sidebar positions are unplaced, and both specs wait for the whole page to be scanned before the echo starts.*
9. **The default shortcut** avoids Chrome's default shortcuts and Wikipedia's Alt+Shift access keys. The candidate is checked against both lists in M1 and recorded in the manifest; players can rebind it. *As built (M1): Ctrl+Shift+X, with the lists and a gate in Section 3.*
10. **Element budget in the document layer (≤ 100):** wizard 1, props ≤ 30, placeholders ≤ 30, hints ≤ 10, reactions ≤ 8, the echo 1, the rest for projectiles and effects (M3). A gate counts elements while playing.

### Options considered

| Gap | Chosen | Rejected, and why |
|---|---|---|
| Hit reactions | Effects over the element's box, pooled | Projecting every hit element (blows the element budget; snapshots for elements that never move) |
| Hit target | `anchorOfCaret` from the contact point | `elementFromPoint` (our layers interfere; a second model of the page beside the reading) |
| Targeting | Keyboard: hints, a selected target, Tab | Mouse hover (the input catcher owns clicks; a second input path to test) |
| Held item in travel | In `activeGame` (session) for M1 | The full Store in M1 (it's M2's work; travel can be proven without it) |
| Consent | On first summon, defaults off | A tab opened at install (intrusive; nothing should happen before a summon) |
| Endpoint access | CORS on our endpoint | A host permission (frozen; it would disable the extension for every user on update) |
| Ghost runs | Local only, last 3 per page | Uploading (Season 1, with accounts and opt-in) |

### Trade-off analysis

M1 stays a playground, not a save system: the held item lives only as long as the session, which is enough to prove travel and keeps M2's Store separate. Effects over boxes give every element a reaction at the cost of fidelity (the paragraph doesn't really bend), which fits the rule that we never touch the page. Keyboard-first targeting is less discoverable than a mouse, so the hints carry more weight; S10's tester question covers it.

### Consequences

- **Easier:** "every element responds" within budget; travel proven without the Store; stats proven before any server exists.
- **Harder:** the writers room's 30 inspect texts become an M1 dependency; the endpoint needs CORS when it's built.
- **Revisit:** reactions as real projections for a few materials after M3 (paper bending); mouse targeting if testers can't find things.

### Action items

1. [ ] Finish F0 first: week 6 answers 3 and 5, and the F0 exit review (Section 17, v0.11).
2. [ ] The default shortcut (decision 9).
3. [x] Classifier tier 1 for every element, the four MVP materials, S10's coverage gate (every element on the fixtures classified, ≤ 0.2 ms each, unknowns as crates).
4. [ ] Hints, selection, inspect card, hit reactions; the element-count gate.
5. [ ] Pause menu; full restore on crash and navigation.
6. [ ] Link travel with a held item; saved-anchor context, `copies` and the step 2 rule, with a unit test that deletes the first of two identical paragraphs.
7. [ ] Consent card, telemetry buffer and batching, the empty endpoint in production, the test sink; a gate that nothing is sent before consent.
8. [ ] Spike S12 and its verdict; S1's preset as the default once the owner reports.

---

## ADR-022: Lean delivery: CI lanes, local-first verification, reading by section, decision rights

**Status:** Accepted by the architect (2026-12-08) · **Date:** 2026-12-08 · **Deciders:** Project owner, lead engineer

### Context

- **GitHub Actions stopped** on 2026-12-08: the account ran out of paid minutes. 100 runs from 2026-12-01 to 2026-12-08 used about 1,994 billed minutes, 1,496 of them on 2026-12-08: the `gates` job 1,192, the S11 matrix 414 (four shards on every push to `main`), `latency` 217, `startup` 171.
- **Every push ran everything:** four jobs on each pull-request push, each installing dependencies, downloading Chromium and building again; seven jobs on each push to `main`; docs-only changes and empty commits included. The whole end-to-end suite ran a second time at 250 ms, although only a few specs touch the authority. S11's full matrix ran on every push to `main`, after the anchor track was closed.
- **Sessions spend tokens on reading and writing, not on code.** The two architecture docs are about 290 KB (roughly 75,000 tokens); sessions were told to read both before anything. Weekly reports ran to several pages, each followed by a review and a new prompt; most of their questions were reversible choices inside the docs. Every PR bumped the doc version and added a change-log entry, which made parallel PRs conflict.

### Decision

1. **Three CI lanes** (`.github/workflows/ci.yml`):

   | Lane | When | What |
   |---|---|---|
   | **Pull request** | A PR that is ready for review (not a draft) and changes more than docs | One job: lint and import rules, typecheck, unit and golden tests, the production build, `pnpm gates`, the end-to-end suite at 0 ms, the **latency core** at 250 ms (the specs that cross the authority: latency, grab, relay, zero idle cost), start-up at 0 ms (scan units, and the 1,000 ms guard). S11 pairwise only when anchor code or fixtures change; tunneling only when the sim or the scanner changes |
   | **Nightly** | 02:17 New York, only if `main` changed in the last 25 hours; or by hand | Everything above on `main`, plus the whole suite at 250 ms, start-up at 250 ms, tunneling, the playtest project, S11 pairwise, and the playtest zip |
   | **Weekly** | Sunday, or by hand | S11's full matrix in four shards |

   **No run on pushes to `main`:** the PR lane already tested the merge. A red nightly is the first thing the next session fixes; nothing merges on top of it until it's fixed or explained.
2. **Local first.** A session runs `pnpm verify` (the PR lane, with quiet output) in its own container before it marks a PR ready. PRs open as drafts; CI runs once per ready PR, not on every push. No empty commits to retrigger CI: ask the owner to rerun from the Actions page.
3. **Deterministic in every PR, timing at night.** Counted gates (imports, bundle size, permissions, code generation, telemetry list, page actions, restore, zero idle cost, goldens, scan units, the authority round trip) run in every PR. Wall-clock percentiles (frame times, start-up time against its budget) run nightly and on the reference machine (ADR-019).
4. **Fewer, finished PRs.** One PR per plan step; stacks at most two deep; no doc version bumps or change-log entries per PR: **the PR description is the change log**, and the architect consolidates the docs at each milestone's end.
5. **Read by section, never whole docs.** `pnpm doc --index` lists every section; `pnpm doc "ADR-016"` or `pnpm doc "5.8"` prints one. Sessions read `CLAUDE.md`, the plan, and only the sections a task touches.
6. **Small outputs.** Quiet reporters (`--reporter=dot`, Turborepo's `--output-logs=errors-only`), `gh run view --log-failed` piped through `grep` or `tail`, never whole logs.
7. **Decision rights.** The session decides anything reversible inside the docs and lists it under "Decisions" in the PR description. It asks the architect only when a change is irreversible (saved formats, the protocol, normalization, permissions, the telemetry list), contradicts the docs, or changes a gate's threshold.
8. **Reports: one page, per finished plan group or when blocked.** Sections: status from GitHub (merged, open, CI, the last nightly), decisions needed (each with a recommendation), new risks, and measurements only when a budget moved more than 10% or failed. PR links replace "what landed" tables.
9. **Reviews scaled to risk.** Before marking a PR ready, the session reviews its own diff against the 14 rules; a full code review happens once per milestone. A new gate is proven once, by planting the violation it guards against; unchanged gates aren't re-proven.

### Options considered

| Option | Verdict |
|---|---|
| Keep everything on every push and buy minutes | ✗ About 2,000 minutes a week at the current pace; slow feedback; tokens untouched |
| Make the repository public (free minutes) | Possible, the owner's call; doesn't fix slow feedback or token use |
| A self-hosted runner on the owner's computer | ✗ Maintenance and security work for a non-specialist owner |
| **Lanes + local-first + deterministic PR gates + reading discipline** | **✓** The same gates; heavy and timing suites daily instead of per push |

### Trade-off analysis

A regression that only a nightly suite catches can sit on `main` for up to a day, instead of failing its PR. That's acceptable with one stream of work and a rule that a red nightly blocks merging. Wall-clock checks were never reliable on shared runners (week 3 and week 6), so moving them to nightly and the reference machine loses nothing. Estimated cost: about 14 minutes per ready PR, 0 for drafts and docs; M1's eleven PRs at one or two runs each, plus nightlies, stay well under the free 2,000 minutes a month.

### Consequences

- **Easier:** CI fits the free allowance; feedback in one job instead of four; sessions start with a few thousand tokens of context instead of about 75,000; fewer round trips to the architect.
- **Harder:** sessions must run `pnpm verify` before marking ready, and watch the nightly.
- **Revisit:** at M2, from the minutes actually used; if a nightly-only failure slips through twice, move that suite into the PR lane.

### Action items

1. [x] `ci.yml` rewritten into the three lanes; the `latency-250-core` Playwright project; `pnpm verify`; `pnpm doc` (this PR).
2. [ ] PR A0 (`docs/plans/M1.md`): move the wall-clock percentile checks out of the PR lane's specs into nightly-only projects; quiet reporters everywhere; try two Playwright workers for the functional specs. *As built: two workers by default after three green PR-lane runs (4.2–4.7 min, against 7.5 min on one); wall-clock runs (`timing`, `startup:reference`) stay on one.*
3. [ ] At M1's end: consolidate the change log from PR descriptions; record the minutes used.

---

## 15. Open questions

- **Pinned (2026-12-02): the long article for 3a/3b.** The plan asks for a fixture over 1,500 blocks. Of 24 long articles counted (legacy engine), none reaches it: United States 1,440, Russian invasion of Ukraine 1,385, Israel 1,361, India 1,206 (the rest under 1,300; most of their blocks are reference-list items). Wikipedia's API then answered 429 (rate limit) to anonymous requests, so the search stopped. Options: after the limit clears, one "long pages" ranking request and 3–4 fetches; lower the bar to ~1,400 (United States); or run the search with `WIKIMEDIA_TOKEN` (an environment variable for the capture tool, never a network secret for a Wikipedia host). Until then, the longest captured fixture stands in for the long article in the budget tests.
- Healing timer length.
- HUD and placeholder style (recommendation: skeuomorphic HUD; the placeholder as 8-bit glitch, matching the bible's front-end vs. back-end look).
- Whether the mobile Wikipedia site is playable in narrow desktop windows, or fails gracefully.
- The telemetry endpoint: host and retention period. It must answer CORS for the extension's origin, because required permissions are frozen (ADR-021, decision 7). It comes with the tester package, after the privacy policy.
- Which tier-2 materials ship right after M3 (recommendation: lists as ladders and glass images that shatter, the most visual for clips).
- Inspect texts: the writing process with the writers room, and how long the "view source" view can be before it overwhelms non-coders.
- The tester programme: how many testers, and the invite and roster process (ADR-011).
- Ghost runs as a shipped feature: when, and the default for sharing echoes (ADR-012).
- **Zod's unused code-generation text in `background.js`:** if the week 4 unlisted store submission draws an objection, replace Zod in `protocol` with a validator that has no code-generation path, keeping the same schemas. (Re-injection versus zero idle cost: resolved by ADR-016.)

---

## 16. Build order

| Milestone | Delivers | Exit criteria |
|---|---|---|
| **F0: Foundations** (about 3–4 weeks; 6 as run) | Walking skeleton through slice 3, feel prototype round 1, identity and anchor spikes, the normalization freeze, CI gates, decisions (Section 16.1) | The exit gate in Section 16.1 |
| **M1: playground** (designed in ADR-021) | Built in F0: on-demand injection, both layers, the camera, the adapter, the scanner, grab, throw and heal through the local authority. **New in M1:** tier 1 for every element (presence, hit reactions, inspect) and the four MVP materials; affordance hints and targeting; the default shortcut; the pause menu and full restore; **link travel, basic:** touch a main-namespace link and arrive holding one item, carried in `activeGame` (saved anchors gain context, the revision, `normVersion` and `copies`); consent with stats and crash reports, end to end to a test sink; spike S12 (ghost runs); S1's preset as the default | Playable on any English article; every element responds (S10's coverage gate); all CI gates green; stats and crash reports reach the test sink only after consent; S12's verdict: replays at other widths look plausible to testers |
| **M2: across articles** | Store with `inventory` in `local` storage (items survive closing the browser), inventory UI, the other allowlisted page actions (local toggles, audio) with safety tests, back/forward cache handling (pause instead of teardown), update handling, the "only badges carry over" notice | Carry an item through 10 articles with no loss or duplication, also under 250 ms injected latency; safety tests green |
| **M3: combat** | Health, damage, bolt, bots, audio | Testers fight for 10 minutes; no crashes in reports |
| **After M3** | Link runs, options page, audio polish, View Transitions (S6), tier-2 materials, crate lifting for any element, interface elements and moving platforms, coding spells on projections, ghost runs as a feature, the store listing made public. Then the multiplayer phase (Season 1): accounts, age checks, rooms at meeting places, echoes, chat and moderation (ADR doc, ADR-011 to ADR-015) | |

### 16.1 Phase F0: Foundations

**Why first.** Every ADR is still Proposed, and the core bets are unproven: movement feel (ADR doc, risk 1), identical text from both HTML engines (ADR-001), and how remote wizards will look. F0 turns the riskiest assumptions into evidence before feature work builds on them.

**Three tracks run in parallel:**

| Track | Work |
|---|---|
| **Prove** | **Walking skeleton:** the thinnest build that crosses every boundary on live Wikipedia: inject → page identity → one block → engine tick → draw in both layers → save through the service worker (local authority) → follow a link by touch → re-inject → item still held → dismiss → page untouched. Spike S3 runs inside it. **S1:** the feel prototype on fixtures, with the tuning panel. **S4, S5 and S11:** identity, cross-engine normalization, anchor invariance and survival; then freeze normalization v1. **S12:** ghost runs. |
| **Decide** | ADR-011 to ADR-015 are recorded in the ADR doc v1.4, with the owner's decisions. Remaining in F0: create the single store listing (unlisted) with the final name and icon; publish the privacy policy; start counsel and the provider shortlists for ADR-013 (long lead times; they don't block M1). |
| **Guard** | All CI gates in Section 11.1 run from the first commit. |

**Suggested schedule** (small team):

| Week | Prove | Decide and guard |
|---|---|---|
| 1 | Repository and CI; skeleton through injection and drawing; S1 build starts; fixture capture for S4, S5 and S11 | CI gates scaffolded; listing name and icon; privacy policy draft |
| 2 | Skeleton through saving and link travel; S1 playtest, round 1; S11 layout test | Latency gate live (local authority) |
| 3 | S12 ghost runs; S11 revision test; S3 checks inside the skeleton; S1 round 2 | Counsel engaged for ADR-013 |
| 4 | Freeze normalization v1; fix what the spikes found | Exit-gate review; unlisted listing created |

**Walking skeleton, slice 1 (done):** a toolbar click or the shortcut makes the service worker probe the tab's isolated world: a running game is dismissed, otherwise `game.js` is injected (idempotently). The game checks eligibility, reads its identity from the inline config, draws the document layer with a placeholder wizard on the first paragraph that has text, and tears everything down through one `Disposables` registry. Verified on live Wikipedia, including a redirect, which reports the target article's ID (ADR-001). Two deliberate shortcuts until the pause menu and the back/forward-cache work land: **Escape dismisses** instead of pausing (Section 2.3), and **`pagehide` tears down** instead of pausing (Section 7.4). Ineligible pages and unreadable identities exit quietly; their toasts come with the screen layer. Both shortcuts are accepted for F0 (2026-12-01), with one constraint from ADR-016: `pagehide` teardown never ends the game. *As built (M1, plan F): Escape pauses and opens the pause menu, and Dismiss is in the menu (ADR-021, decision 6); `pagehide` still tears down.*

**Exit gate (all required before M1; redrawn by the architect's week 5 ruling 8: the freeze, slice 3 and S1 round 1):**
1. S1's first playtest round is played and recorded (`docs/playtest/S1.md`) and picks a **provisional default density preset** (week 6, answer 1); final tuning can continue in M1.
2. The walking skeleton through slice 3 (grab, carry, throw and heal through the local authority) is green in CI with every gate in Section 11.1, the latency gate with a real 250 ms grab round trip, and the tunneling measurement at zero pass-throughs.
3. S4, S5 and S11 pass, and normalization is frozen at whichever `NORM_VERSION` passed them ("normalization v1" means that frozen draft, not the number 1). Nothing is saved with an anchor before the freeze. *(Frozen at `NORM_VERSION` 5, 2026-12-08.)*
4. ADR-011 to ADR-015 are accepted (or revised), and ADR-001, ADR-005 and ADR-007 are moved to Accepted where their spikes passed.

**Moved to M1** (ruling 8): the skeleton's slice 4 (saving and link travel through the relay) and S12 (ghost runs), with S12's verdict among M1's exit criteria. The schedule above is the plan as first drawn; F0 ran six weeks.

**Not in F0:** servers, accounts, payments, chat, the Safari app, the browser version. ADR-011 keeps their seams open.

---

## 17. Change log

**v0.13 (2026-12-08): ADR-022, lean delivery.** CI in three lanes (pull request, nightly, weekly); local-first verification with `pnpm verify`; deterministic gates in every PR and timing at night; the PR description as the change log; reading by section with `pnpm doc`; decision rights; one-page reports. From here, PR descriptions carry the change log until M1's end.

**v0.12 (2026-12-08): ADR-021 (M1 design) and the M1/M2 split.**

1. **ADR-021** records M1's design decisions: hit reactions as pooled effects over a box; hit targets through `anchorOfCaret`; keyboard targeting (E grab, F interact, Q inspect, Tab cycles); the inspect card; one held item in `activeGame` for M1's link travel, with saved-anchor context, `copies` and the step 2 rule; the pause menu; consent on first summon with an empty endpoint in production and CORS instead of a host permission; S12 local only; the shortcut's constraints; the document layer's element budget.
2. **Section 16:** M1 and M2 no longer both list saving and link travel. M1 proves travel with one held item in `activeGame`; M2 adds the Store and `inventory` in `local` storage, the other page actions, back/forward cache handling, updates and the badges notice.

**v0.11 (2026-12-08): the architect's answers on week 6.**

1. **S1 round 1** must be played, recorded, and pick a provisional default density preset; final tuning continues in M1 (Section 16.1, exit item 1).
2. **The one-way sweep stays in our wrapper** (ADR-007): the one-way rule is ours, with its unit tests. Planck isn't forked; the time-of-impact miss is filed upstream with a reproduction (Section 5.8).
3. **Planck's `Date.now` in `World.step` is accepted,** an exception to rule 3, guarded by a test that stubs `Date.now` to a constant and requires an identical seeded trace (Section 5.6).
4. **Images in multi-image templates** are a known gap for Season 0; reconsidered in M1 if playtests want them; a `NORM_VERSION` bump before Season 1 is allowed through the freeze note (Section 5.4.1).
5. **Scan frame p99 on CI:** the frame test pools summons until the sample is stable; reruns aren't a policy; the 4 ms cap stays (Section 11.1).
6. **The `latency` CI job (#47)** is confirmed.
7. **Local `ObjectId`s carry the prefix `l:`** (`l:p1`), so they never collide with server-minted IDs (ADR doc, ObjectId). The coarse predicted rest is fine for single-player; ADR-002's predicted landing is a multiplayer item (Section 5.8).
8. **Start-up time:** units before playable are the hard gate in CI; CI records time and fails only above 1,000 ms; the 500 ms median is checked on a reference machine before each tester build (`pnpm startup:reference`; ADR-019 amendment 2; Sections 9 and 11.1).
9. **Ruling 7 allows resolver bug fixes in F0** (#50, merged).
10. **Duplicate paragraphs:** `BlockRef` gains `copies`; step 2 stays high only while the page has that many copies (ADR-020, consequences). Lands with slice 4's saved-anchor fields.

**v0.10 (2026-12-08): the architect's rulings on week 5.**

1. **Offset drift** (ruling 1): saved items carry the context around the spot and the `normVersion` from slice 4. Until then an offset that `relocate` had to move resolves at medium confidence at most (`resolveOffset`, `locateAnchor`; ADR-020, consequences). Built in week 6 (#46); the revision test gates that no offset is wrong at high confidence.
2. **Skin-tone correction confirmed** (ruling 2): a grapheme ends where a text node does (v0.9, item 2).
3. **The start-up limit table is accepted** (ruling 3), and it holds in CI: the `startup` job, every full-page fixture at the median of 5, is green on `main`. Scan units before playable no longer depend on the machine's speed (week 6, #44: the scan stops in the frame where the game becomes playable; ADR-019 amendment 1).
4. **The start-up gate keeps its own parallel CI job; the gates job keeps 20 minutes** (ruling 4). The 250 ms project joins the start-up job when slice 3 lands.
5. **A point inside a formula maps to the formula's character** (ruling 5): confirmed as built (ADR-020, decision 4).
6. **ADR-020's revision rates are regression floors, not targets** (ruling 6), and each page and exclusion category has a ceiling: the most seen in CI plus max(2, 10%), per page and engine in the main suite and per page, engine and skin in the matrix (`e2e/support/exclusion-ceilings.ts`; ADR-020, decision 6). Built in week 6 (#46).
7. **The anchor track is closed after the freeze** (ruling 7): no more anchor or normalization work in F0. What remains, the saved anchor's context and `normVersion` (ruling 1), comes with slice 4; a change to normalization now takes ADR-001's freeze-note process.
8. **F0's exit is the freeze, slice 3 and S1's first round** (ruling 8); slice 4 and S12 move to M1 (Sections 16 and 16.1, principle 15, F15).

**v0.9 (2026-12-03): the architect's rulings on week 4.**

1. **Season 0 is English only** (ruling 1): eligibility also checks the edition (Section 5.2); other editions get a friendly toast from the locale file and the game exits; required permissions unchanged. Right-to-left editions are a Season 1 item, after S5, S11 and the layout scan pass on Hebrew and Arabic pages (Section 1.4). The normalization freeze covers English.
2. **#34's adapter fixes and exclusions accepted; the exclusions are a closed list** (ruling 2; ADR-020, decision 4); a new category needs an ADR-020 amendment. **Correction found while pinning Chromium:** the skin-tone explanation in 3c-5 (item 11 of v0.8) was wrong. Chromium's hit test and caret movement both join a modifier to the character before it within one text node, as `Intl.Segmenter` does; the matrix's failures were all modifiers that start their own `<span>` on the Emoji page, and the browser's caret never crosses a text node. The rule is now that a grapheme ends where a text node does (`textBreaks` in `anchors.ts`, passed to `graphemeStarts`, `graphemeAt` and `snapToGrapheme`); the "modifier without a base" rule is removed, since on a plain "a 🏽b" it disagreed with the browser. `grapheme-caret.spec.ts` pins both behaviors and fails loudly if Chromium changes either. For the architect's review.
3. **ADR-019 amendment 1** (ruling 3): start-up gated on the median of 5 summons per fixture, p90 reported, plus a hard per-fixture limit on scan units before playable.
4. **Built: the start-up gate** (ADR-019 amendment 1): `e2e/startup.spec.ts` replaces the single-summon check in the frame-budget test; the game reports the scan's work before playable (`perf.scanBeforePlayable`); the per-fixture limits are calibrated (Sections 9, 11.1). It runs as its own CI job, `startup`, beside the gates job, which keeps its 20-minute limit (week 5, ruling 4).
5. **Formulas** (ruling 4): each `<math>` normalizes to one U+FFFC; offsets inside a formula aren't addressable (ADR-020, decision 4; ADR doc, ADR-001). Built with `NORM_VERSION` 5 in week 5: goldens regenerated (new case `formula`); a formula's span is its `math` element, one fragment in the layout scan and one box for anchors; S5, the skins test, the full S11 matrix and the revision test rerun and pass (revision targets unchanged: 99.8% anywhere; 74.1% on touched blocks, 429 of 579). Then the freeze: normalization v1 is `NORM_VERSION` 5, frozen for English on 2026-12-08 (ADR doc v1.8, ADR-001's freeze note).
6. **Built: S11's revision test** (ADR-020, decisions 2 and 6; ADR doc, ADR-001 items 2 and 4): resolver steps 3–5 and `relocate`; 50 revision pairs captured with `pnpm capture --revisions` (legacy engine, about 5 MB; fixtures 21 MB of 30); gate and targets as measured: nothing wrong at high confidence, right at high on 99.8% of anchors anywhere and 73.7% on touched blocks. Offsets after an edit inside a block drift (ADR-020, consequences).

**v0.8 (2026-12-02): week 4 rulings.**

1. **ADR-017 amendment 1 and ADR-019 accepted** (the owner, on the architect's recommendation): scan caps count layout reads and elements walked; the game's frame has hard work limits and percentile time budgets (Sections 9 and 11.1).
2. **Spike S5, reference lists:** the cross-engine test compares the blocks inside `ol.references` as a set, every field but `ord` still matching (the engines number citations in templates in different orders); the order is exact everywhere else (ADR doc, ADR-001).
3. **Normalization draft version 3:** citation backlinks, bare links' numbers and maintenance tags dropped; a quote's paragraphs are its text; figures keyed by the stored file (ADR doc, ADR-001). Found on S5's 50 page pairs: 7 full pages and 43 content-only captures (`pairs/` in `test-fixtures`, `pnpm capture --content-only`).
4. **Spike S5, known engine differences** (owner ruling, option A): two notes where the engines show different content (Water, Python) are listed in the cross-engine test by page and block, and must still occur; anything else fails (ADR doc, ADR-001).
5. **ADR-020 accepted** (the owner): anchor resolution in the page (exact, on demand, in `adapters`; a pure resolver in `protocol`) and the S11 layout test (text invariance across skins; geometry checked against the browser's own hit test; pairwise matrix on pull requests, full on `main`).
6. **ADR-020, 3c-2 built:** `adapters/wikipedia/anchors.ts` (`readPage`, `anchorAt`, `pointOf`, `boxOf`, `anchorOfCaret`). Proposed for the owner's review: the geometry test also excludes characters nobody can see at their own box (covered by other content or clipped out of view), counted in its output; the browser's hit test probes a grapheme's two halves along its line, so vertical text is checked down the line. After review: any character without a box that isn't one of the exclusions fails the test (it used to be counted as collapsed); the exclusions now also name text that isn't laid out inside a visible block, spaces only element boundaries made, and default-ignorable characters. A text block without spans (NFC would change its raw text: ADR-001's offset map) gets a box anchor, not a character one, so the test fails on any such block; none are on the captured pages. `boxOf` picks the raw space CSS draws (the first of its run) and puts an anchor at the end of the text after the last character; `anchorAt` finds the line under the point along the block axis (vertical writing modes included), and scans the whole text node when it's broken across columns.
7. **Start-up margin, fixed** (owner, week 4: CI measured summon → playable at 524–555 ms on United States, over the 500 ms budget, before more PRs): normalization walks the page as one loop over a stack of open elements instead of a generator per element, adds a text node's part where it meets it, and reads an element's classes from its attribute (most have none and share one empty list). Output unchanged (no `NORM_VERSION` bump; every golden matches). Measured on United States in Chromium: normalizing the whole page 34 ms (was 40–48), 86–95 ms at a 3× slowdown (was 119); summon → playable 152–198 ms (was 226–250). The loading phase is now bound by frames, not work.
8. **ADR-020, 3c-3 built:** `pnpm capture --skin vector|minerva|all`; other skins are listed in the manifest's `skins`, each at its Vector 2022 page's revision. Wikipedia retired the mobile host `en.m.wikipedia.org` (it redirects to `en.wikipedia.org`); the main host serves the mobile skin, with MobileFrontend's rewrites, on `?useformat=mobile`, so the capture tool and the e2e server use that. Captured: legacy Vector and mobile for the six matrix pages, and Vector 2022 pages for Hebrew alphabet, Chinese characters and Emoji (15 page views). The skeleton and restore test runs on every skin.
9. **Owner rulings on 3c-3** (week 4): in right-to-left text, the geometry test doesn't check a grapheme edge on a run boundary or a word space against the browser's caret (Chromium reports either logical end there); the other edge still is, counted. The layout scan's preset A test measures line length in display-width units, East Asian wide characters counting 2. The start-up budget's thin margin on CI runners gets a real fix before more PRs (item 7).
10. **ADR-020, 3c-4 built:** text invariance across skins, a Vitest gate. `NORM_VERSION` 4 drops the table of contents (`toc`) and content marked `nomobile`; with them, legacy Vector gives exactly Vector 2022's blocks on all six matrix pages, and so does mobile except for one thing: MobileFrontend moves the lead paragraph ahead of the infobox or lead image. Owner ruling (week 4): on the mobile skin the lead section is compared as a set, every field but `ord`; everywhere else, order and `ord` are exact. Goldens regenerated.
11. **ADR-020, 3c-5 built:** the layout matrix in its own CI job (`s11-matrix`, `pnpm test:matrix`): a pairwise cover of 37 layouts on pull requests, all 360 on pushes to `main`, 200 anchors each, pass bar 100%; it passes in full. Each page draws the same anchors in every layout (one seed per page, blocks in hash order), so each anchor is pinned to the browser's caret at its glyph in every layout. The harness sets text size and, on the mobile skin, "expand all sections" through the reader's own classes. Proposed for the owner's review, found by the matrix and fixed in `adapters`: a skin-tone modifier with no emoji to modify is a grapheme of its own, as the browser's caret has it; a caret at the edge of skipped text (a citation marker) maps to the adjacent text. After the code review: the full matrix runs in four parallel jobs on `main`; the exclusions are named and anything else without a box fails (ADR-020, decision 4), which added two: a nonspacing mark with no base (a Hebrew vowel point shown alone), and the right-to-left ruling's edges for runs no element marks.

**v0.7 (2026-12-02): rulings on the F0 week 3 report.**

1. **Ruling 4's percentile:** pooled frames confirmed, with at least 60 loading frames and 1,000 play frames.
2. **The single-frame cap during play is replaced:** the scan's own work per frame within hard caps (ADR-017: counted in units and layout reads, because no browser clock can separate our time from a garbage collection inside it), a fake-clock unit test proving the scanner yields after every unit, wall-clock p95 ≤ 2 ms and p99 ≤ 4 ms during play, and minor collections per summon tracked on the long article. The play-frame plan stays at 1.5 ms. The pinned open question is closed.
3. **D1, D2 and D5 ratified. D3 ratified with conditions:** `expectedRev` stays the correctness mechanism and conflicts retry (at most 3 times, then `stale` reaches the game); nothing is confirmed to the game before it's in storage; a lost queue loses only unconfirmed writes (Section 6).
4. **D4 ratified,** and the legacy engine is captured explicitly with `?useparsoid=0`.
5. **ADR-017 and ADR-018 accepted** (the owner, on the architect's recommendation): work counters as ruling 2's hard check; fixtures stay in the repository under a 30 MB gate.
6. **Process:** PRs target `main` and are merged before the next is opened, at most two deep; a PR is ready when CI on GitHub is green.

**v0.6 (2026-12-02): rulings on the F0 week 2 report.**

1. **Ratified:** ADR-016 amendments 5–7; normalization spans as extra output, with round-trip invariant tests (ADR doc, ADR-001); preset B's first-line edge and clipping by solids; the outermost `figure`, `table` and `pre` as solids until the classifier; commands in `protocol/commands.ts` with the 1,024 cap.
2. **Ratified with a constraint:** after a content change the wizard may keep its pixel position locally, but every stored or sent position resolves by `fp` + `occ`, never by block number (Section 5.5).
3. **Changed:** the sim starts once the viewport plus one screen above and below is scanned, not the whole page; the scanner keeps its frontier ahead of the wizard, and a wizard that reaches unscanned space is held until the scan catches up (Section 5.5; built in week 3, ahead of plan, because ruling 4's slices put summon → playable at 560 ms in CI, over the 500 ms budget).
4. **Scan budget:** the unit of work is a line; up to 8 ms a frame before playable, 2 ms during play; checked at the 95th percentile of frames on the longest fixture, no frame over 2× the budget (Sections 5.5, 9, 11.1). **Proposed clarification, approved by the owner, for the architect to confirm:** the test pools the frames of 8 summons, because one summon of the longest fixture is playable after only 6–7 frames (with ruling 3), where a 95th percentile is just the slowest frame. The numbers are unchanged.
5. **Back past the summon page:** accepted for F0; the game returns at the next page load in that tab or on a toolbar press (ADR-016, amendment 5).
6. **Owner decisions (week 3 plan):** the relay is injected at the summon, not after `game.ready` (amendment 5 revised); `tools/tuning-panel` and `tools/level-inspector` may import `render`, `sim` and `content`, bundled only in the playtest build; `expectedRev` writes may serialize through an in-memory queue in the worker (it holds no durable state); Parsoid fixtures come from page views with `?useparsoid=1`; playtest tuning values stay in memory, with "copy values".

**v0.5 (2026-12-01): rulings on the F0 week 1 report.**

1. **ADR-016:** re-injection after link travel goes through a relay registered with `scripting.registerContentScripts` only while a game is active. `tabs.onUpdated` is gone (it woke the worker during normal reading). Sections 0, 1.2, 2.1–2.2, 3, 6.1–6.2, 7.3–7.4, 8, 9 and ADR-005 updated; Rule 2 in `CLAUDE.md` gains one sentence.
2. **Zero-idle-cost gate** also checks that no content scripts remain registered after a dismiss.
3. **Zod stays out of `game.js`;** a new gate fails on code generation in the game bundle (Sections 4.3 and 11.1).
4. **Crash reports never carry error messages,** only error class names (Section 10.3).
5. **Metric list v1 ratified** (Section 8).
6. **Wikimedia access for tools:** an OAuth 2 owner-only token held as a secret; never in the extension (Section 12).
7. **Exit gate wording:** "normalization v1" means the draft frozen after S5 and S11 (Section 16.1). The Escape and `pagehide` shortcuts are accepted for F0.
8. **Aligned with the ADR doc v1.5** (fingerprint finalizer, air-offset re-anchoring, ratified codec and `ObjectId`).

**v0.4 (2026-12-01): foundations first.**

1. **Phase F0: Foundations** replaces M0 (Section 16.1): a walking skeleton on live Wikipedia, the feel prototype, identity and anchor spikes, ghost runs, CI gates, and an exit gate before M1.
2. **New spikes:** S11 (anchor invariance and survival: ADR-001's layout and revision tests, previously unscheduled) and S12 (ghost runs: a first look at how remote wizards will appear, with no server).
3. **CI gates from the first commit** (Section 11.1), including a 250 ms latency run and a permission-diff check.
4. **Local authority** (ADR-011): grabs, settles, heals and saves go through request→confirm messages. New summary item, Section 5.8 rule, Store responsibility, hooks row and latency test.
5. **Saved items** carry `origin: "local"` and `season: "s0"`; only badges carry over (ADR-011; new requirement F14).
6. **Permissions frozen;** future sites go in optional host permissions (ADR-014). One store listing, unlisted then public.
7. **Privacy:** the telemetry endpoint doesn't log IP addresses.
8. **New requirement F15** (ghost runs); chat and age checks listed as out of scope for the MVP.
9. **Aligned with the ADR doc v1.4** (ADR-011 to ADR-015) and the owner's decisions of 2026-12-01.

**v0.3 (2026-11-30): every element is interactable.**

1. **ADR-010:** three interaction tiers (presence + reaction + inspect for all; materials for many; allowlisted page actions for a few).
2. **Element classifier** (Section 5.4.1), on contact and cached; profiles with kind, material, geometry, abilities, page action and inspect text.
3. **Generic crate snapshots,** so any element can be lifted or affected without copying page HTML; affected elements become projections.
4. **Links and page actions are used by touch** (box overlap), fixing link use under platform-density preset B. ADR-003's link terrain rule becomes "touching a link" (ADR doc v1.3).
5. **Page-action allowlist** in code with default deny, plus blocked categories (forms, account and editing actions, leaving the wiki) and safety tests.
6. **Affordance hints and the inspect HUD card;** inspect texts written in the Wizard's voice.
7. **Moving platforms and interface elements** planned for after M3.
8. **Spike S10;** new requirements F11–F13; budgets for classification and hints.

**v0.2 (2026-11-30): critique folded in.**

1. **Platform density** is a setting with three presets; spike S1 compares them (every line is likely too dense).
2. **Document-space rendering** (ADR-007) replaces the screen-pinned canvas and per-frame `scrollTo`. Native scrolling, a comfort-box camera, players can scroll.
3. **No resident bootstrap** (ADR-005 revised). The service worker injects on summon and on the active game tab's page loads; true zero idle cost; no re-injection after updates.
4. **Snapshot-only props** (ADR-008). No cloned page HTML, no sanitizer, one drawing path; an opaque visible "missing" placeholder replaces the background-colored patch.
5. **Opt-in usage stats and crash reports** (ADR-009), so the MVP can measure retention and stability.
6. **The engine does no I/O.** `step(state, commands, dt)` → events; a new `effects` package does the saving, sound and telemetry; seeded randomness.
7. **Assets are bundled as bytes** in `game.js`. No web-accessible resources, no URL fetches, no `use_dynamic_url` needed.
8. **The restore test** uses script-free fixtures, plus a control tab on live pages.
9. **One `activeGame` record** replaces the per-navigation hand-off records.
10. **Milestones M0–M3** replace one large MVP; link runs and the options page move after M3.
11. **Small fixes:**
    - navigation waits for the service worker's acknowledgment
    - `Api-User-Agent` header on Wikipedia API calls
    - screen-reader handling (hidden decorative layers, live region)
    - a tuning panel
    - a rolling command log
    - lazy `BlockRef` computation
    - "the Level is the single source of geometry"
12. **Removed:**
    - the top-layer popover host (no longer needed with root-level layers)
    - `web_accessible_resources`
    - `minimum_chrome_version: 130`
    - the content-script bootstrap
    - computed-style copying

**v0.1 (2026-11-30):** first draft.

---

## References

- WXT — https://wxt.dev/knowledge/docs.txt · https://github.com/wxt-dev/wxt
- WXT output for Chrome (service worker) vs. Firefox (background scripts) — https://blog.logrocket.com/?p=190366
- MDN: `background` manifest key (Firefox doesn't support `background.service_worker`) — https://developer.mozilla.org/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background
- Chrome: migrating to a service worker (top-level listeners; storage instead of globals) — https://developer.chrome.com/docs/extensions/migrating/to-service-workers?authuser=6
- Chrome: `chrome.storage` (quotas; session access levels) — https://developer.chrome.com/docs/extensions/reference/storage/
- Chrome: Permission warning guidelines (updates that add warning-bearing permissions disable the extension) — https://developer.chrome.com/docs/extensions/develop/concepts/permission-warnings
- Chrome Web Store: Manifest V3 requirements — https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements
- Chrome: cross-document view transitions — https://developer.chrome.com/docs/web-platform/view-transitions/cross-document
- Planck.js: bodies, bullets, CCD — https://app.unpkg.com/planck@1.5.1/files/docs/pages/body.md
- Planck.js: limitations (determinism; rectangular characters) — https://unpkg.com/planck@1.5.1/docs/pages/limitations.md
- Wikimedia APIs: Rate limits — https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits
- MediaWiki: OAuth owner-only consumers (`Authorization: Bearer` with an access token) — https://www.mediawiki.org/wiki/OAuth/Owner-only_consumers
- Chrome: `chrome.scripting` (`registerContentScripts`, `persistAcrossSessions`) — https://developer.chrome.com/docs/extensions/reference/api/scripting
- Web Wizard ADR-001 to ADR-004 and ADR-011 to ADR-015 — `docs/architecture/WebWizard_Architecture_ADRs.md`

*Websites are never done. Neither is v0.4.*
