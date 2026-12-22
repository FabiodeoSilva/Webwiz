## ADR-028: The debris canvas stays opt-in

**Status:** Accepted for the `physical-web` group (owner, 2026-12-22, through the integration plan); the default is revisited when the trigger below is met · **Date:** 2026-12-22 · **Deciders:** Project owner, architect
**Amends:** nothing in force; records the P1.5 decision (`docs/plans/P1-5-debris-renderer.md`). Read with `pnpm doc "ADR-028"`.

### Context

A loose word is drawn as its own element in the document layer (ruling 3 on P1). P1.5 built a hybrid alternative: one lazy, viewport-sized canvas in the document layer paints moving plain-text debris, while held and resting pieces, ordinary props and any text the painter can't reproduce keep their DOM view. Each atom keeps its source key, mask and physics identity; a view is retired only after the canvas has drawn it, and a lost context hands everything back to the DOM.

Measured on a hosted runner (4 cores, not the reference machine; run 50674506695), with synthetic dense samples, three repeats each:

| Active atoms | DOM draw p95 | Hybrid draw p95 | Peak layer elements |
|---|---|---|---|
| 30 | 0.1 ms | 0.3–0.4 ms | — |
| 512 | 0.7–0.9 ms | 2.2–2.6 ms | 514 → 3 |

Both held about 60 FPS. In the real game the peak loose load was five atoms, at 1.3 ms (DOM) and 1.5 ms (hybrid) game-frame p95. The canvas saves elements, not CPU time, and costs more time at every load measured. It also changes behavior: a flying canvas word can't be selected natively, and canvas ink sits behind the DOM views, so overlaps can stack differently.

### Decision

1. **The DOM renderer is the only one players get.** The canvas code is compiled only into `preview` builds (`__PHYSICS_PREVIEW__`); a release `game.js` carries none of it (the "No physics preview in production" gate).
2. **In a preview build it runs only in the lab**, chosen before any piece exists; never by remote config, never as a player control.
3. **The 30 drawn-atom budget stays**, whatever renderer draws.
4. **Revisit when** the real game's observed loose load passes 30 atoms (the drawn budget's ceiling) under a raised limit the architect has approved, or when element count is shown to cost frame time on the reference machine. Then measure both renderers on the live tape at that load, at 0 and 250 ms, before any default changes.

### Consequences

- The nightly `debris` lane (`pnpm --filter @webwiz/extension bench:debris`) keeps measuring both renderers from the preview builds; it gates nothing.
- Native selection, occlusion and typography of canvas words need the owner's review in a preview playtest before the canvas could ever ship.
- Real GPU context loss and renderer memory on the reference device stay unmeasured.
