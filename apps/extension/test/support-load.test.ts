import { describe, expect, it } from "vitest";
import type { PieceBreak } from "@webwiz/sim";
import { createSupportLoad } from "../lib/support-load";

const broke = (id: number): PieceBreak => ({ kind: "page", piece: { id, x: 0, y: 0, w: 20, h: 10, angle: 0, vx: 0, vy: 800, spin: 0, sleeping: false } });

describe("support load handoff", () => {
  it("requires both the matching solver event and a source commit; outcome consumed once", () => {
    const load = createSupportLoad();
    load.arm(10);
    load.resolve(10, true); // even a premature positive source result is not enough
    expect(load.take()).toBeNull();
    load.solved([broke(10)]);
    expect(load.take()).toBeNull();
    load.resolve(11, true); // unrelated cascade
    expect(load.take()).toBeNull();
    load.resolve(10, true);
    expect(load.take()).toEqual({ id: 10, committed: true });
    expect(load.take()).toBeNull();
  });

  it("a neighbor failure or another body's break does not count as the contacted source", () => {
    const load = createSupportLoad();
    load.arm(10);
    load.solved([{ kind: "neighbour", a: 10, b: 11 }, broke(11)]);
    load.resolve(10, true);
    expect(load.take()).toEqual({ id: 10, committed: false });
  });

  it("a mask, claim or capacity rejection cannot continue the fall", () => {
    const load = createSupportLoad();
    load.arm(10); load.solved([broke(10)]); load.resolve(10, false);
    expect(load.take()).toEqual({ id: 10, committed: false });
  });

  it("reset invalidates unresolved loads and stray results", () => {
    const load = createSupportLoad();
    load.arm(10); load.solved([broke(10)]); load.clear(); load.resolve(10, true);
    expect(load.take()).toBeNull();
    load.arm(null);
    expect(load.take()).toBeNull();
  });
});
