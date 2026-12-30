// The ghost recorder (S12): 10 Hz positions, room messages, the 64 KB cap.
import { ghostBytes, ghostPositions, isGhostRun, MAX_GHOST_BYTES, type BlockRef, type Pos } from "@webwiz/protocol";
import { describe, expect, it } from "vitest";
import { createGhostRecorder } from "../src/ghost.js";

const block = (fp: number): BlockRef => ({ fp, occ: 0, sec: 1, ord: fp, quote: `Block ${fp} quote text…` });
const at = (fp: number, offset: number) => ({ kind: "text" as const, block: block(fp), offset });
const on = (fp: number, offset: number): Pos => ({ mode: "ground", at: at(fp, offset), facing: 1 });
const flying = (fp: number, dx: number): Pos => ({ mode: "air", ref: { kind: "text", block: block(fp), offset: 0 }, dx, dy: -1, vx: 10, vy: -20 });
const page = { lang: "en", pageId: 30654, rev: 1250000000 };
const recorder = (maxBytes?: number) => createGhostRecorder({ page, widthPx: 1280, recordedAt: 1765000000000, ...(maxBytes ? { maxBytes } : {}) });

describe("the ghost recorder", () => {
  it("takes one position per 100 ms from the first, whatever the frame rate", () => {
    const r = recorder();
    expect(r.run()).toBeNull();
    r.position(1000, null); // no block yet: the run hasn't started
    expect(r.due(1016)).toBe(true);
    for (let t = 1016; t < 1316; t += 16.7) if (r.due(t)) r.position(t, on(1, Math.round(t - 1016)));
    const positions = ghostPositions(r.run()!);
    expect(positions.map((p) => (p.mode === "ground" ? p.at.kind === "text" && p.at.offset : -1))).toEqual([0, 100, 200]);
  });

  it("repeats the last position over a gap, so a frame's index stays its time", () => {
    const r = recorder();
    r.position(0, on(1, 5));
    r.position(350, null); // 450 ms later the wizard hung on nothing for a while
    r.position(400, flying(2, 3));
    const positions = ghostPositions(r.run()!);
    expect(positions).toHaveLength(5);
    expect(positions.slice(0, 4).every((p) => p.mode === "ground")).toBe(true);
    expect(positions[4]).toMatchObject({ mode: "air", dx: 3 });
    expect(r.run()!.blocks.map((b) => ("fp" in b ? b.fp : b.el))).toEqual([1, 2]);
  });

  it("holds the last observed position over missed ticks: a stall never backdates the next one (R5, the reviewer's GHOST_GAP)", () => {
    const r = recorder();
    r.position(0, on(1, 0));
    r.position(400, on(1, 40)); // the frames at 100, 200 and 300 ms were missed
    const offsets = ghostPositions(r.run()!).map((p) => (p.mode === "ground" && p.at.kind === "text" ? p.at.offset : -1));
    expect(offsets).toEqual([0, 0, 0, 0, 40]);
  });

  it("puts a recovered position only in the tick it was seen in, however long the stall", () => {
    const r = recorder();
    r.position(0, on(1, 0));
    r.position(1050, on(1, 9)); // ticks 1..10: only tick 10 (1000 ms) is at or before 1050
    const offsets = ghostPositions(r.run()!).map((p) => (p.mode === "ground" && p.at.kind === "text" ? p.at.offset : -1));
    expect(offsets).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 9]);
  });

  it("keeps room messages, timed from the start and sorted (a throw is known only when it lands)", () => {
    const r = recorder();
    r.event(10, { kind: "heal", heal: { obj: "l:p0" } }); // before the start: dropped
    r.position(100, on(1, 0));
    r.event(250, { kind: "grab", grab: { obj: "l:p1", owner: "local", ownership: 1 }, snapshot: { kind: "word", text: "toaster", role: "body", w: 3, h: 1 } });
    r.event(1900, { kind: "settle", settle: { obj: "l:p1", ownership: 1, rest: { on: at(1, 4) } } });
    r.event(900, {
      kind: "throw",
      throw: { obj: "l:p1", ownership: 1, from: on(1, 0), launch: { vx: 5, vy: -5 }, keyframes: [], rest: { on: at(1, 4) }, flightMs: 1000 },
    });
    const run = r.run()!;
    expect(run.events.map((e) => [e.kind, e.t])).toEqual([["grab", 150], ["throw", 800], ["settle", 1800]]);
    expect(isGhostRun(run)).toBe(true);
  });

  it("counts its size exactly as ghostBytes does, and stops at the cap with a valid run", () => {
    const r = recorder();
    let t = 0;
    for (let i = 0; !r.full; i++, t += 100) {
      r.position(t, i % 3 === 0 ? flying(Math.floor(i / 20), 2) : on(Math.floor(i / 20), i % 500));
      if (i % 97 === 0) expect(r.bytes()).toBe(ghostBytes(r.run()!));
    }
    expect(r.bytes()).toBe(ghostBytes(r.run()!));
    const run = r.run()!;
    expect(ghostBytes(run)).toBeLessThanOrEqual(MAX_GHOST_BYTES);
    expect(ghostBytes(run)).toBeGreaterThan(MAX_GHOST_BYTES - 200);
    expect(isGhostRun(run)).toBe(true);
    const frames = ghostPositions(run).length;
    r.position(t + 1000, on(1, 1));
    r.event(t + 1000, { kind: "heal", heal: { obj: "l:p1" } });
    expect(ghostPositions(r.run()!).length).toBe(frames); // full: nothing more
    expect(r.frames()).toBe(frames);
    expect(r.run()!.events).toEqual([]);
  });

  it("skips a position the wire can't carry rather than break the run", () => {
    const r = recorder();
    r.position(0, flying(1, 70)); // beyond the re-anchor limit: no start
    expect(r.run()).toBeNull();
    r.position(0, on(1, 1));
    r.position(100, flying(1, 70));
    expect(ghostPositions(r.run()!)).toHaveLength(2);
    expect(ghostPositions(r.run()!)[1]!.mode).toBe("ground");
  });
});
