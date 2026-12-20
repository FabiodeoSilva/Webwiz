# Test hardening 03 — resource lifecycle and destruction soak

Base `2310c664` (A1), independent of #164 and #165 and the open #160/#163 work.
Tests only: no production, physics tuning, healing policy, permissions, workflow,
or existing timing-gate changes.

## Assertions

- **Actual solver:** capture the real Planck World just as it is constructed,
  then restore the spy before play. Walk its bodies and fixtures independently
  of the wrapper's maps. Check exact wall fixtures, body identities, compound
  fixture identities, static fixture counts after holes/reflow, caps, contacts
  and absence of joints. A wrapper counter cannot hide an extra body.
- **Churn:** 64 reproducible bursts max out the dynamic budget, fracture a
  word, alternate abort/reattach and normal removal, move the active cache,
  cut and close holes and change the level while bodies are alive. After
  removal and one cache-maintenance step, the actual World must have only its
  single three-fixture wall and zero contacts. A separate real multi-word
  split checks every step and cleanup.
- **Disposables:** 64 sessions reuse the same event target and exercise timers
  even when another cleanup throws. A late async registration after dismissal
  must be removed immediately.
- **Browser teardown:** the same synthetic page is warmed with toolbar, menu
  and fault teardown, then those three paths repeat. In each session a real
  grab/drop creates a hole and a prop. Verify actual host input, DOM and page
  looks, no highlights, worker registrations/active game/held item, and probe
  post-dismiss mutation, resize and scroll for stale callbacks. Measure
  renderer documents, nodes and listeners after two garbage collections and
  check each measured sample against the warmed baseline. Plant/remove a
  real listener to prove the counter works, and require that the active
  game is visible to it too.
- **Long workload:** roughly 65 seconds of scripted destructive platforming
  with repeated live-zone repositioning in the existing isolated nightly
  @timing project. Sample independent 2-second frame windows, active renderer
  resources, debris, masks, zone and static caps; require repeated real
  breakage, no unexpected abort and full dismissal restoration. Heap bytes,
  active resource growth and FPS drift are attached as diagnostics; no guessed
  numerical memory/performance target or relaxation of ADR-019/022 budgets.

## Verification and limitations

- 18 isolated Node assertion cases passed (11 planted solver census cases,
  7 lifecycle metrics cases); 2 additional disposable stress cases passed
  using the real registry and Node's fake clock/real EventTarget via a local
  assertion shim. All changed TypeScript parsed after stripping types.
- The live Planck tests, Chromium lifecycle/soak, full Vitest/typecheck and
  `pnpm verify` are pending because the checkout fails TLS certificate
  validation and workspace dependencies/Chromium binary are unavailable.
  Draft until the full suite passes; investigate failure causes rather than
  loosening counters or gates.
- Memory.getDOMCounters is renderer-wide, not attribution to a particular
  game script. Warm identical fixtures and explicit positive controls reduce
  noise but require calibration in real CI. JS heap growth is diagnostic
  only. The cold-to-warm samples are preserved; first-summon caches aren't
  treated as definite leaks. The Planck inspector detects live solver
  objects, not arbitrary JS references to already-destroyed bodies.
- The short browser test runs in PR e2e and the full nightly latency project,
  while the ~65-second workload only runs on the isolated nightly timing
  project. No existing test is disabled. Actual additional CI runtime not
  measured. Combat, navigation/restart churn, multi-hour and multi-tab heap
  snapshots, and future character/image fragments need separate tests.
