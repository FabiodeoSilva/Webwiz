// The grab cue's instruments (cue step 1): what the lab's Cue room measures.
import { describe, expect, it } from "vitest";
import { createReadings, decodeReadings, encodeReadings, type Sample } from "../lib/lab-readings";

type Prop = Sample["props"][number];
const at = (t: number, x: number, key: string | null, extra: Partial<Sample> = {}, cue = { ms: t * 2, draws: Math.round(t * 60) }): Sample =>
  ({ t, jay: { x, y: 600, onGround: true }, props: [], freed: 0, refused: 0, fps: 60, cue: { key, ...cue }, ...extra });
const prop = (obj: string, carried: boolean, speed = 0): Prop => ({ obj, x: 0, y: 0, carried, speed });

describe("the lab's cue instruments", () => {
  it("counts the cue's moves while he walks, per second walked, and its share of the time and cost per draw", () => {
    const r = createReadings();
    // Two seconds walking at 200 px/s: the target changes every half second (4 moves, the first isn't one).
    for (let i = 0; i <= 120; i++) r.push(at(i / 60, (i * 200) / 60, `w${Math.floor(i / 30)}`));
    // Standing still, a second: it changes 3 times, which aren't counted (he isn't walking).
    for (let i = 1; i <= 60; i++) r.push(at(2 + i / 60, 400, i < 30 ? null : `s${Math.floor(i / 10)}`));
    const v = r.value();
    expect(v.cueSwitches).toBe(4);
    expect(v.walkS).toBeGreaterThan(1.8);
    expect(v.cueSwitchRate).toBeCloseTo(4 / v.walkS, 5);
    expect(v.cueShare).toBeGreaterThan(80);
    expect(v.cueShare).toBeLessThan(95); // half a second of the three without a target
    expect(v.cueMs).toBeCloseTo(2 / 60, 3);
  });
  it("counts a grab put down or followed by another within 2 s as wrong, and a throw or a long hold as right", () => {
    const r = createReadings();
    let t = 0;
    const step = (props: Prop[], n = 1) => { for (let i = 0; i < n; i++) { t += 1 / 60; r.push(at(t, 0, "k", { props })); } };
    step([prop("a", false)], 10);
    step([prop("a", true)], 30); // grab a: put down after half a second (wrong)
    step([prop("a", false)], 10);
    step([prop("b", true)], 180); // grab b: held 3 s (right)
    step([prop("b", false, 600), prop("c", false)], 10); // thrown
    step([prop("c", true)], 30); // grab c, then d at once: c was wrong
    step([prop("c", false), prop("d", true)], 200); // d held
    const v = r.value();
    expect(v.grabs).toBe(4);
    expect(v.wrongGrabs).toBe(2);
    expect(v.firstTry).toBe(50);
  });
  it("carries its readings in the URL, and an older URL without them still reads", () => {
    const r = createReadings();
    for (let i = 0; i <= 120; i++) r.push(at(i / 60, (i * 200) / 60, `w${Math.floor(i / 30)}`));
    const text = encodeReadings(new Map([["cue", r.value()]]));
    const back = decodeReadings(text).get("cue")!;
    expect(back.cueSwitches).toBe(4);
    expect(back.cueSwitchRate).toBeCloseTo(r.value().cueSwitchRate!, 2);
    const older = text.split(":")[1]!.split("_").slice(0, 47).join("_");
    const old = decodeReadings(`cue:${older}`).get("cue")!;
    expect(old.cueSwitches).toBe(0);
    expect(old.cueSwitchRate).toBeNull();
  });
});
