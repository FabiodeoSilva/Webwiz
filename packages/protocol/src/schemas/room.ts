// Room messages for moving shared objects (ADR-002). In Season 0 they go to the
// in-page LocalRoomAuthority; later a room server answers the same messages.
// "ownership#" in the ADR is `ownership` here.

import { AnchorSchema, PosSchema } from "./positions.js";
import { ObjectIdSchema, RestSchema } from "./rest.js";
import { token } from "./strings.js";
import { z } from "./zod.js";

/** A player in a room: "local" in single-player, bot IDs for bots. */
export const PlayerIdSchema = token();
export type PlayerId = z.infer<typeof PlayerIdSchema>;

const ownership = z.int().min(1).max(Number.MAX_SAFE_INTEGER);
const ms = z.number().min(0);
const em = z.number();

const KeyframeSchema = z.strictObject({ at: AnchorSchema, t: ms, kind: z.enum(["bounce", "hit"]) });

export const GrabRequestSchema = z.strictObject({ obj: ObjectIdSchema, t: ms });
export type GrabRequest = z.infer<typeof GrabRequestSchema>;

export const GrabGrantedSchema = z.strictObject({ obj: ObjectIdSchema, owner: PlayerIdSchema, ownership });
export type GrabGranted = z.infer<typeof GrabGrantedSchema>;

/** About 15 times a second while carried; always an air position. */
export const CarrySchema = z.strictObject({
  obj: ObjectIdSchema,
  ownership,
  pos: PosSchema.options[1],
});
export type Carry = z.infer<typeof CarrySchema>;

export const ThrowSchema = z.strictObject({
  obj: ObjectIdSchema,
  ownership,
  from: PosSchema,
  /** Launch velocity, content em/s. */
  launch: z.strictObject({ vx: em, vy: em }),
  /** Keyframe times are ms after launch. */
  keyframes: z.array(KeyframeSchema),
  /** Predicted landing: final if the owner disconnects. */
  rest: RestSchema,
  flightMs: ms,
});
export type Throw = z.infer<typeof ThrowSchema>;

export const CorrectSchema = z.strictObject({
  obj: ObjectIdSchema,
  ownership,
  keyframes: z.array(KeyframeSchema),
  rest: RestSchema,
});
export type Correct = z.infer<typeof CorrectSchema>;

/** The owner's authoritative final resting spot. */
export const SettleSchema = z.strictObject({ obj: ObjectIdSchema, ownership, rest: RestSchema });
export type Settle = z.infer<typeof SettleSchema>;

export const HealSchema = z.strictObject({ obj: ObjectIdSchema });
export type Heal = z.infer<typeof HealSchema>;
