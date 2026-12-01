import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

// The game, injected on demand by the service worker (ADR-005). Skeleton slice 1
// adds the idempotency check, page identity, the document layer and dismiss.
export default defineUnlistedScript(() => {});
