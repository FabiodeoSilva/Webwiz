# Test hardening 02 — fracture conservation

Base: `2310c664` (A1); independent of draft #164 and open A2 #163.
No runtime, protocol, permissions, tuning, gate thresholds or healing policy changed.

## What is now asserted

- The existing P1 laws and seeded 240-step physics trace compare the original
  exact atom key set to living compounds, with multiplicity one. Both directions
  of mask coverage are checked. Loose bodies must be props, attached bodies must
  not be. A separate chronological replay of loose/split events must agree with
  the observed body/atom mapping. Legitimate cracks are not loose events.
- The census is intentionally for no-grab/no-heal scenes; transaction tests test
  those transitions separately. Original geometry is looked up by key through
  the existing map instead of repeated whole-paragraph searches.
- 10 oracle tests plant counterfeit/missing atoms, duplicate atoms, missing or
  wrong masks, duplicate masks, swapped split ownership, orphan/degenerate
  splits and repeated events. Count equality alone cannot pass.
- The extension transaction test runs the game physics, live-zone owner map
  and source ledger together. It checks every UTF-16 unit after each actual
  strike and impact step, a multi-word compound, split, one-body heal, independent
  same-fingerprint occurrence and rejected duplicate grab. Two further tests
  inject a late mask refusal and a stale source with multiple descendants.
- A Chromium E2E creates unique six-letter tokens inside a captured Toaster
  paragraph. Real highlight ranges are compared with the actual text views
  in the closed shadow layer using CDP, including offsets and duplicate ranges.
  Counters are not the oracle. Dismiss must remove every mask/view and restore
  the fixture. This covers existing P1 words, not future character/liquid or
  image-fragment destruction.

## Verification

- 10 isolated Node assertion cases passed using the same census test bodies.
- 2 event-only transaction cases passed against the actual A1 ledger, pieces
  and publication functions, with unused layout adapter and tuning replaced by
  a throwing adapter stub/unused empty tuning, no simulated physics result.
- Changed TypeScript parsed (not typechecked).
- Full `pnpm verify`, real Planck integration, Vitest, and Chromium E2E remain
  pending: Git checkout fails certificate validation; the local Chromium
  launcher points at a missing binary and workspace dependencies aren't
  installed. Draft until the real suite runs. Do not weaken the census to
  silence a genuine conservation failure.
- No speed measurement claimed. A2's cap/destination healing is still #163;
  A3 reconstruction, longer soak and broader materials are follow-ups, not
  implemented by this test-only branch.
