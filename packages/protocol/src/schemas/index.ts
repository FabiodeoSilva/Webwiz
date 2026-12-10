// @webwiz/protocol/schemas: the Zod schemas. Only the service worker imports this
// entry: it validates every message (extension doc, Section 4.3). The game uses
// the hand-written guards from the default entry, so Zod never ships in game.js
// (CLAUDE.md rule 7).
export * from "./crash.js";
export * from "./ghost.js";
export * from "./messages.js";
export * from "./metrics.js";
export * from "./positions.js";
export * from "./rest.js";
export * from "./room.js";
export * from "./saved.js";
