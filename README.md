# Web Wizard

A browser game played on Wikipedia's article pages (in the game, "the Great Library"). You're a wizard who runs, jumps, grabs and fights across the real page. Season 0 is a single-player Manifest V3 extension for Chrome and Edge.

The game only ever draws in its own layers. It never changes Wikipedia's page, and nothing of it runs until the player summons it.

## Where things are decided

- `CLAUDE.md`: the rules every change keeps, the commands, the current phase.
- `docs/architecture/WebWizard_Extension_Architecture.md`: how the extension is built.
- `docs/architecture/WebWizard_Architecture_ADRs.md`: the cross-cutting decisions.
- `docs/plans/`: the plans and their as-built notes (`H1.md` is the save path).

The extension doc wins on implementation detail; the ADR doc wins on cross-cutting decisions.

## Setup

Node 22 or later, and pnpm 10 (the version is pinned in `package.json`).

```sh
pnpm install          # also runs `wxt prepare` in apps/extension
pnpm build            # every package, then the extension into apps/extension/.output/chrome-mv3
```

To play: open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, and pick `apps/extension/.output/chrome-mv3`. Then open an English Wikipedia article and click the toolbar button (or press the shortcut).

`pnpm dev` builds with hot reload. `pnpm --filter @webwiz/extension build:playtest` builds the playtest build, which adds the tuning tools and the lab.

## Commands

| Command | What it does |
|---|---|
| `pnpm check` | Lint, typecheck, unit tests, build and gates. Run before every PR. |
| `pnpm test` | Unit, golden and gate tests (Vitest), through Turborepo |
| `pnpm lint` | ESLint, with the package import rules |
| `pnpm typecheck` | TypeScript in every package (`sim` and `protocol` without the DOM library) |
| `pnpm gates` | Permissions, bundle budget, no WebAssembly or remote code (after `pnpm build`) |
| `pnpm test:e2e` | Playwright with the unpacked extension, at 0 and 250 ms of latency |
| `pnpm test:matrix` | S11's layout matrix: pairwise by default, everything with `S11_MATRIX=full` |
| `pnpm test:startup` | Start-up time, at 0 and 250 ms |
| `pnpm capture <Title>…` | Saves Wikipedia pages as test fixtures (`CLAUDE.md` lists the flags) |

- **One package:** `pnpm --filter @webwiz/sim test`.
- **One file:** `npx vitest run test/loop.test.ts`, from the package's directory.
- **One end-to-end spec:** build the test extensions first (`pnpm --filter @webwiz/extension build:e2e`), then run, from `apps/extension`: `npx playwright test --project=e2e e2e/bag.spec.ts --trace off`.

## The code

```
apps/extension/
  entrypoints/background.ts   the service worker: listeners, the coordinator, the message router
  entrypoints/game.ts         the game, injected into a tab on demand (startGame in lib/game.ts)
  entrypoints/relay.ts        the relay (ADR-016): registered only while a game is active
  entrypoints/options/        the lab (playtest builds only)
  lib/sw/                     the worker's side: coordinator, claims, router, Store, telemetry
  lib/                        the game's side: game.ts (lifecycle), play.ts (the frame loop), props, holes, the bag
packages/protocol/            text normalization, anchors, messages and their guards, Store operations
packages/sim/                 the engine: step(state, commands, dt), the controller, physics behind a wrapper
packages/adapters/            wikipedia/: eligibility, identity, layout scan into platforms, classifier, page actions
packages/render/              the document and screen layers, the wizard, the HUD and menus
packages/content/             data only: tuning, presets, classifier rules, materials
packages/platform/            browser-API shims (the bridge, disposables)
packages/test-fixtures/       saved Wikipedia pages and golden files
tools/                        fixture capture, gates, the tuning panel, scripts
```

`sim` and `protocol` stay pure: no DOM, no `chrome.*`, no clocks, no `Math.random`. The worker is the only writer of `chrome.storage`.

## Tracing a summon

This is what happens from the toolbar click until the wizard lands. Follow it in order:

1. **The click.** `lib/sw/listeners.ts` registers `action.onClicked` and `commands.onCommand` at the worker's top level. Both call `toggleGame` in `lib/sw/coordinator.ts`.
2. **The probe.** `toggleGame` injects `dismissIfRunning` into the tab's isolated world.
   - If a game is running there, the probe dismisses it, and the worker ends that game's claim.
   - Otherwise the probe returns the page's `documentId`, which pins the summon to that document.
3. **The claim.** In the worker's queue, the summon writes `activeGame` to session storage: the tab, the document, a new epoch and a fresh namespace (`lib/sw/claims.ts`).
4. **The injection.** `game.js` is injected into that document only (`chrome.scripting.executeScript`, idempotent), and the relay right behind it. If the page declines (ineligible, or no identity), the worker withdraws that summon's claim.
5. **The game starts.** `startGame` in `lib/game.ts` checks eligibility, reads the page's identity from MediaWiki's inline config, and opens its layers in closed shadow roots. Then it sends `game.ready`.
6. **The arrival.** The router (`lib/sw/router.ts`) validates the message with Zod. `gameReady` moves the claim to `active` and answers with the `Arrival`: the namespace, the item in hand, and consent.
7. **Play.** The game binds its Store session (`lib/store-session.ts`) to that namespace. The layout scan (`packages/adapters`) turns the page into platforms. `lib/play.ts` runs the frame loop: `fixedSteps` (`packages/sim/src/loop.ts`) decides how many 1/60 s steps of `sim` to run, and the render layer draws.
8. **Saving.** A grab, a stow or a throw is a `store.op` carrying the session's namespace and its next number. The worker admits it only from the holder document (`decideOp`), and the game shows only what the worker confirmed. The end-to-end suite also runs this at 250 ms of latency.

**To watch it live,** load the e2e build (`apps/extension/.output/chrome-mv3-e2e`, after `build:e2e`). It exposes `globalThis.__webwizE2E` in the worker. The Playwright fixtures in `apps/extension/e2e/fixtures.ts` use it to toggle the game and read the worker's state.
