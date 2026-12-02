// Message constants and shapes between the game and the service worker
// (extension doc, Section 8). The Zod schemas, which the service worker uses to
// validate every message, are in schemas/messages.ts.

export const MESSAGES_VERSION = 1;

export const RES_ERRORS = ["stale", "invalid", "locked", "internal"] as const;
export type ResError = (typeof RES_ERRORS)[number];

/** A reply: `{ ok: true, data }` or `{ ok: false, error }`. */
export type Res<T> = { ok: true; data: T } | { ok: false; error: ResError };
