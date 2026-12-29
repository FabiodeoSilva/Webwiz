import { describe, expect, it } from "vitest";
import { createReadings, decodeTries, encodeTries, type Readings } from "../lib/lab-readings";
import { suggest } from "../lib/lab-verdict";

const R = (over: Partial<Readings>): Readings => ({ ...createReadings().value(), ...over });
// What the settings say, px and px/s: run 404, sprint 584, a jump 120 px high, with the air jump 240.
const want = { walk: 306, run: 404, ramp: 0.4, sprint: 584, jump: 120, jump2: 240, hingeLimit: (170 * Math.PI) / 180 };
const T = (over: Partial<Readings["tries"]>): Readings["tries"] => ({ jump: [], airJump: [], wallKick: [], hang: [], fall: [], drop: [], ...over });

describe("the lab's suggested verdicts (part 3)", () => {
  it("a jump: the try closest to what the settings say, within 5%", () => {
    expect(suggest({ kind: "near", reading: "jump", expect: "jump" }, R({ jump: 117, tries: T({ jump: [117] }) }), want))
      .toMatchObject({ verdict: "y", expected: 120, measured: 117 });
    // Part 4: a single jump and an air jump are read apart, each against its own rise.
    const both = R({ jump: 119, airJump: 238, tries: T({ jump: [119], airJump: [238] }) });
    expect(suggest({ kind: "near", reading: "jump", expect: "jump" }, both, want)).toMatchObject({ verdict: "y", measured: 119 });
    expect(suggest({ kind: "near", reading: "airJump", expect: "jump2" }, both, want)).toMatchObject({ verdict: "y", measured: 238 });
    // 10% short: a fail, with how far off.
    const short = suggest({ kind: "near", reading: "jump", expect: "jump" }, R({ jump: 108, tries: T({ jump: [108] }) }), want);
    expect(short).toMatchObject({ verdict: "n", expected: 120, measured: 108 });
    expect(short.delta).toBeCloseTo(-0.1, 5);
    // Nothing measured: nothing to suggest.
    expect(suggest({ kind: "near", reading: "jump", expect: "jump" }, R({}), want).verdict).toBeNull();
  });

  it("a top speed: against the run, unless he sprinted (then it can't tell)", () => {
    expect(suggest({ kind: "near", reading: "topSpeed", expect: "run", unless: "sprint" }, R({ topSpeed: 400 }), want)).toMatchObject({ verdict: "y" });
    expect(suggest({ kind: "near", reading: "topSpeed", expect: "run", unless: "sprint" }, R({ topSpeed: 340 }), want)).toMatchObject({ verdict: "n" });
    expect(suggest({ kind: "near", reading: "topSpeed", expect: "run", unless: "sprint" }, R({ topSpeed: 580 }), want).verdict).toBeNull();
    expect(suggest({ kind: "near", reading: "topSpeed", expect: "sprint" }, R({ topSpeed: 580 }), want)).toMatchObject({ verdict: "y" });
  });

  it("counts that must stay at zero, floors, and something that must happen", () => {
    expect(suggest({ kind: "zero", reading: "freed" }, R({ freed: 0, fpsLow: 60 }), want).verdict).toBe("y");
    expect(suggest({ kind: "zero", reading: "freed" }, R({ freed: 2 }), want).verdict).toBe("n");
    expect(suggest({ kind: "zero", reading: "freed" }, R({}), want).verdict).toBeNull(); // never sampled
    expect(suggest({ kind: "zero", reading: "landingFreed" }, R({ landingFreed: null }), want).verdict).toBeNull(); // no landing yet
    expect(suggest({ kind: "zero", reading: "landingFreed" }, R({ landingFreed: 0 }), want).verdict).toBe("y");
    expect(suggest({ kind: "atLeast", reading: "fpsLow", value: 50 }, R({ fpsLow: 48 }), want).verdict).toBe("n");
    expect(suggest({ kind: "atLeast", reading: "fpsLow", value: 50 }, R({ fpsLow: 55 }), want).verdict).toBe("y");
    expect(suggest({ kind: "atLeast", reading: "unhooked", value: 1 }, R({ unhooked: 0 }), want).verdict).toBeNull(); // not yet
    expect(suggest({ kind: "atLeast", reading: "unhooked", value: 1 }, R({ unhooked: 1 }), want).verdict).toBe("y");
  });

  it("scripts: Latin breaks into single letters; Arabic and Japanese leave whole", () => {
    const sc = (latin: [number, number | null], arabic: [number, number | null], cjk: [number, number | null]) =>
      R({ scripts: { latin: { n: latin[0], min: latin[1] }, arabic: { n: arabic[0], min: arabic[1] }, cjk: { n: cjk[0], min: cjk[1] } } });
    expect(suggest({ kind: "letters" }, sc([4, 1], [0, null], [0, null]), want).verdict).toBe("y");
    expect(suggest({ kind: "letters" }, sc([2, 5], [0, null], [0, null]), want).verdict).toBe("n");
    expect(suggest({ kind: "letters" }, sc([0, null], [0, null], [0, null]), want).verdict).toBeNull();
    // Part 4: pieces against the words before the kick (one Arabic word, one Japanese).
    const words = { arabic: 1, cjk: 1 };
    expect(suggest({ kind: "whole" }, { ...sc([0, null], [1, 7], [1, 3]), words }, want).verdict).toBe("y");
    expect(suggest({ kind: "whole" }, { ...sc([0, null], [1, 7], [2, 2]), words }, want).verdict).toBe("n"); // 日本 and 語: two pieces of one word
    expect(suggest({ kind: "whole" }, { ...sc([0, null], [1, 5], [0, null]), words }, want).verdict).toBeNull(); // Japanese not kicked yet
  });
});

describe("the last five tries", () => {
  it("keeps the last five of each, and they ride in the URL", () => {
    const r = createReadings();
    let t = 0;
    const jump = (rise: number) => {
      r.push({ t: (t += 0.1), jay: { x: 0, y: 600, onGround: true }, props: [], freed: 0, refused: 0, fps: 60 });
      r.push({ t: (t += 0.1), jay: { x: 0, y: 600 - rise, onGround: false }, props: [], freed: 0, refused: 0, fps: 60 });
      r.push({ t: (t += 0.1), jay: { x: 0, y: 600, onGround: true }, props: [], freed: 0, refused: 0, fps: 60 });
    };
    for (const rise of [10, 20, 30, 40, 50, 60]) jump(rise);
    expect(r.value().tries.jump).toEqual([20, 30, 40, 50, 60]);
    const back = decodeTries(encodeTries(new Map([["moves", r.value()]])));
    expect(back.get("moves")?.jump).toEqual([20, 30, 40, 50, 60]);
    expect(decodeTries("moves.jump:x~2;;zz")).toEqual(new Map());
  });

  it("traces the last jump every 0.1 s, and the trace rides in the URL", () => {
    const r = createReadings();
    const at = (t: number, y: number, onGround: boolean) => r.push({ t, jay: { x: 0, y, onGround }, props: [], freed: 0, refused: 0, fps: 60 });
    at(0, 600, true);
    for (let i = 1; i <= 30; i++) at(i / 60, 600 - 60 * Math.sin((Math.PI * i) / 30), i === 30); // half a second up and down
    const trace = r.value().jumpTrace;
    expect(trace[0]).toBe(0);
    expect(trace.length).toBeGreaterThanOrEqual(6);
    expect(trace.length).toBeLessThanOrEqual(8);
    expect(Math.max(...trace)).toBeGreaterThan(55);
    expect(trace.at(-1)).toBeCloseTo(0, 5);
    expect(decodeTries(encodeTries(new Map([["moves", r.value()]]))).get("moves")?.trace).toEqual(trace.map((n) => Math.round(n)));
  });
});

describe("what a jump should rise, as the game steps it", () => {
  it("is the sum of its steps, a little under v²/2g", async () => {
    const { riseOf } = await import("../lib/lab-chambers");
    // Step it the way the sim does: gravity first, then the move, until he stops rising.
    const step = (v: number, g: number, dt = 1 / 60) => { let vy = -v, y = 0, top = 0; for (let i = 0; i < 10_000 && vy < 0; i++) { vy += g * dt; if (vy < 0) y += vy * dt; top = Math.min(top, y); } return -top; };
    for (const [v, g] of [[600, 1800], [700, 2000], [400, 900], [1000, 3000]] as const) {
      expect(riseOf(v, g)).toBeCloseTo(step(v, g), 6);
      expect(riseOf(v, g)).toBeLessThan((v * v) / (2 * g));
      expect((v * v) / (2 * g) - riseOf(v, g)).toBeCloseTo(v / 120, -1); // about v·dt/2
    }
  });
});
