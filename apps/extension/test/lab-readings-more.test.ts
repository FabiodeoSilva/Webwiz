import { describe, expect, it } from "vitest";
import { createReadings, decodeReadings, encodeReadings, type Sample } from "../lib/lab-readings";

type Jay = NonNullable<Sample["jay"]>;
const S = (t: number, jay: Partial<Jay> & { x: number; y: number }, extra: Partial<Sample> = {}): Sample =>
  ({ t, jay: { onGround: true, h: 64, contact: "ground", ...jay }, props: [], freed: 0, refused: 0, fps: 60, ...extra });

describe("the lab's readings for every check (part 2)", () => {
  it("crouch: his lowest height on the ground", () => {
    const r = createReadings();
    r.push(S(0, { x: 0, y: 600 }));
    r.push(S(0.1, { x: 0, y: 624, h: 40 }));
    r.push(S(0.2, { x: 0, y: 600 }));
    expect(r.value().crouchH).toBe(40);
  });

  it("walls: the fastest slide down a wall, the rise of a kick off it, the longest hang", () => {
    const r = createReadings();
    // Sliding down a wall at 120 px/s for half a second.
    for (let i = 0; i <= 30; i++) r.push(S(i / 60, { x: 100, y: 400 + i * 2, onGround: false, contact: "wall" }));
    expect(r.value().wallSlide).toBeCloseTo(120, 0);
    // A kick off it: up 50 px from where he left the wall, then down to the ground.
    r.push(S(0.6, { x: 110, y: 440, onGround: false, contact: "air" }));
    r.push(S(0.7, { x: 120, y: 410, onGround: false, contact: "air" }));
    r.push(S(0.8, { x: 130, y: 430, onGround: false, contact: "air" }));
    r.push(S(0.9, { x: 140, y: 600, onGround: true }));
    expect(r.value().wallKick).toBeCloseTo(50, 0);
    // A hang of a second and a half, then a short one: the longest stays.
    for (let i = 0; i <= 90; i++) r.push(S(1 + i / 60, { x: 200, y: 300, onGround: false, contact: "ledge" }));
    r.push(S(2.6, { x: 200, y: 320, onGround: false, contact: "air" }));
    for (let i = 0; i <= 10; i++) r.push(S(3 + i / 60, { x: 200, y: 300, onGround: false, contact: "ledge" }));
    r.push(S(3.3, { x: 200, y: 320, onGround: false, contact: "air" }));
    expect(r.value().hang).toBeCloseTo(1.5, 1);
  });

  it("hinges (ADR-030, amended): the bodies before and after a hanging word goes dormant, and its pivot and turn when it wakes", () => {
    const r = createReadings();
    const piece = (t: number, o: { dormant: boolean; angle: number; pivot: { x: number; y: number }; bodies: number }) =>
      S(t, { x: 0, y: 600 }, { bodies: o.bodies, props: [{ obj: "w1", x: 50, y: 500, angle: o.angle, sleeping: true, dormant: o.dormant, hinged: true, pivot: o.pivot }] });
    r.push(piece(0, { dormant: false, angle: 1.5, pivot: { x: 20, y: 480 }, bodies: 5 }));
    r.push(piece(1, { dormant: true, angle: 1.5, pivot: { x: 20, y: 480 }, bodies: 4 }));
    expect(r.value()).toMatchObject({ hangBodiesBefore: 5, hangBodiesAfter: 4, hangPivot: null, hangAngle: null });
    r.push(piece(2, { dormant: false, angle: 1.5 + 0.01, pivot: { x: 20.3, y: 480.4 }, bodies: 5 }));
    expect(r.value().hangPivot).toBeCloseTo(0.5, 6);
    expect(r.value().hangAngle).toBeCloseTo(0.01, 6);
    // And the URL keeps them.
    const back = decodeReadings(encodeReadings(new Map([["hinges", r.value()]]))).get("hinges")!;
    expect(back).toMatchObject({ hangBodiesBefore: 5, hangBodiesAfter: 4 });
    expect(back.hangPivot).toBeCloseTo(0.5, 2);
  });

  it("hinges: the widest swing, how long it took to stop, and what came off its hinge", () => {
    const r = createReadings();
    const piece = (t: number, angle: number, sleeping: boolean, hinged = true) =>
      S(t, { x: 0, y: 600 }, { props: [{ obj: "w1", x: 50, y: 500, angle, sleeping, hinged }] });
    r.push(piece(0, 0, true));
    r.push(piece(0.5, 0.6, false));
    r.push(piece(1, -0.4, false));
    r.push(piece(2.5, 0.05, true));
    expect(r.value().swing).toBeCloseTo(0.6, 5);
    expect(r.value().settle).toBeCloseTo(2, 5); // from its first move (0.5 s) to rest (2.5 s)
    expect(r.value().unhooked).toBe(0);
    r.push(piece(3, 0.3, false, false)); // the second kick: off its hinge
    expect(r.value().unhooked).toBe(1);
  });

  it("falling: what broke as he landed, and only then", () => {
    const r = createReadings();
    r.push(S(0, { x: 0, y: 300 }, { freed: 2 }));
    r.push(S(0.1, { x: 0, y: 280, onGround: false, contact: "air" }, { freed: 2 }));
    r.push(S(0.5, { x: 0, y: 600 }, { freed: 2 }));
    expect(r.value().landingFreed).toBe(0);
    r.push(S(0.6, { x: 0, y: 600 }, { freed: 5 })); // within the landing's half second
    r.push(S(2, { x: 0, y: 600 }, { freed: 9 })); // a kick later: not the landing's
    expect(r.value().landingFreed).toBe(3);
  });

  it("lifting: how far the most-moved thing went from where it was first seen", () => {
    const r = createReadings();
    r.push(S(0, { x: 0, y: 600 }, { props: [{ obj: "stone", x: 100, y: 500 }] }));
    r.push(S(0.5, { x: 0, y: 600 }, { props: [{ obj: "stone", x: 103, y: 496 }] }));
    expect(r.value().moved).toBeCloseTo(5, 5);
  });

  it("scripts: loose pieces per script, and the smallest of each", () => {
    const r = createReadings();
    r.push(S(0, { x: 0, y: 600 }, { props: [
      { obj: "a", x: 0, y: 0, piece: true, script: "latin", chars: 1 },
      { obj: "b", x: 0, y: 0, piece: true, script: "latin", chars: 3 },
      { obj: "c", x: 0, y: 0, piece: true, script: "arabic", chars: 5 },
      { obj: "d", x: 0, y: 0, piece: true, script: "cjk", chars: 2 },
      { obj: "e", x: 0, y: 0, script: "latin", chars: 1 }, // not a piece: a prop of ours
    ] }));
    r.push(S(0.1, { x: 0, y: 600 }, { props: [{ obj: "a", x: 1, y: 0, piece: true, script: "latin", chars: 1 }] })); // seen again: not counted twice
    expect(r.value().scripts).toEqual({ latin: { n: 2, min: 1 }, arabic: { n: 1, min: 5 }, cjk: { n: 1, min: 2 } });
  });

  it("all of it rides in the URL", () => {
    const r = createReadings();
    r.push(S(0, { x: 0, y: 624, h: 40 }, { props: [{ obj: "c", x: 0, y: 0, piece: true, script: "arabic", chars: 5 }] }));
    for (let i = 1; i <= 30; i++) r.push(S(i / 60, { x: 100, y: 400 + i * 2, onGround: false, contact: "wall" }));
    const back = decodeReadings(encodeReadings(new Map([["walls", r.value()]]))).get("walls")!;
    expect(back.crouchH).toBe(40);
    expect(back.wallSlide).toBeCloseTo(r.value().wallSlide, 0);
    expect(back.scripts).toEqual({ latin: { n: 0, min: null }, arabic: { n: 1, min: 5 }, cjk: { n: 0, min: null } });
  });
});
