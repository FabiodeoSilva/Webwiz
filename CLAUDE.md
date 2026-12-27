# Web Wizard

Guidance for Claude Code sessions in this repository.

Web Wizard is a browser game layered on top of Wikipedia ("the Great Library" in the game). Players are wizards who run, jump, grab and fight on real article pages. Season 0 is a **single-player MVP**: a Chrome and Edge Manifest V3 extension, built with the hooks multiplayer needs later.

**Current phase: M1, the playground** (extension doc, Section 16; designed in ADR-021). F0 is done except S1's first playtest round, which the owner is running.

## Source of truth

- `docs/plans/P2.md`: the current physics plan (letters), group by group, written by the architect. Build it; don't re-plan it.
- `docs/plans/P3.md`: the next physics plan (the whole page, rules, borders), after P2's exit. Don't start it before then.
- `docs/plans/physics.md`: the current physics work (weld-and-break, the Physical Web), written by the architect. Background: `docs/proposals/physical-web.md`.
- `docs/plans/M1.md`: the current plan, PR by PR, written by the architect. Build it; don't re-plan it.
- `docs/architecture/WebWizard_Extension_Architecture.md` (v0.13): how the extension is built, ADR-005 to ADR-010 and ADR-016 to ADR-022, spikes, CI gates, build order.
- `docs/architecture/WebWizard_Architecture_ADRs.md` (v1.9): cross-cutting decisions, ADR-001 to ADR-004 and ADR-011 to ADR-015.
- `docs/architecture/ADR-023-holes-and-tangible-props.md`: holes, tangible props, props that work like their elements (playtest round 2). Folded into the extension doc at M1's end.
- `docs/architecture/ADR-024-everything-is-playable.md`: every element, every page, every edition, one meaning per key (playtest round 3). Folded in at M1's end.
- `docs/architecture/ADR-025-movement-2.md`: Movement 2.0, the move set and its keys (M2 track B).
- `docs/architecture/ADR-026-the-open-web.md`: every website; links as the player's own click; M3 combat, then M4 the open web.
- `docs/architecture/ADR-028-debris-canvas.md`: the debris canvas stays opt-in (preview builds, the lab only).
- `docs/plans/semantic-matter-physics.md` and `docs/plans/universal-web-matter.md`: the preview roadmap, not the current plan.
- *As built, physics presets:* one compile-time `__PHYSICS_PREVIEW__` (a Vite define in `wxt.config.ts`), checked at each call site so release builds drop the code. `WEBWIZ_PHYSICS=p1` (players, the default, the only one a production build accepts) or `preview` (letters, rules, images, frames, containers, the lab; e2e preview builds and playtest ZIPs on request). The gate "No physics preview in production" fails on any `ww-preview-*` marker in release `game.js`.
- **Read by section, never a whole doc** (they're about 290 KB together): `pnpm doc --index` lists every section; `pnpm doc "ADR-016"` or `pnpm doc "5.8"` prints one.
- The extension doc wins on implementation detail; the ADR doc wins on cross-cutting decisions.
- If the work needs something the docs don't cover, or would contradict them, stop and ask, or propose the doc change in the same PR. Don't invent architecture in code.

## Non-negotiable rules

1. **Never modify Wikipedia's DOM structure.** Draw only in our two layers (document layer and screen layer, in closed shadow roots). Page appearance changes only through `ww-` CSS highlights and our one hole sheet, which the game appends to `document.adoptedStyleSheets` and never puts back if the site drops it; restore removes both (ADR-023, as amended by H2). Read page text with `textContent`, never `innerHTML`, and never copy page HTML into our layers.
2. **Nothing runs until the player summons the game.** No manifest `content_scripts`, no `web_accessible_resources`. The service worker injects `game.js` on demand with `chrome.scripting.executeScript`, and injection is idempotent. The only exception is the relay (ADR-016): registered with `scripting.registerContentScripts` while a game is active, unregistered when it ends. The service worker never listens to browsing events such as `tabs.onUpdated`.
3. **`packages/sim` and `packages/protocol` stay pure:** no DOM, no `chrome.*`, no clocks, no `Math.random`. Time arrives as `dt`; randomness comes from the seeded generator passed in. One accepted exception: Planck's own profiling clock inside `World.step`, which never reaches the simulation (a test stubs it and requires an identical trace).
4. **Package boundaries are enforced** (extension doc, Section 4.2). Don't add an import the rules forbid; change the rules only together with the doc.
5. **Shared or saved state goes through the `Authority` interface** as request → confirm or reject (ADR-011). Never assume instant success; the end-to-end suite runs with 250 ms of injected latency.
6. **The service worker is the only writer of `chrome.storage`**, using `expectedRev`. It keeps no state in variables and registers every listener synchronously at the top level. Never use the content script's `localStorage` or IndexedDB: they belong to Wikipedia's origin.
7. **Content is data; behavior is code.** Remote config is declarative JSON only. No `eval`, no remote code, no interpreter for fetched data (Chrome Web Store policy for Manifest V3). Zod stays out of `game.js`: the service worker validates messages, and the game uses hand-written guards from `protocol`.
8. **Real page actions only through the allowlist** in `adapters/wikipedia/pageActions.ts`, which denies by default. F follows any normal `http(s)` link, like the player's own click, on any site (ADR-026). Never press buttons, submit forms, follow `javascript:`/`data:`/`blob:`/`mailto:` or `download` links, or act inside forms and editable areas.
9. **Text extraction is the protocol** (ADR-001). Normalization v1 is frozen at `normVersion` 5 (English): any change to the output of `protocol/normalize` needs an ADR-001 amendment, a `normVersion` bump, regenerated golden files and a migration of stored anchors. Offsets count UTF-16 code units. Other editions play too; their saved anchors resolve at most medium until they have goldens (ADR-024).
10. **Required permissions are frozen:** `storage`, `scripting` and `https://*.wikipedia.org/*` (ADR-014), plus `activeTab` from M4 (ADR-026, no install warning). Every other site goes through the optional all-sites permission, requested in game on a player's click.
11. **Telemetry is opt-in and closed:** only metrics on the closed list, never URLs, titles, page or revision IDs, or any text.
12. **Assets ship inside `game.js` as bytes.** Nothing of ours is fetched by URL; only the pages' own images load: on Wikipedia from `upload.wikimedia.org` or `thumb.wikimedia.org` (exact hosts, https); on the open web (M4) from the image's own site, https only (ADR-026).
13. **Season 0 saved items** carry `origin: "local"` and `season: "s0"` (ADR-011).
14. **No Wikipedia marks** in our names, icons or art; in the game it's "the Great Library". All interface text lives in locale files.

## Current work (M1)

F0 is merged: normalization v1 frozen at `NORM_VERSION` 5, slice 3 built; S1's first playtest round is with the owner. M1 follows `docs/plans/M1.md` in order: A0 (lean CI follow-ups), A (finish F0), B (shortcut), C (classifier tier 1), D (hints, selection, inspect), E (hit reactions), F (pause menu, restore), G (saved-anchor fields), H (link travel with a held item), P1–P5 (playtest round 3, ADR-024), I (consent and stats), J (S12 ghost runs), K (S1 preset, M1 exit review). M2 and M3 come after.

**Not in M1:** servers, accounts, payments, chat, the Safari app, the browser version, sites other than Wikipedia.

## CI gates (must stay green)

Zero idle cost · restore (fixture DOM byte-identical after dismiss) · import rules · `game.js` ≤ 400 KB gzipped · frame budget · start-up (scan units within each fixture's limit; time guard 1,000 ms in CI, 500 ms on the reference machine) · page-action safety · latency (the authority round trip at 250 ms) · telemetry (closed list, no page identifiers) · required permissions unchanged · no code generation · normalization goldens match `normVersion` · S11 anchor invariance.

**Lanes (ADR-022):** a PR that is ready for review runs every deterministic gate in one job (the end-to-end suite at 0 ms, the latency core at 250 ms, start-up at 0 ms; S11 pairwise and tunneling only when their code changes). The nightly lane runs the heavy and timing suites on `main`; the weekly lane runs S11's full matrix. Docs-only PRs and drafts run nothing; pushes to `main` run nothing.

Never skip, disable or loosen a gate to get a build through. Fix the cause, or ask. **A red nightly comes first:** fix or explain it before merging anything else.

## Stack

TypeScript (strict) · pnpm workspaces + Turborepo · WXT · Vitest · Playwright (Chromium with the unpacked extension) · Zod · Planck.js behind a wrapper · Preact or vanilla TypeScript for the HUD.

No WebAssembly and no remotely loaded code in anything that runs in the content script; check every new dependency for both.

## Layout

```
apps/extension/          WXT shell: background.ts (service worker), game.ts (injected), assets, locales
packages/protocol/       normalization, anchors, codecs, message schemas, Authority interface
packages/sim/            engine: step(state, commands, dt) → events; controller; physics wrapper
packages/content/        data only: tuning, presets, classifier rules, materials, inspect texts
packages/adapters/       wikipedia/: eligibility, identity, blocks, layout scan, classifier, pageActions.ts
packages/render/         document layer, screen layer, snapshot renderer, HUD
packages/effects/        engine events → saves, messages, sound, telemetry, command log
packages/platform/       browser-API shims
packages/test-fixtures/  saved Wikipedia pages (scripts removed, both HTML engines), golden files
tools/                   level-inspector, tuning-panel, fixture-capture
```

## Commands

- `pnpm install` · `pnpm dev` (WXT, hot reload) · `pnpm build` (production)
- **`pnpm verify`: the pull-request lane, locally, with quiet output. Run it before marking a PR ready.**
- `pnpm doc --index` · `pnpm doc "<heading>"`: read the docs by section
- `pnpm check`: lint, typecheck, unit tests, build, gates (no browser)
- `pnpm test` (Vitest through Turborepo) · `pnpm lint` · `pnpm typecheck` · `pnpm gates` (after `pnpm build`)
- `pnpm test:e2e` (0 and 250 ms, whole suite) · `pnpm test:latency` · `pnpm test:startup` · `pnpm test:tunneling` · `pnpm test:matrix` (pairwise; `S11_MATRIX=full` for all 360 layouts)
- `pnpm startup:reference`: start-up against 500 ms, on the reference machine before each tester build
- `pnpm capture [--engine legacy|parsoid|both] [--content-only] [--skin vector|minerva|all] [--revisions] <Title>...`: fixtures, never edited by hand (anonymous page views; contact from `WIKIMEDIA_CONTACT`); `--other --engine legacy [--lang <edition>]` for other editions and namespaces (Node's fetch needs `NODE_USE_ENV_PROXY=1` behind the cloud proxy); `--special '<Name>[?query]'` for special pages
- `pnpm namespaces`: regenerate `content/namespaces.json` (Special and Media names for every edition; paced, needs every `*.wikipedia.org` host)
- `pnpm measure:scroll <Title> [<Title>...]`: the page's own scroll-handler time per frame on live pages (Section 5.10); by hand only, never in CI
- `pnpm --filter @webwiz/protocol golden:update`: only after an approved `NORM_VERSION` bump

## Testing notes

- Fixtures come from `tools/fixture-capture` and are never edited by hand; recapture instead. They keep MediaWiki's inline config script (the game's page identity comes from it) and drop every other script.
- Cloud sessions need `*.wikipedia.org` and `*.wikimedia.org` in the environment's allowed domains to capture fixtures or test live pages.
- Requests to Wikipedia's API send an `Api-User-Agent` header, stay rare, and are cached per page and revision.
- To load the unpacked extension, use the Chrome at `$CHROME_PATH` in cloud sessions, or Playwright's Chromium locally.

## Working agreements (ADR-022)

- **Build now, test at checkpoints** (`docs/plans/M1.md`): inside a group, step PRs go into the group branch with `pnpm check` only; at the group's checkpoint, `pnpm verify` and the full suite run, then the group merges into `main`. `main` only receives fully tested groups.
- **Local first:** open PRs as drafts; run `pnpm verify`; mark ready when it's green. CI runs once per ready PR. No empty commits to retrigger CI: ask the owner to rerun it.
- **One PR per plan step,** stacks at most two deep. **The PR description is the change log:** what changed, a "Decisions" list, and anything the architect must rule on. Don't bump doc versions or add change-log entries; the architect consolidates the docs at each milestone's end. Docs record decisions; add "as built" notes only where behavior differs from the doc.
- **Decide or ask:** decide anything reversible inside the docs and list it under "Decisions". Ask the architect only when a change is irreversible (saved formats, the protocol, normalization, permissions, the telemetry list), contradicts the docs, or changes a gate's threshold.
- **Every feature gets a lab experiment** (`docs/plans/lab.md`, "The lab as a science bench"): a room with a hypothesis, method, instruments and Pass/Fail checks that feed the automatic report. The PR names the room.
- **Keep output small:** quiet reporters (`--reporter=dot`, `--output-logs=errors-only`); `gh run view --log-failed | grep -E "Error|✘|expect" | head`; never paste whole logs.
- **Review to risk:** before marking ready, review your own diff against the 14 rules; a full code review once per milestone. Prove a new gate once by planting its violation; don't re-prove unchanged gates.
- **Reports: one page,** per finished plan group or when blocked, as a Claude Doc: status from GitHub (merged, open, CI, the last nightly), decisions needed with a recommendation each, new risks, and measurements only when a budget moved more than 10% or failed. Link PRs instead of listing what landed.
- Tests first for `protocol` and `sim`; they run in Node and must be deterministic.
- Keep this file short. Add a rule here only if it applies to every session.
