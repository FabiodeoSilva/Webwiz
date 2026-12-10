// The protocol's data types. They are inferred from the Zod schemas, so the two
// can't drift, and re-exported here type-only: type imports are erased at
// compile time, so they bring no Zod into a bundle.
export type { Anchor, BlockRef, Pos } from "./schemas/positions.js";
export type { ObjectId, Rest } from "./schemas/rest.js";
export type { ActiveGame, Item, PageRef, PropSnapshot, SavedSource } from "./schemas/saved.js";
export type { Consent, Inventory, Push, Req } from "./schemas/messages.js";
export type { MetricSample } from "./schemas/metrics.js";
export type { GhostEvent, GhostRun } from "./schemas/ghost.js";
export type { ScrubbedReport } from "./schemas/crash.js";
export type {
  Carry,
  Correct,
  GrabGranted,
  GrabRequest,
  Heal,
  PlayerId,
  Settle,
  Throw,
} from "./schemas/room.js";
