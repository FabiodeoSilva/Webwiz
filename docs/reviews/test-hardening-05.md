# Test hardening 05 — live geometry and reflow

Base: `2310c66`. Test-only; independent of other hardening branches. No gate, permission, normalization, runtime scan, camera, or production behavior changes.

## Gap

Static anchor matrices prove the adapter can resolve individual positions on different layouts. They do not prove that a *running* session keeps the same character, source ownership, collision surfaces, and page restoration when the browser and host change the geometry. Existing restore/layer-size/toggle/holes-sheet specs exercise useful parts separately. Image routing usually supplies tiny GIFs while markup preserves intrinsic geometry; the race where an un-sized image actually grows after summon was not directly exercised together with a held word.

## Added checks

- Three deterministic tests of the real `reanchor` and `step` implementation: 20 wide/narrow round trips at an exact line-wrap boundary with recycled platform IDs; an airborne jump whose position and velocity must not change on reflow; and a removed block that must clear contact/locks rather than inherit a new block's reused numeric ID.
- A synthetic Wikipedia page with monospace text and a deliberately un-sized image. A Playwright route explicitly releases a 280×216 image *after* the game is playing and a normal word is confirmed in hand. No external requests or arbitrary sleep for image arrival.
- A live integration scenario: delayed image, burst of viewport widths and font-size class change, then an unrelated host insertion. It checks actual scan completion and trigger counters, browser Range boxes vs scanned geometry, semantic ground location across layout-only changes, preserved object/item/ownership and exact original highlight range. For content renormalization, it checks progress and source identity, not preservation of the obsolete numeric block index.
- Collision oracle: the inserted host paragraph occupies the old hole coordinates and must now hold Jay; he must actually fall through the new hole to the lower line; ungrabbed neighboring text must still support him. This rejects both stale holes and whole-line removal.
- Native wheel detaches the camera without moving the wizard; H reattaches. Dismiss is checked against an independently loaded reference document with exactly the same host edits and final viewport, including scroll dimensions and computed-look/stylesheet restoration, not against the pre-mutation DOM.

The browser case uses normal e2e hooks only to position the character, make the initial confirmed grab, and disable unrelated combat. Reflow, hit geometry, collision and scrolling run normally. It is selected by the regular 0-ms project and the full 250-ms nightly project. It does not expand the PR latency-core regex or time-budget gate; one compact fixture/scenario avoids multiplying the existing layout matrix.

## Limitations and follow-up

- The browser case does not cover property or DOM changes that leave the root's dimensions unchanged (e.g. moving descendants by transforms or CSS rules). Source audit: the current main play loop observes root resize, image/font load, document-element class, and subtree child/text changes. It does not generally observe descendant attributes or computed-position-only changes. An open-web adapter needs an explicit bounded invalidation policy and a separate regression for this; avoid a blanket observer that would undermine ADR-019.
- Replacing or editing the *held word's own source* during an outstanding authority reply is a separate identity/transaction race. This scenario modifies an unrelated sibling and does not pretend to test that race. Define the safe lost-source policy and test it with a controllable reply barrier rather than trying to beat a 250-ms timer over browser RPC.
- No timing claim is made from the synthetic fixture. The observer/layout-forcing race in PR #160 is not fixed or evaluated by these functional checks.

## Verification status

Three real controller test cases passed after TypeScript syntax stripping and an isolated Node test/assertion shim. The updated TypeScript files syntax-parse. This is not native Vitest or a typecheck. Native suite, Playwright (both builds), full CI and measured test runtime remain pending: git checkout is blocked by TLS certificate validation, workspace dependencies are missing, and the local Chromium launcher has no executable at its target. Keep the PR draft until the targeted browser case and all verify gates pass.
