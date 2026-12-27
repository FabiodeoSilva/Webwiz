import { describe, expect, it } from "vitest";
import { archive, createReadings, decodeEarlier, decodeReadings, encodeEarlier, encodeReadings, type Earlier, type Sample } from "../lib/lab-readings";

const at = (t: number, x: number, y: number, onGround: boolean, extra: Partial<Sample> = {}): Sample =>
  ({ t, jay: { x, y, onGround }, props: [], freed: 0, refused: 0, fps: 60, ...extra });

describe("the lab's readings", () => {
  it("reads Jay's speed over a short window, and keeps the top speed on the ground", () => {
    const r = createReadings();
    // 200 px/s for a second, then 400 px/s for a second, all on the ground.
    for (let i = 0; i <= 60; i++) r.push(at(i / 60, i * 200 / 60, 600, true));
    expect(r.value().speed).toBeCloseTo(200, 0);
    for (let i = 1; i <= 60; i++) r.push(at(1 + i / 60, 200 + i * 400 / 60, 600, true));
    expect(r.value().speed).toBeCloseTo(400, 0);
    expect(r.value().topSpeed).toBeCloseTo(400, 0);
    // Standing still: the speed falls to 0, the top speed stays.
    for (let i = 1; i <= 30; i++) r.push(at(2 + i / 60, 600, 600, true));
    expect(r.value().speed).toBeCloseTo(0, 5);
    expect(r.value().topSpeed).toBeCloseTo(400, 0);
  });
  it("ignores a jump in place (a teleport) rather than reading it as speed", () => {
    const r = createReadings();
    r.push(at(0, 0, 600, true));
    r.push(at(1 / 60, 3000, 600, true));
    r.push(at(2 / 60, 3000, 600, true));
    expect(r.value().topSpeed).toBe(0);
  });
  it("reads a jump's rise from takeoff to its top, the fall from the top to the landing, and the landing speed", () => {
    const r = createReadings();
    r.push(at(0, 0, 600, true));
    // Up 118 px and down onto a step 40 px higher than the takeoff: rise 118, fall 78.
    const path = [600, 560, 520, 500, 488, 482, 490, 505, 522];
    path.forEach((y, i) => r.push(at((i + 1) / 60, 0, y, false)));
    r.push(at(10 / 60, 0, 560, true));
    const v = r.value();
    expect(v.jumps).toBe(1);
    expect(v.jump).toBe(118);
    expect(v.fall).toBe(78);
    // The last 38 px before the landing took a sixtieth of a second: 2280 px/s.
    expect(v.landing).toBeCloseTo(38 * 60, 0);
  });
  it("counts a walk off a ledge as a fall, not a jump", () => {
    const r = createReadings();
    r.push(at(0, 0, 300, true));
    for (let i = 1; i <= 10; i++) r.push(at(i / 60, i, 300 + i * i * 3, false));
    r.push(at(11 / 60, 11, 640, true));
    const v = r.value();
    expect(v.jumps).toBe(0);
    expect(v.jump).toBeNull();
    expect(v.fall).toBe(340);
  });
  it("reads the fastest piece, the pieces freed and the refusals since the last reset, and the lowest frame rate", () => {
    const r = createReadings();
    r.push(at(0, 0, 600, true, { freed: 5, refused: 1, props: [{ obj: "a", x: 0, y: 0 }] }));
    r.push(at(0.1, 0, 600, true, { freed: 7, refused: 1, fps: 52, props: [{ obj: "a", x: 30, y: 40 }] }));
    // A piece that vanished and came back far away (it went home) is not a speed.
    r.push(at(0.2, 0, 600, true, { freed: 9, refused: 3, fps: 58, props: [{ obj: "a", x: 3000, y: 40 }] }));
    const v = r.value();
    expect(v.pieceSpeed).toBeCloseTo(500, 5);
    expect(v.freed).toBe(4);
    expect(v.refused).toBe(2);
    expect(v.fpsLow).toBe(52);
    r.reset();
    r.push(at(0.3, 0, 600, true, { freed: 9, refused: 3, props: [{ obj: "a", x: 3000, y: 40 }] }));
    expect(r.value()).toMatchObject({ freed: 0, refused: 0, pieceSpeed: 0, topSpeed: 0, jumps: 0, jump: null, fall: null, fpsLow: 60 });
  });

  it("rides in the URL: what a section measured comes back after a reset, as it was", () => {
    const r = createReadings();
    for (let i = 0; i <= 30; i++) r.push(at(i / 60, i * 321.37 / 60, 600, true, { freed: 4, fps: 57 }));
    r.push(at(0.6, 150, 560, false));
    r.push(at(0.7, 150, 520, false));
    r.push(at(0.8, 150, 600, true, { freed: 7, fps: 48 }));
    const text = encodeReadings(new Map([["moving", r.value()]]));
    expect(text).not.toMatch(/[,&=#?]/); // one URL parameter, beside results= and flags=
    expect(r.value().topSpeed % 1).not.toBe(0); // a fraction: the decimal point must survive the URL
    const back = decodeReadings(text).get("moving")!;
    const was = r.value();
    expect(back.topSpeed).toBeCloseTo(was.topSpeed, 0);
    expect(back.jump).toBeCloseTo(was.jump!, 0);
    expect(back.fall).toBeCloseTo(was.fall!, 0);
    expect(back).toMatchObject({ freed: 3, fpsLow: 48, jumps: 1, refused: 0 });
    // Nothing measured stays nothing: no zeros made up.
    expect(encodeReadings(new Map([["walls", createReadings().value()]]))).toBe(""); // a section nothing measured is left out
    const one = { ...createReadings().value(), topSpeed: 120 };
    const some = decodeReadings(encodeReadings(new Map([["walls", one]]))).get("walls")!;
    expect(some).toMatchObject({ topSpeed: 120, jump: null, fall: null, landing: null, fpsLow: null, freed: 0 });
    // Garbage is ignored, never a crash.
    expect(decodeReadings("zz;moving:x.y;;:::").size).toBe(0);
  });

  it("goes on from what it carried: the best and the last stay until a new run beats or replaces them", () => {
    const r = createReadings();
    r.seed({ speed: 0, topSpeed: 500, jump: 40, jumps: 2, fall: 60, landing: 300, pieceSpeed: 900, freed: 5, refused: 1, fpsLow: 44 });
    // A new run: slower, nothing freed yet, a better frame rate. Nothing it carried is lost.
    for (let i = 0; i <= 30; i++) r.push(at(i / 60, i * 100 / 60, 600, true, { freed: 10, refused: 2, fps: 60 }));
    expect(r.value()).toMatchObject({ topSpeed: 500, jump: 40, jumps: 2, fall: 60, landing: 300, pieceSpeed: 900, freed: 5, refused: 1, fpsLow: 44 });
    // This run frees more than the last one did: its own count shows.
    r.push(at(0.6, 50, 600, true, { freed: 16, refused: 2, fps: 60 }));
    expect(r.value().freed).toBe(6);
    // A new jump replaces the last one.
    r.push(at(0.7, 50, 580, false, { freed: 16 }));
    r.push(at(0.8, 50, 600, true, { freed: 16 }));
    expect(r.value()).toMatchObject({ jump: 20, jumps: 3 });
    // Try again clears what it carried too.
    r.reset();
    expect(r.value()).toMatchObject({ topSpeed: 0, jump: null, freed: 0, fpsLow: null });
  });

  it("keeps what was measured under other settings as its own set, labelled with them, in the URL", () => {
    const r = { ...createReadings().value(), topSpeed: 321.4, jump: 30.5, jumps: 1 };
    let earlier: Earlier[] = [];
    earlier = archive(earlier, "moves", [["jumpSpeed", "700"], ["height", "2.00"]], r);
    earlier = archive(earlier, "moves", [], { ...r, jump: 28 }); // measured with every setting as shipped
    const back = decodeEarlier(encodeEarlier(earlier));
    expect(back).toEqual([
      { section: "moves", with: [["jumpSpeed", "700"], ["height", "2.00"]], r: expect.objectContaining({ topSpeed: 321.4, jump: 30.5 }) },
      { section: "moves", with: [], r: expect.objectContaining({ jump: 28 }) },
    ]);
    // Nothing measured is not a set.
    expect(archive([], "walls", [], createReadings().value())).toEqual([]);
    // At most three a section: the oldest goes.
    for (let i = 0; i < 4; i++) earlier = archive(earlier, "moves", [["jumpSpeed", String(600 + i)]], r);
    expect(earlier.filter((e) => e.section === "moves").map((e) => e.with[0]?.[1])).toEqual(["601", "602", "603"]);
    // Garbage is ignored, never a crash.
    expect(decodeEarlier("x|y|z;;moves||1_2;moves|a~b!c|")).toEqual([]);
  });
});
