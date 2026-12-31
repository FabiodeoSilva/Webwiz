// Readings part 4 (owner, 2026-12-29, review of readings3 at 7014daf): each check reads its own
// target, not the room's totals; a check never passes on a reading of 0 or on two identical ones;
// the stats use the sections' counters. Each fixed instrument has its planted violation here.
import { describe, expect, it } from "vitest";
import { createReadings, decodeReadings, decodeTargets, encodeReadings, encodeTargets, frameCensus, type Readings, type Sample, type SampleProp, type Section } from "../lib/lab-readings";
import { suggest, type Group } from "../lib/lab-verdict";
import { wordsByScript } from "../lib/script";

const want = { walk: 306, run: 404, ramp: 0.4, sprint: 584, jump: 120, jump2: 240, hingeLimit: (170 * Math.PI) / 180 };
const frame = (t: number, extra: Partial<Sample> = {}): Sample =>
  ({ t, jay: { x: 0, y: 600, w: 24, h: 44, onGround: true }, props: [], freed: 0, refused: 0, fps: 60, ...extra });
const STONE: Group = { label: "labTarget_stone", names: ["monument"] };

describe("08: the named body, not the farthest anything moved", () => {
  const section: Section = { boxes: { monument: { x: 300, y: 400, w: 400, h: 160 } } };
  const run = (stone: number, other: number, pulled = true) => {
    const r = createReadings(section);
    r.push(frame(0, { props: [{ obj: "stone", x: 500, y: 480 }, { obj: "crate", x: 100, y: 600 }] }));
    r.push(frame(0.5, { straining: pulled, props: [{ obj: "stone", x: 500 + stone / 2, y: 480 }, { obj: "crate", x: 100 + other / 2, y: 600 }] }));
    r.push(frame(1, { straining: false, props: [{ obj: "stone", x: 500 + stone, y: 480 }, { obj: "crate", x: 100 + other, y: 600 }] }));
    return r.value();
  };
  const rule = { kind: "still", of: STONE, within: 8 } as const;
  it("STONE held still while something else flew: a pass (planted: the room's total said 3 m)", () => {
    const r = run(0, 300);
    expect(r.moved).toBe(300); // what the old instrument read
    expect(suggest(rule, r, want)).toMatchObject({ verdict: "y", measured: 0 });
  });
  it("STONE itself moved: a fail", () => {
    expect(suggest(rule, run(30, 0), want)).toMatchObject({ verdict: "n", measured: 30 });
  });
  it("never pulled: no verdict (a 0 that tested nothing)", () => {
    expect(suggest(rule, run(0, 0, false), want).verdict).toBeNull();
  });
});

describe("06: only what the dropped prop's landing freed", () => {
  /** He carries TYPES, kicks something loose meanwhile (`before`), lets go, it falls 60 px and lands; `landing` pieces break then. */
  const drop = (before: number, landing: number) => {
    const r = createReadings();
    const types = (y: number, carried: boolean): SampleProp => ({ obj: "types", x: 400, y, carried });
    let t = 0, freed = 0;
    r.push(frame(t, { props: [types(400, true)] }));
    freed += before;
    r.push(frame((t += 0.1), { freed, props: [types(400, true)] }));
    for (const y of [400, 420, 440, 460]) r.push(frame((t += 1 / 60), { freed, props: [types(y, false)] }));
    freed += landing;
    for (let i = 0; i < 40; i++) r.push(frame((t += 1 / 60), { freed, props: [types(460, false)] }));
    return r.value();
  };
  const rule = { kind: "zero", reading: "dropFreed" } as const;
  it("a soft landing: a pass, though pieces were freed before it (planted: the room's count said 5)", () => {
    const r = drop(5, 0);
    expect(r.freed).toBe(5);
    expect(r.dropFreed).toBe(0);
    expect(suggest(rule, r, want).verdict).toBe("y");
  });
  it("a landing that breaks what it lands on: a fail", () => {
    expect(suggest(rule, drop(0, 2), want)).toMatchObject({ verdict: "n", measured: 2 });
  });
  it("nothing dropped yet: no verdict", () => {
    expect(suggest(rule, createReadings().value(), want).verdict).toBeNull();
  });
});

describe("01: each jump on its own; the air jump only when fired at the top", () => {
  /** A jump at 720 px/s under 2200 px/s², stepped at 60 Hz; `airAt` steps in, a second jump at full speed. */
  const fly = (airAt: number | null) => {
    const r = createReadings();
    let t = 0, y = 600, vy = 0;
    r.push(frame(t));
    vy = -720;
    for (let i = 0; i < 200; i++) {
      if (airAt !== null && i === airAt) vy = -720;
      vy += 2200 / 60;
      y += vy / 60;
      const ground = y >= 600;
      if (ground) y = 600;
      r.push(frame((t += 1 / 60), { jay: { x: 0, y, w: 24, h: 44, onGround: ground } }));
      if (ground) break;
    }
    return r.value();
  };
  it("a held jump is a jump; an air jump at the top is an air jump, read in all from the takeoff", () => {
    const single = fly(null);
    expect(single.tries.jump).toHaveLength(1);
    expect(single.tries.airJump).toEqual([]);
    const top = fly(19); // 720 / (2200 / 60) ≈ 19.6 steps to the top
    expect(top.tries.jump).toEqual([]); // planted: the old instrument read this flight as a "jump" too
    expect(top.tries.airJump).toHaveLength(1);
    expect(top.airJump!).toBeCloseTo(2 * single.jump!, -1);
  });
  it("an air jump fired on the way up isn't read: the settings' rise assumes the top", () => {
    const early = fly(8);
    expect(early.tries.airJump).toEqual([]);
    expect(early.airEarly).toBe(1);
    expect(suggest({ kind: "near", reading: "airJump", expect: "jump2" }, early, want).verdict).toBeNull();
  });
});

describe("text: Japanese and Arabic against their words before the kick", () => {
  it("counts the section's words per script as the game splits them", () => {
    expect(wordsByScript(["العربية 日本語 café", "TYPOGRAPHY"], "en")).toEqual({ arabic: 1, cjk: 1 });
  });
  it("one piece per word: a pass; two pieces of the one Japanese word: a fail, whatever the smallest", () => {
    const r = createReadings({ words: { arabic: 1, cjk: 1 } });
    r.push(frame(0, { props: [{ obj: "ar", x: 0, y: 0, piece: true, script: "arabic", chars: 7 }, { obj: "ja", x: 0, y: 0, piece: true, script: "cjk", chars: 3 }] }));
    expect(suggest({ kind: "whole" }, r.value(), want).verdict).toBe("y");
    r.push(frame(0.1, { props: [{ obj: "ja1", x: 0, y: 0, piece: true, script: "cjk", chars: 2 }, { obj: "ja2", x: 0, y: 0, piece: true, script: "cjk", chars: 1 }] }));
    expect(suggest({ kind: "whole" }, r.value(), want).verdict).toBe("n");
  });
});

describe("03: a comparison of nothing, or of two equal readings, can't tell", () => {
  const LONE: Group = { label: "l", names: ["lone-a"] }, PARA: Group = { label: "p", names: ["paragraph"] };
  const with_ = (para: number, lone: number): Readings => ({ ...createReadings().value(), targets: {
    paragraph: { moved: 0, speed: para, pieces: para > 0 ? 1 : 0, touched: true, split: null, hitFreed: null },
    "lone-a": { moved: 0, speed: lone, pieces: lone > 0 ? 1 : 0, touched: true, split: null, hitFreed: null } } });
  const rule = { kind: "less", of: PARA, than: LONE } as const;
  it("the paragraph's word slower than the lone one: a pass; faster: a fail", () => {
    expect(suggest(rule, with_(200, 900), want).verdict).toBe("y");
    expect(suggest(rule, with_(900, 200), want).verdict).toBe("n");
  });
  it("planted: one side reads 0, or both read the same (the old room-wide reading): inconclusive, never a pass", () => {
    expect(suggest(rule, with_(0, 900), want)).toMatchObject({ verdict: null, inconclusive: "zero" });
    expect(suggest(rule, with_(900, 900), want)).toMatchObject({ verdict: null, inconclusive: "same" });
  });
  it("its readings come from where each piece was first seen", () => {
    const r = createReadings({ boxes: { "lone-a": { x: 0, y: 0, w: 100, h: 40 }, paragraph: { x: 400, y: 0, w: 300, h: 100 } } });
    r.push(frame(0, { props: [{ obj: "a", x: 50, y: 20, piece: true }, { obj: "p", x: 500, y: 50, piece: true }] }));
    r.push(frame(0.1, { props: [{ obj: "a", x: 140, y: 20, piece: true }, { obj: "p", x: 510, y: 50, piece: true }] }));
    const v = r.value();
    expect(v.targets["lone-a"]!.speed).toBeCloseTo(900, 5);
    expect(v.targets.paragraph!.speed).toBeCloseTo(100, 5);
    expect(suggest(rule, v, want).verdict).toBe("y");
  });

  const C: Group = { label: "c", names: ["lone-c"] };
  const split = (at: number, boot: number): Readings => ({ ...createReadings().value(), targets: { "lone-c": { moved: 0, speed: 0, pieces: 1, touched: true, split: { at, boot }, hitFreed: null } } });
  it("split: the first piece near the boot's end passes, at the far end fails", () => {
    expect(suggest({ kind: "split", of: C }, split(0.05, -0.1), want).verdict).toBe("y");
    expect(suggest({ kind: "split", of: C }, split(0.95, -0.1), want).verdict).toBe("n");
  });
  it("planted: the whole word came off (its centre), or the boot at its middle: inconclusive", () => {
    expect(suggest({ kind: "split", of: C }, split(0.5, -0.1), want)).toMatchObject({ verdict: null, inconclusive: "same" });
    expect(suggest({ kind: "split", of: C }, split(0.1, 0.5), want)).toMatchObject({ verdict: null, inconclusive: "same" });
    expect(suggest({ kind: "split", of: C }, createReadings().value(), want).verdict).toBeNull();
  });
  it("the split is read from the first piece of that word, against his boot then", () => {
    const r = createReadings({ boxes: { "lone-c": { x: 400, y: 560, w: 200, h: 40 } } });
    r.push(frame(0, { jay: { x: 370, y: 556, w: 24, h: 44, onGround: true }, props: [{ obj: "n", x: 410, y: 580, piece: true }] }));
    expect(r.value().targets["lone-c"]!.split).toEqual({ at: 0.05, boot: (382 - 400) / 200 });
  });
});

describe("07: the block he runs into stays whole", () => {
  const B: Group = { label: "b", names: ["wall"] };
  const run = (pieces: number) => {
    const r = createReadings({ boxes: { wall: { x: 840, y: 440, w: 115, h: 100 } } });
    r.push(frame(0, { jay: { x: 800, y: 496, w: 24, h: 44, onGround: true } }));
    r.push(frame(0.1, { jay: { x: 816, y: 496, w: 24, h: 44, onGround: true }, props: Array.from({ length: pieces }, (_, i) => ({ obj: `w${i}`, x: 850, y: 450 + i })) }));
    return r.value();
  };
  it("touched, nothing off it: a pass; a piece off it: a fail; not reached yet: no verdict", () => {
    expect(suggest({ kind: "intact", of: B }, run(0), want).verdict).toBe("y");
    expect(suggest({ kind: "intact", of: B }, run(1), want).verdict).toBe("n");
    expect(suggest({ kind: "intact", of: B }, createReadings().value(), want).verdict).toBeNull();
  });
});

describe("hinges: the widest turn from where it first hung, against the stops (±170°)", () => {
  const hung = (turns: number[]) => {
    const r = createReadings();
    turns.forEach((swing, i) => r.push(frame(i / 10, { props: [{ obj: "w", x: 0, y: 0, hinged: true, swing, angle: swing + 1, sleeping: false }] })));
    return r.value();
  };
  const rule = { kind: "atMost", reading: "swing", expect: "hingeLimit" } as const;
  const deg = (n: number) => (n * Math.PI) / 180;
  it("within its stops: a pass; past them (planted: 367°, and 172°): a fail", () => {
    expect(suggest(rule, hung([0.5, 1.6, deg(170)]), want).verdict).toBe("y");
    expect(suggest(rule, hung([1, 3, deg(367)]), want)).toMatchObject({ verdict: "n" });
    expect(suggest(rule, hung([deg(172)]), want)).toMatchObject({ verdict: "n" });
  });
  it("reads the turn from where it hung, not its angle on the page", () => {
    expect(hung([0.5]).swing).toBe(0.5);
  });
  it("nothing hung: no verdict", () => {
    expect(suggest(rule, createReadings().value(), want).verdict).toBeNull();
  });
});

describe("04, the stats and the profile", () => {
  it("the fastest piece carries its mass and the blow that freed it", () => {
    const r = createReadings();
    r.push(frame(0, { props: [{ obj: "a", x: 0, y: 0, mass: 0.004, struck: 120 }, { obj: "b", x: 0, y: 0, mass: 0.2, struck: 300 }] }));
    r.push(frame(0.1, { props: [{ obj: "a", x: 183, y: 0, mass: 0.004, struck: 120 }, { obj: "b", x: 10, y: 0, mass: 0.2, struck: 300 }] }));
    expect(r.value()).toMatchObject({ pieceMass: 0.004, pieceStruck: 120 });
    expect(r.value().pieceSpeed).toBeCloseTo(1830, 5);
  });
  it("counts bodies, asleep, live words and the worst frame, and the solver at the lowest frame rate", () => {
    const r = createReadings();
    const census = { awake: 120, asleep: 80, contacts: 900, touching: 400, joints: 3 };
    r.push(frame(0, { live: 58, frameMs: 9, fps: 40, census, props: [{ obj: "a", x: 0, y: 0, sleeping: true }, { obj: "b", x: 0, y: 0 }, { obj: "c", x: 0, y: 0, dormant: true }] }));
    r.push(frame(0.1, { live: 61, frameMs: 30, fps: 55, census: { ...census, awake: 1 }, props: [] }));
    expect(r.value()).toMatchObject({ peakBodies: 3, peakAsleep: 2, peakLive: 61, frameMs: 30, fpsLow: 40, worst: { ...census, bodies: 3 } });
  });
  it("the lowest frame rate before the solver reports (a room loading) takes the solver's first report (nightly 12-29)", () => {
    const r = createReadings();
    const census = { awake: 4, asleep: 1, contacts: 9, touching: 3, joints: 0 };
    r.push(frame(0, { fps: 32, props: [] }));
    expect(r.value().worst).toBeNull();
    r.push(frame(0.1, { fps: 50, census, props: [{ obj: "a", x: 0, y: 0 }] }));
    r.push(frame(0.2, { fps: 55, census: { ...census, awake: 9 }, props: [{ obj: "a", x: 0, y: 0 }] }));
    expect(r.value()).toMatchObject({ fpsLow: 32, worst: { ...census, bodies: 1 } });
  });
  it("times how long a loose piece takes to go dormant", () => {
    const r = createReadings();
    r.push(frame(0, { props: [{ obj: "a", x: 0, y: 0, piece: true }] }));
    r.push(frame(2.5, { props: [{ obj: "a", x: 0, y: 0, piece: true, dormant: true }] }));
    r.push(frame(3, { props: [{ obj: "b", x: 0, y: 0, piece: true }] }));
    r.push(frame(4, { props: [{ obj: "b", x: 0, y: 0, piece: true, dormant: true }] }));
    expect(r.value()).toMatchObject({ dormantN: 2, dormantMean: 1.75, dormantMax: 2.5 });
  });
  it("all of it rides in the URL, and an older URL (part 3's fields) still reads", () => {
    const r = createReadings({ boxes: { monument: { x: 0, y: 0, w: 10, h: 10 } } });
    r.push(frame(0, { live: 12, fps: 30, census: { awake: 1, asleep: 2, contacts: 3, touching: 2, joints: 0 }, props: [{ obj: "s", x: 5, y: 5 }] }));
    r.push(frame(0.2, { straining: true, props: [{ obj: "s", x: 9, y: 5 }] }));
    const v = r.value();
    const back = decodeReadings(encodeReadings(new Map([["strain", v]]))).get("strain")!;
    expect(back).toMatchObject({ peakLive: 12, strained: 1, fpsLow: 30, worst: { awake: 1, asleep: 2, contacts: 3, touching: 2, joints: 0, bodies: 1 } });
    expect(decodeTargets(encodeTargets(new Map([["strain", v]]))).get("strain")).toEqual({ monument: { moved: 4, speed: 20, pieces: 1, touched: false, split: null, hitFreed: null } });
    // Part 3's 24 fields: speeds, a jump, two jumps, its fall and landing, counts at 0, nothing nullable measured.
    const old = `moves:${["400", "118", "2", "118", "2280", "0", "0", "0", "60", "", "0", "", "", "0", "", "0", "", "0", "0", "", "0", "", "0", ""].join("_")}`;
    expect(old.split(":")[1]!.split("_")).toHaveLength(24);
    expect(decodeReadings(old).get("moves")).toMatchObject({ topSpeed: 400, jump: 118, airJump: null, peakLive: 0, worst: null });
  });
});

describe("every reading resets per room (owner, 2026-12-29: 30.55 m/s carried from 04 into 05–07)", () => {
  const room05: Section = { span: { left: 4240, right: 5240 } };
  /** A letter moving 600 px/s, first seen at `ox` by the lab (in any room), now at `x`. */
  const fly = (ox: number, x: number, carried = false) => {
    const r = createReadings(room05);
    for (let i = 0; i < 5; i++) r.push(frame(i / 60, { props: [{ obj: "a", x: x + i * 10, y: 300, ox, piece: true, carried }] }));
    return r.value();
  };
  it("a letter still flying from 04 reads nothing in 05 (planted: the same letter from 05 reads)", () => {
    expect(fly(3600, 4300)).toMatchObject({ pieceSpeed: 0, moved: 0 });
    expect(fly(4300, 4300).pieceSpeed).toBeCloseTo(600, 0);
  });
  it("what he carries in is his: its drop reads where he lets go", () => {
    expect(fly(3600, 4300, true).moved).toBeGreaterThan(0);
  });
  it("a room with no stretch (the old recorder) reads everything", () => {
    const r = createReadings();
    for (let i = 0; i < 5; i++) r.push(frame(i / 60, { props: [{ obj: "a", x: 4300 + i * 10, y: 300, ox: 0 }] }));
    expect(r.value().pieceSpeed).toBeCloseTo(600, 0);
  });
});

describe("09, the frame-rate profile (P2 exit 3): where the lowest frame rate's time went", () => {
  const census = { awake: 24, asleep: 2, contacts: 101, touching: 50, joints: 1 };
  it("the census at the lowest frame rate carries its time per frame, and rides in the URL", () => {
    const r = createReadings();
    r.push(frame(0, { fps: 55, census: { ...census, solver: 1, game: 2, lab: 1, interval: 18 }, props: [] }));
    r.push(frame(0.5, { fps: 40, census: { ...census, solver: 4.4, game: 8.6, lab: 3.2, interval: 25 }, props: [] }));
    r.push(frame(1, { fps: 50, census: { ...census, solver: 9, game: 12, lab: 1, interval: 20 }, props: [] }));
    const v = r.value();
    expect(v.worst).toMatchObject({ solver: 4.4, game: 8.6, lab: 3.2, interval: 25 });
    expect(decodeReadings(encodeReadings(new Map([["stress", v]]))).get("stress")!.worst).toMatchObject({ solver: 4.4, game: 8.6, lab: 3.2, interval: 25, awake: 24 });
  });
  it("a census without times (the solver alone) still reads", () => {
    const r = createReadings();
    r.push(frame(0, { fps: 30, census, props: [] }));
    expect(decodeReadings(encodeReadings(new Map([["stress", r.value()]]))).get("stress")!.worst).toEqual({ ...census, bodies: 0 });
  });
});

describe("P2 exit 2: a piece's speed is its body's, not its centre's jump", () => {
  it("a word that sheds a letter moves its centre 40 px in a step: read from the body, it is still (planted: read from where it moved, 2,400 px/s)", () => {
    const shed = (speed?: number) => {
      const r = createReadings();
      r.push(frame(0, { props: [{ obj: "w", x: 100, y: 300, piece: true, ...(speed !== undefined ? { speed } : {}) }] }));
      r.push(frame(1 / 60, { props: [{ obj: "w", x: 140, y: 300, piece: true, ...(speed !== undefined ? { speed } : {}) }] }));
      return r.value().pieceSpeed;
    };
    expect(shed(12)).toBe(12);
    expect(shed()).toBeCloseTo(2400, 0);
  });
});

// "readings part 4" (architect, 12-30): under load the lowest frame rate came in the room's first
// second, and the reading kept a census with no timings (the latest seen, from before the lab's
// first timing window) or none (only a frame's last step had one, and none before physics). Each
// step of a frame now carries that frame's census, and a frame with no solver yet reads as no step.
describe("the census at the lowest frame rate is that frame's own (readings part 4 flake)", () => {
  const counts = { awake: 3, asleep: 1, contacts: 8, touching: 2, joints: 0 };
  const timed = { solver: 0.6, game: 4, lab: 1, interval: 30 };
  it("control: a census with timings at the lowest frame rate is the one read", () => {
    const r = createReadings();
    r.push(frame(0, { fps: 50, census: frameCensus({ ...counts, solverMs: 1 }, timed, 2) }));
    expect(r.value().worst).toMatchObject({ ...counts, ...timed, bodies: 2 });
  });
  it("a census from before the first timing window doesn't stand for a later lowest frame", () => {
    const r = createReadings();
    r.push(frame(0, { fps: 0, census: frameCensus({ ...counts, solverMs: 0 }, null, 1) })); // the first half second: no fps, no profile
    r.push(frame(0.6, { fps: 25, census: frameCensus({ ...counts, awake: 7, solverMs: 2 }, timed, 1) }));
    expect(r.value().worst).toMatchObject({ awake: 7, ...timed });
  });
  it("every step of a frame carries its census: the lowest is read even on a step the frame doesn't show", () => {
    const r = createReadings();
    r.push(frame(0, { fps: 60, census: frameCensus({ ...counts, solverMs: 1 }, { ...timed, interval: 16 }, 4), props: [{ obj: "a", x: 0, y: 0 }] }));
    // A slow frame of three steps: only the last shows the props, all three carry the census.
    const slow = frameCensus({ ...counts, awake: 9, solverMs: 3 }, timed, 4);
    for (const t of [0.1, 0.11, 0.12]) r.push(frame(t, { fps: 24, census: slow, props: t === 0.12 ? [{ obj: "a", x: 0, y: 0 }] : [] }));
    expect(r.value().worst).toMatchObject({ awake: 9, bodies: 4, ...timed });
  });
  it("a frame before the solver exists reads as no step (zeros, with the frame's timings), not as missing", () => {
    const c = frameCensus(null, timed, 0);
    expect(c).toEqual({ awake: 0, asleep: 0, contacts: 0, touching: 0, joints: 0, bodies: 0, ...timed });
    const r = createReadings();
    r.push(frame(0, { fps: 20, census: c }));
    expect(r.value().worst).toMatchObject({ bodies: 0, awake: 0, ...timed });
  });
});
