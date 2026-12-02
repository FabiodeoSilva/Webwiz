import type { PageRef } from "@webwiz/protocol";
import type { LevelInput, PlatformDensity } from "@webwiz/sim";

// The running game registers itself under this key in the extension's isolated
// world (Section 2.3: injection is idempotent). Page scripts can't see it.
export const GAME_INSTANCE_KEY = "__webwizGame";

// Set in the same world when a game ends in this page (dismissed or crashed), and
// cleared when a game starts again. Navigation never sets it: a page hide isn't
// an ending. It lets the worker tell "dismissed" from "still loading" (ADR-016).
export const GAME_ENDED_KEY = "__webwizGameEnded";

export type GameStatus = {
  page: PageRef;
  wizard: { x: number; y: number };
  /** The layout scan's progress (Section 5.5). */
  scan: { density: PlatformDensity; scanned: number; total: number; maxStepMs: number };
};

export type GameInstance = {
  dismiss(): void;
  status(): GameStatus;
  /** The level as scanned so far (end-to-end tests, the level inspector). */
  level(): LevelInput;
  /** Switches the platform-density preset and rescans (the S1 tuning panel). */
  setDensity(density: PlatformDensity): void;
};
