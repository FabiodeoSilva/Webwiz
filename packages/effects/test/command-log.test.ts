import { describe, expect, it } from "vitest";
import { createCommandLog } from "../src/index.js";

describe("command log (Section 5.6)", () => {
  it("keeps commands oldest first", () => {
    const log = createCommandLog(4);
    log.push(0, { t: "move", x: 1 });
    log.push(3, { t: "jump", down: true });
    expect(log.entries()).toEqual([
      { f: 0, c: { t: "move", x: 1 } },
      { f: 3, c: { t: "jump", down: true } },
    ]);
  });

  it("drops the oldest once full", () => {
    const log = createCommandLog(3);
    for (let f = 0; f < 7; f++) log.push(f, { t: "move", x: 0 });
    expect(log.entries().map((e) => e.f)).toEqual([4, 5, 6]);
  });
});
