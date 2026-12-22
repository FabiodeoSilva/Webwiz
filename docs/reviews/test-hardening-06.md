# Test hardening 06 — delayed grab publication

Base: `2310c6643f64377631711da2c2f49d1b73e74e67`. Independent draft; no merge or owner playtest assumed.

## Findings

* A grab starts from a normalized anchor and returns asynchronously. A site can replace text nodes, edit the content, change a link destination or switch an image while that reply is outstanding. Re-resolving an old interval at confirmation could hide a different source or call Range methods on obsolete offsets.
* The record of a ghost grab was made before the hole was successfully opened. A refused lift could therefore appear in an echo even though nothing was lifted.
* A failed lift called heal while the room object was held. ADR-002 rejects that transition, leaving a displaced authority entry. A successful reply to a prop already reconciled away also returned without resolving the grant.

## Change

Hold a request-time witness (exact DOM node identities, ranges and text; resource or link identity where relevant). Check it again before publication, including the article's content epoch. The existing content observer invalidates new page lifts while its reading is being replaced. A layout-only change is not a content change: the hole is measured where the same source is now; the saved snapshot still depicts the original acquisition. The exact range is handed to the existing hole API rather than resolving the normalized offset again. Fail closed if the hole sheet was dropped or a fresh page prop cannot obtain a body slot.

For canceled local grants, release the interval and settle then heal through the existing room API, awaiting settle confirmation before heal. Do not heal after a stale settle response. A previously saved item arriving from another page is preserved as an item without a local home if that home became invalid. Publish ghost and Store effects only once the lift is committed. No schema, anchors, normalization version, page-action permissions, or architecture gates changed.

This is conservative: any content mutation in the article cancels a pending local lift, even if unrelated. Retrying after the new reading is available is preferable to incorrectly removing page content. No additional always-on observers. The rollback is scoped to the local room: distributed cancellation in a future multiplayer room must be atomic or fenced; this is not a new remote protocol. Throw, stow, transport failure and already-published object reconciliation deserve separate audits.

## Coverage

- Three authority tests: heal-while-held regression; stale settle leaves a newer owner intact; wait for settle before heal.
- Six source cases in happy-dom: layout-only, equivalent replacement, same-node edit or shortened text, moved source, whole-element descendant identity, image/link signature changes.
- Strengthen the existing reconciliation test with the real authority's final snapshot.
- Three browser cases in latency.spec.ts (also selected in the latency build): identical replacement refuses and retries; layout-only change still commits; dismiss after the real grant but before publication restores the page and Store. A one-shot e2e-only reply barrier removes reliance on wall-clock races.

## Verification

Actual LocalRoomAuthority and rollback helper executed as isolated Node tests (same assertions with a small node:test compatibility shim): 3 passed. All ten TypeScript files transformed syntactically with Node 24. Full Vitest, Playwright, typecheck, bundle/frame/restore gates and the 250 ms suite were not executed here: the direct repository clone is blocked by certificate verification, dependencies and the Chromium binary are unavailable. CI must remain the acceptance gate; do not merge this draft until its real checks pass.
