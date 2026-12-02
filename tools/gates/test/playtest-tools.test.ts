import { describe, expect, it } from "vitest";
import { playtestToolSites } from "../playtest-tools.ts";

describe("playtest tools gate", () => {
  it("passes a build without the tools", () => {
    expect(playtestToolSites([["game.js", "const a = 1;"]])).toEqual([]);
  });
  it("fails a build that carries either tool", () => {
    expect(playtestToolSites([["game.js", 'x.className="ww-tuning"'], ["chunks/a.js", "ww-level-inspector"]])).toHaveLength(2);
  });
});
