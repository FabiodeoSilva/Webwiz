# Physical Web invariant fuzzer — Layers 1 and 2
Approved architecture: Dec 22, 2026, section 3 as amended (2a model, 2b browser).
No production edits, no changed gates or thresholds. Browser Layer 3 is deferred.

Run:
```sh
pnpm --filter @webwiz/sim exec vitest run test/fuzz
pnpm --filter @webwiz/protocol exec vitest run test/fuzz
```
Seed schedule is fixed at 32 per campaign; source/physics/authority/inventory each
generate 96 actions per seed, containment 13. Replay uses explicit action data
and repeats each sequence on a fresh instance. Arrival batches capture versions
before delivery. Inventory starts near capacity. Shrinking removes chunks then
single actions while preserving the invariant and diagnostic (one-deletion
minimal, not globally minimal). Failures include a named regression snippet:
paste into the failing test module and import `verifyReplay` from the campaign
helper. A CI artifact contains both test reports. Do not convert a failure to
a skip; file a builder issue with the report and keep the regression red.

## Coverage boundary
These are initial adversarial campaigns, not proof of all eleven invariants.
The tests use production Node APIs and independent oracles, never guessed
browser state.

| Invariant | Current Node evidence / remaining observation |
|---|---|
| 1 one owner | dense source partition, physical source keys and inventory oracle |
| 2a one visible copy in model | source partition is exclusive; actual host publication mask/draw intent needs an observation projection (not inferred from owner) |
| 2b painted copy | deferred browser layer |
| 3 continuity | stable source keys through body transitions, containment, inventory |
| 4 atomicity | rejected claims and activations, gate denial, atomic containment, room/inventory refusals |
| 5 authority | independent room transition table, versioned release, delayed response; host cancellation and saved CAS require host harness |
| 6 no trap | actual restore eligibility with Jay/held/resting geometry is host-side; not claimed |
| 7 resources | real Planck body/contact census and caps; ledger and inventory; host reservations not exposed |
| 8 current geometry | solver reflow exercised; stale host geometry admission needs epoch witness observation |
| 9 restore | pure ledger/solver teardown; page byte identity deferred to Layer 3 |
| 10 determinism | all campaigns replay full traces twice with identical explicit inputs |
| 11 containment owns nothing | shell and independent cargo identities and atomic gate; cross-page owner transfer still needs host integration |

The nightly job uses the same fixed budget so failures are replayable. It does
not change the existing CI workflow; this job also runs on this fuzzer PR.
After #203 merges, rebase onto main and require green before merging.
