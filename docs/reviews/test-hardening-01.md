# Test hardening 01 — independent checks and real host/tab isolation

Base: `2310c664` (A1). Standalone test-only work, no production changes, no merge.

## Changes

- Tunneling: initialize the oracle before stepping. Test sampled downward center crossings with rotated, finite-line geometry; carry approach eligibility through partial penetration, distinguish legal edge exits, and require contact for landing. Explicitly report the step-limit timeout and attach the scanned level and measurement when either existing assertion fails. The existing speed, sizes, seeds, step count, throw population and >75% wide-landing gate are unchanged. Cache row and clearance queries by line; this removes redundant immutable lookups, not trials.
- Restore: compare all adopted rules, not just rule one; also compare highlight registry metadata, opacity and pointer events. The live-host E2E test exercises an actual text grab, site-owned CSSOM/range/form mutations, and exact object survival after dismiss.
- Tab targeting: reject ambiguous URL matches instead of silently selecting the first; support tab IDs throughout the shared hook. The same-URL handoff regression runs in both PR latency projects.
- PR gate selection (ADR-022): retain all lanes, thresholds and commands. The previous regex omitted shared build, fixture, scanner, tuning and harness dependencies. The replacement fails closed for shared or unfamiliar paths and only makes narrow test-specific exceptions. Git emits NUL-delimited names and disables rename collapsing, so a move out of a dependency cannot hide its old path.

## Verification and open issues

- 27 pure oracle and change-selector cases passed with a local Node assertion harness using the same test bodies, including planted first-step misses, partial penetration, airborne false landings and unknown dependencies. This is not a Vitest or full extension run.
- Full `pnpm verify`, Playwright and heavy-gate run still required, including both latency variants and the three longest-page tunneling measurements. Keep PR draft until validated; do not relax the thresholds when the corrected oracle discovers a failure.
- Sampled crossings do not prove continuous collision detection for every corner or every substep. Wide-row contact ratio may be lower with the more honest oracle. Measure incremental runtime using the same fixtures and hardware; no benchmark claim yet.
- The after-frame race (#160), A2 healing/cap work (#163), per-source fracture conservation and A3 reconstruction, timing-lane redesign, longer soak, visual baselines and nightly freshness remain separate work. Do not change those branches from this PR.
