import { describe, expect, expectTypeOf, it } from "vitest";
import {
  type Anchor,
  type BlockRef,
  type ObjectId,
  type Rest,
} from "../src/index.js";
import {
  ObjectIdSchema,
  RestSchema,
} from "../src/schemas/index.js";

const block: BlockRef = { fp: 7, occ: 0, sec: 9, ord: 1, quote: "Lead" };
const anchor: Anchor = { kind: "text", block, offset: 3 };

// ADR-002's Rest, copied from the doc.
type DocRest =
  | { on: Anchor }
  | { onObject: ObjectId; dx: number; dy: number }
  | { margin: "left" | "right"; near: BlockRef; dy: number };

describe("ObjectId", () => {
  it("is an opaque token of 1 to 64 letters, digits, ':', '_' or '-'", () => {
    for (const id of ["obj-1", "h:12:0", "a", "x".repeat(64), "Grab_7"]) {
      expect(ObjectIdSchema.safeParse(id).success).toBe(true);
    }
  });

  it("can't carry free text", () => {
    for (const id of ["", "x".repeat(65), "has space", "Toaster history!", "émoji🧙", "a/b"]) {
      expect(ObjectIdSchema.safeParse(id).success).toBe(false);
    }
  });
});

describe("Rest (ADR-002)", () => {
  it("matches the doc's type", () => {
    expectTypeOf<Rest>().toEqualTypeOf<DocRest>();
  });

  it.each([
    ["on an anchor", { on: anchor }],
    ["on another object", { onObject: "obj-2", dx: -0.5, dy: 1.25 }],
    ["in the left margin", { margin: "left", near: block, dy: 2 }],
    ["in the right margin", { margin: "right", near: block, dy: -3 }],
  ])("accepts resting %s", (_name, rest) => {
    expect(RestSchema.parse(rest)).toEqual(rest);
  });

  it.each([
    ["two shapes at once", { on: anchor, onObject: "obj-2", dx: 0, dy: 0 }],
    ["a bad object ID", { onObject: "not ok", dx: 0, dy: 0 }],
    ["a missing offset", { onObject: "obj-2", dx: 0 }],
    ["a third margin", { margin: "top", near: block, dy: 0 }],
    ["a non-finite offset", { margin: "left", near: block, dy: Number.POSITIVE_INFINITY }],
    ["nothing", {}],
  ])("rejects %s", (_name, rest) => {
    expect(RestSchema.safeParse(rest).success).toBe(false);
  });
});
