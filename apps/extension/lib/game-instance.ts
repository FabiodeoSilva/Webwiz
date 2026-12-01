import type { PageRef } from "@webwiz/protocol";

// The running game registers itself under this key in the extension's isolated
// world (Section 2.3: injection is idempotent). Page scripts can't see it.
export const GAME_INSTANCE_KEY = "__webwizGame";

export type GameStatus = { page: PageRef; wizard: { x: number; y: number } };

export type GameInstance = {
  dismiss(): void;
  status(): GameStatus;
};
