import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BlockRefSchema,
  PosSchema,
} from "../src/schemas/index.js";

// CLAUDE.md rule 7: no eval. Zod 4 compiles object parsers with `new Function`
// unless it runs jitless; protocol must switch that off before any parse.
describe("schemas never generate code", () => {
  const realFunction = globalThis.Function;

  afterEach(() => {
    globalThis.Function = realFunction;
  });

  it("parses without touching the Function constructor", () => {
    const trap = vi.fn(() => {
      throw new Error("Function constructor called");
    });
    globalThis.Function = trap as unknown as FunctionConstructor;

    const block = { fp: 1, occ: 0, sec: 2, ord: 0, quote: "abc" };
    // Parse several times: Zod only compiles after a schema is reused.
    for (let i = 0; i < 5; i++) {
      expect(BlockRefSchema.parse(block)).toEqual(block);
      expect(
        PosSchema.parse({ mode: "ground", at: { kind: "text", block, offset: 1 }, facing: 1 }).mode,
      ).toBe("ground");
    }
    expect(trap).not.toHaveBeenCalled();
  });
});
