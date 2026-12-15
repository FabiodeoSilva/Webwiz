import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";
import { startGame } from "../lib/game";

// The game, injected on demand by the service worker (ADR-005).
// Its result is executeScript's: the worker withdraws a summon whose game declined (H1b).
export default defineUnlistedScript(() => startGame());
