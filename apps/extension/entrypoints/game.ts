import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";
import { startGame } from "../lib/game";

// The game, injected on demand by the service worker (ADR-005).
export default defineUnlistedScript(() => {
  startGame();
});
