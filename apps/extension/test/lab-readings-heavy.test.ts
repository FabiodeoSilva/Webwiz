// The Heavy E room (ADR-029 point 10; architect, 12-30, ruling 2): carrying slows him to his
// floors; a heavy throw breaks page words that a light one at the same energy doesn't; putting
// it down breaks nothing. The readings behind its checks.
import { describe, expect, it } from "vitest";
import { createReadings, decodeReadings, decodeTargets, encodeReadings, encodeTargets, type Sample } from "../lib/lab-readings";
import { suggest } from "../lib/lab-verdict";
import { DEFAULT_JAY_MATTER } from "@webwiz/content";
import { carryFactors } from "@webwiz/sim";

const at = (t: number, x: number, extra: Partial<Sample> = {}): Sample =>
  ({ t, jay: { x, y: 600, w: 24, h: 44, onGround: true }, props: [], freed: 0, refused: 0, fps: 60, ...extra });
const want = { walk: 306, run: 404, ramp: 0.4, sprint: 584, jump: 120, jump2: 240, hingeLimit: 3 };
const HEAVY = { label: "labTarget_rock", names: ["rock"] };
const LIGHT = { label: "labTarget_pebble", names: ["pebble"] };

describe("carrying (Heavy E)", () => {
  it("control: walking with nothing in hand reads no carry", () => {
    const r = createReadings();
    for (let i = 0; i <= 10; i++) r.push(at(i * 0.1, i * 40));
    expect(r.value()).toMatchObject({ carrySpeed: 0, carryKg: null });
    expect(r.value().topSpeed).toBeCloseTo(400, 0);
  });
  it("his top speed and the carried mass while he carries, apart from his speed with nothing in hand", () => {
    const r = createReadings();
    for (let i = 0; i <= 10; i++) r.push(at(i * 0.1, i * 40));
    for (let i = 0; i <= 10; i++) r.push(at(1.5 + i * 0.1, 400 + i * 24, { props: [{ obj: "rock", x: 400 + i * 24, y: 560, carried: true, mass: 90 }] }));
    const v = r.value();
    expect(v.carryKg).toBe(90);
    expect(v.carrySpeed).toBeCloseTo(240, 0);
    expect(v.topSpeed).toBeCloseTo(400, 0);
  });
  it("his speed in the first moment of a carry is still his own run's: not the carry's", () => {
    const r = createReadings();
    const rock = [{ obj: "rock", x: 0, y: 0, carried: true, mass: 90 }];
    for (let i = 0; i <= 10; i++) r.push(at(i * 0.1, i * 40));
    // He grabs at full run and stops dead: the window still holds his run.
    r.push(at(1.05, 402, { props: rock }));
    r.push(at(1.1, 402, { props: rock }));
    for (let i = 0; i <= 6; i++) r.push(at(1.2 + i * 0.1, 402, { props: rock }));
    expect(r.value().carrySpeed).toBeLessThan(20);
  });
  it("the carry check: his carried speed against his own, by the factor the mass gives", () => {
    const r = createReadings();
    for (let i = 0; i <= 10; i++) r.push(at(i * 0.1, i * 40));
    const f = carryFactors(90, DEFAULT_JAY_MATTER).run;
    for (let i = 0; i <= 10; i++) r.push(at(1.5 + i * 0.1, 400 + i * 40 * f, { props: [{ obj: "rock", x: 0, y: 0, carried: true, mass: 90 }] }));
    expect(suggest({ kind: "carry", reading: "carrySpeed" }, r.value(), want)).toMatchObject({ verdict: "y" });
    const fast = createReadings();
    for (let i = 0; i <= 10; i++) fast.push(at(i * 0.1, i * 40));
    for (let i = 0; i <= 10; i++) fast.push(at(1.5 + i * 0.1, 400 + i * 40, { props: [{ obj: "rock", x: 0, y: 0, carried: true, mass: 90 }] }));
    expect(suggest({ kind: "carry", reading: "carrySpeed" }, fast.value(), want)).toMatchObject({ verdict: "n" });
  });
  it("a jump taken while carrying is the carried jump, apart from his own", () => {
    const r = createReadings();
    const hop = (t0: number, rise: number, carried: boolean) => {
      const props = carried ? [{ obj: "rock", x: 0, y: 0, carried: true, mass: 90 }] : [];
      r.push(at(t0, 0, { props }));
      r.push({ ...at(t0 + 0.1, 0, { props }), jay: { x: 0, y: 600 - rise, w: 24, h: 44, onGround: false } });
      r.push(at(t0 + 0.4, 0, { props }));
    };
    hop(0, 120, false);
    hop(1, 90, true);
    expect(r.value()).toMatchObject({ jump: 120, carryJump: 90 });
  });
});

describe("throwing and putting down (Heavy E)", () => {
  const room = () => createReadings({ boxes: { rock: { x: 0, y: 500, w: 100, h: 100 }, pebble: { x: 200, y: 560, w: 20, h: 20 } } });
  it("words freed after a throw are that prop's; a put-down is a drop, not a throw", () => {
    const r = room();
    r.push(at(0, 0, { props: [{ obj: "rock", x: 50, y: 550, carried: true }] }));
    r.push(at(0.1, 0, { props: [{ obj: "rock", x: 80, y: 540, thrown: true }] }));
    r.push(at(0.6, 0, { freed: 4, props: [{ obj: "rock", x: 400, y: 600 }] }));
    r.push(at(0.7, 0, { freed: 4, props: [{ obj: "pebble", x: 210, y: 570, carried: true }] }));
    r.push(at(0.8, 0, { freed: 4, props: [{ obj: "pebble", x: 240, y: 560, thrown: true }] }));
    r.push(at(1.3, 0, { freed: 4, props: [{ obj: "pebble", x: 500, y: 600 }] }));
    const v = r.value();
    expect(v.targets["rock"]!.hitFreed).toBe(4);
    expect(v.targets["pebble"]!.hitFreed).toBe(0);
    expect(v.dropFreed).toBeNull(); // nothing was put down
    expect(suggest({ kind: "more", of: HEAVY, than: LIGHT }, v, want)).toMatchObject({ verdict: "y", measured: 4, expected: 0 });
  });
  it("the throw check needs both throws, and fails when the light one broke as much", () => {
    const r = room();
    r.push(at(0, 0, { props: [{ obj: "rock", x: 50, y: 550, carried: true }] }));
    r.push(at(0.1, 0, { props: [{ obj: "rock", x: 80, y: 540, thrown: true }] }));
    r.push(at(0.6, 0, { freed: 2, props: [{ obj: "rock", x: 400, y: 600 }] }));
    expect(suggest({ kind: "more", of: HEAVY, than: LIGHT }, r.value(), want).verdict).toBeNull();
    r.push(at(3, 0, { freed: 2, props: [{ obj: "pebble", x: 210, y: 570, carried: true }] }));
    r.push(at(3.1, 0, { freed: 2, props: [{ obj: "pebble", x: 240, y: 560, thrown: true }] }));
    r.push(at(3.6, 0, { freed: 4, props: [{ obj: "pebble", x: 500, y: 600 }] }));
    expect(suggest({ kind: "more", of: HEAVY, than: LIGHT }, r.value(), want)).toMatchObject({ verdict: "n", measured: 2, expected: 2 });
  });
  it("the new readings ride in the URL, and an older URL still reads", () => {
    const r = room();
    r.push(at(0, 0, { props: [{ obj: "rock", x: 50, y: 550, carried: true, mass: 88 }] }));
    r.push(at(0.1, 0, { props: [{ obj: "rock", x: 80, y: 540, thrown: true }] }));
    r.push(at(0.6, 0, { freed: 3, props: [{ obj: "rock", x: 400, y: 600 }] }));
    const all = new Map([["heavy", r.value()]]);
    expect(decodeReadings(encodeReadings(all)).get("heavy")).toMatchObject({ carryKg: 88 });
    expect(decodeTargets(encodeTargets(all)).get("heavy")!["rock"]).toMatchObject({ hitFreed: 3 });
    const older = encodeReadings(all).split("_").slice(0, -7).join("_"); // a URL with the push readings: no carry fields
    expect(decodeReadings(older).get("heavy")).toMatchObject({ carryKg: null, carrySpeed: 0 });
    const heavy = encodeReadings(all).split("_").slice(0, -4).join("_"); // a Heavy E URL: no hanging fields
    expect(decodeReadings(heavy).get("heavy")).toMatchObject({ carryKg: 88, hangPivot: null });
    const part4 = encodeReadings(all).split("_").slice(0, -9).join("_"); // a part-4 URL: no push or carry fields
    expect(decodeReadings(part4).get("heavy")).toMatchObject({ carryKg: null, pushSpeed: null });
    expect(decodeTargets("heavy.rock:5~6~1~1~~").get("heavy")!["rock"]).toMatchObject({ moved: 5, hitFreed: null });
  });
});
