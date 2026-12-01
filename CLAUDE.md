# Web Wizard

Guidance for Claude Code sessions in this repository.

Web Wizard is a browser game layered on top of Wikipedia ("the Great Library" in the game). Players are wizards who run, jump, grab and fight on real article pages. Season 0 is a **single-player MVP**: a Chrome and Edge Manifest V3 extension, built with the hooks multiplayer needs later.

**Current phase: F0, Foundations** (extension doc, Section 16.1). Prove the riskiest assumptions in code before any feature work.

## Source of truth

- `docs/architecture/WebWizard_Extension_Architecture.md` (v0.4): how the extension is built, ADR-005 to ADR-010, spikes, CI gates, build order.
- `docs/architecture/WebWizard_Architecture_ADRs.md` (v1.4): cross-cutting decisions, ADR-001 to ADR-004 and ADR-011 to ADR-015.
- The extension doc wins on implementation detail; the ADR doc wins on cross-cutting decisions.
- If the work needs something the docs don't cover, or would contradict them, stop and ask, or propose the doc or ADR change in the same PR. Don't invent architecture in code.
- When code changes behavior the docs describe, update the docs in the same PR.

## Non-negotiable rules

1. **Never modify Wikipedia's DOM.** Draw only in our two layers (document layer and screen layer, in closed shadow roots). Read page text with `textContent`, never `innerHTML`, and never copy page HTML into our layers.
2. **Nothing runs until the player summons the game.** No manifest `content_scripts`, no `web_accessible_resources`. The service worker injects `game.js` on demand with `chrome.scripting.executeScript`, and injection is idempotent.
3. **`packages/sim` and `packages/protocol` stay pure:** no DOM, no `chrome.*`, no clocks, no `Math.random`. Time arrives as `dt`; randomness comes from the seeded generator passed in.
4. **Package boundaries are enforced** (extension doc, Section 4.2). Don't add an import the rules forbid; change the rules only together with the doc.
5. **Shared or saved state goes through the `Authority` interface** as request → confirm or reject (ADR-011). Never assume instant success; the end-to-end suite runs with 250 ms of injected latency.
6. **The service worker is the only writer of `chrome.storage`**, using `expectedRev`. It keeps no state in variables and registers every listener synchronously at the top level. Never use the content script's `localStorage` or IndexedDB: they belong to Wikipedia's origin.
7. **Content is data; behavior is code.** Remote config is declarative JSON only. No `eval`, no remote code, no interpreter for fetched data (Chrome Web Store policy for Manifest V3).
8. **Real page actions only through the allowlist** in `adapters/wikipedia/pageActions.ts`, which denies by default. Never trigger forms, submits, edit or account actions, or links that leave the wiki.
9. **Text extraction is the protocol** (ADR-001). Any change to the output of `protocol/normalize` needs a `normVersion` bump and regenerated golden files. Offsets count UTF-16 code units.
10. **Required permissions are frozen:** `storage`, `scripting` and `https://*.wikipedia.org/*` (ADR-014). New access goes in optional permissions, requested in game on a player's click.
11. **Telemetry is opt-in and closed:** only metrics on the closed list, never URLs, titles, page or revision IDs, or any text.
12. **Assets ship inside `game.js` as bytes.** Nothing of ours is fetched by URL; only Wikipedia's own images load from `upload.wikimedia.org`.
13. **Season 0 saved items** carry `origin: "local"` and `season: "s0"` (ADR-011).
14. **No Wikipedia marks** in our names, icons or art; in the game it's "the Great Library". All interface text lives in locale files.

## Current work (F0)

Week 1, in this order:

1. **`packages/protocol` contracts, with tests:** `BlockRef`, `Anchor`, `Pos`, `Rest` and the update codec; `PropSnapshot`, `Item`, `ActiveGame`; versioned message schemas (Zod); the `Authority` interface and a `LocalAuthority` with 0, 100 or 250 ms of latency; the closed metric list; normalization v0 with a golden-test harness.
2. **Monorepo** (pnpm workspaces + Turborepo) with every CI gate wired while the gates are still trivially green.
3. **Skeleton slice 1 on live Wikipedia:** toolbar click → inject → read the page ID from the page → draw a placeholder wizard in the document layer → Esc dismisses → page byte-identical.

Then slices 2–4 (platforms and movement; grab, throw and heal through the local authority; saving and link travel), alongside spikes S1 (feel), S4, S5 and S11 (identity, normalization, anchors) and S12 (ghost runs).

**Not in F0:** servers, accounts, payments, chat, the Safari app, the browser version, sites other than Wikipedia.

## CI gates (must stay green)

Zero idle cost · restore (fixture DOM byte-identical after dismiss) · import rules · `game.js` ≤ 400 KB gzipped · frame budget (≥ 50 fps on the longest fixture) · page-action safety · latency (end-to-end at 250 ms) · telemetry (closed list, no page identifiers) · required permissions unchanged · normalization goldens match `normVersion`.

Never skip, disable or loosen a gate to get a build through. Fix the cause, or ask.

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

Fill these in as the scripts land, and keep them current:

- `pnpm install`
- `pnpm dev`: WXT development build with hot reload
- `pnpm build`: production build of the extension
- `pnpm test`: unit, golden and gate tests (Vitest), through Turborepo
- `pnpm test:e2e`: Playwright with the unpacked extension, at 0 and 250 ms of latency
- `pnpm lint`: ESLint, including the import rules
- `pnpm typecheck`: TypeScript in every package (`sim` and `protocol` compile without the DOM library)
- `pnpm gates`: permissions, bundle budget, no WebAssembly or remote code (needs `pnpm build` first)
- `pnpm check`: lint, typecheck, test, build and gates; `pnpm test:e2e` covers the rest of the CI gates
- `pnpm --filter @webwiz/protocol golden:update`: regenerate normalization goldens, only after bumping `NORM_VERSION`

## Testing notes

- Fixtures come from `tools/fixture-capture` and are never edited by hand; recapture instead. They keep MediaWiki's inline config script (the game's page identity comes from it) and drop every other script.
- Cloud sessions need `*.wikipedia.org` and `*.wikimedia.org` in the environment's allowed domains to capture fixtures or test live pages.
- Requests to Wikipedia's API send an `Api-User-Agent` header, stay rare, and are cached per page and revision.
- To load the unpacked extension, use the Chrome at `$CHROME_PATH` in cloud sessions, or Playwright's Chromium locally.

## Working agreements

- Small PRs: one contract or slice at a time, with every gate green.
- Tests first for `protocol` and `sim`; they run in Node and must be deterministic.
- Keep this file short. Add a rule here only if it applies to every session; details belong in the docs.
