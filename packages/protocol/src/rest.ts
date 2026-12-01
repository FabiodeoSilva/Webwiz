// ADR-002: where a moved object comes to rest.
import { AnchorSchema, BlockRefSchema } from "./positions.js";
import { z } from "./zod.js";

/**
 * Identifies a shared object (a prop) in a room. Opaque: minted by whoever
 * mints objects (the local authority now, the room server later), never derived
 * from page text, so IDs can go into command logs and crash reports safely.
 */
export const ObjectIdSchema = z.string().regex(/^[A-Za-z0-9:_-]{1,64}$/);
export type ObjectId = z.infer<typeof ObjectIdSchema>;

const em = z.number();

export const RestSchema = z.union([
  /** Resting on text or an element. */
  z.strictObject({ on: AnchorSchema }),
  /** On another moved object, offset in content em: piles stay intact in every layout. */
  z.strictObject({ onObject: ObjectIdSchema, dx: em, dy: em }),
  /** Empty space beside a block; narrow screens dock it against the text column. */
  z.strictObject({ margin: z.enum(["left", "right"]), near: BlockRefSchema, dy: em }),
]);
export type Rest = z.infer<typeof RestSchema>;
