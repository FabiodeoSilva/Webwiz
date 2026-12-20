# Test hardening 04 — deterministic replay and authority arrival order

**Scope:** test-only, independent branch from main `2310c66`. No production engine, ghost format, permissions, storage, telemetry, package boundaries or gate thresholds are modified.

## Blind spot

A position-only replay assertion can pass while a combat event, attachment, ownership version or random stream has diverged. In particular the user-visible ghost is a sampled visual recording (positions and confirmed prop events), not a deterministic simulation command log. These tests are not a change to that contract.

## What this adds

- A detached, finite, plain-data snapshot and exact first-divergence oracle. Numbers are compared with Object.is; event and array order are significant; record key order is not. Missing keys, changed numbers, reordered events and truncated traces have planted checks. Failure reports include the seed/cadence context, tick, nested field and command.
- A 240-fixed-tick P1/M3 simulation composition with actual Planck, controller, melee, landing judge, combat coordinator and fixed-step accumulator. It records wizard state and held inputs, surfaces, enemies, melee and drop-watch state, prop poses and modes, compound IDs and atom poses/attachments, holes and platform spans, RNG consumption counts and ordered events. The fixture must actually fracture, produce holes, land, spawn a bug and consume both RNG streams. Three frame schedules deliver exactly the same logical tape without crossing the substep cap. Removing the kick must be detected at the first changed command; changing seed must be seen in state. An independent moving-target replay requires an actual confirmed melee impact and defeat.
- A real LocalRoomAuthority replay with fake-clock 250-ms delivery and seeded jitter. It exercises contested acquisition, forged/stale ownership, throw, settle, transfer, blocked healing, home, regrab and an ABA stale throw. Every response and checkpoint is compared, with explicit expected outcomes. Equal arrival order at 0 and 250 ms yields equal logical outcomes; reversing arrivals legitimately changes the winner.

## Limits

The composition supplies a fixed page, view, and scripted initial prop launch; it projects observable public state, not hidden Planck caches or host-side DOM/ledger, remote transport, service-worker state, rollback, cross-device floating-point conformance, variable layout, input sampling or actual ghost playback. It does not simulate the extension's host-driven respawn/reset. The fake timer test covers arrival ordering, not a real network, and does not promise that different jitter/arrival schedules produce the same results. No new replay protocol or save format is implied.

## Verification

- Five replay-oracle cases, three authority cases (real authority, guards and RNG), and the moving-target melee case passed locally after TypeScript syntax stripping and a small Node test/assertion shim; the authority run used an isolated virtual timer shim.
- The other two Planck-dependent composition cases, native Vitest/typecheck, browser e2e and full `pnpm verify` have **not** run here: the checkout is blocked by TLS certificate validation and workspace dependencies are not installed. The syntax of the new TS files was parsed by Node; this is not a typecheck.
- Keep this PR as draft and separate from the other test-hardening PRs until native Vitest and the complete verify gates are green; measure actual test wall time on CI before approving.
