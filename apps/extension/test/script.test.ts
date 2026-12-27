import { describe, expect, it } from "vitest";
import { scriptOf } from "../lib/script";

describe("the writing a text is in", () => {
  it("reads it from the first letter that has one", () => {
    expect(scriptOf("TYPES")).toBe("latin");
    expect(scriptOf("«café»")).toBe("latin");
    expect(scriptOf("مكتبة")).toBe("arabic");
    expect(scriptOf("図書館")).toBe("cjk");
    expect(scriptOf("ひらがな")).toBe("cjk");
    expect(scriptOf("カタカナ")).toBe("cjk");
    expect(scriptOf("— 42 —")).toBe("other");
    expect(scriptOf("")).toBe("other");
  });
});
