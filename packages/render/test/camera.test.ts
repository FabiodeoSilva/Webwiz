// The camera (extension doc, Section 5.10, as amended by S1 round 1, ruling 2): it
// follows the wizard continuously with a critically damped spring, about 40% from
// the top, looking ahead in a fall; the player's own scroll detaches it.
import { describe, expect, it } from "vitest";
import { CAMERA_TUNING, FOLLOW_AT, initialCamera, planCamera, type CameraInput, type CameraState } from "../src/index.js";

const view = { scrollX: 0, scrollY: 1000, width: 1000, height: 800 };
const doc = { width: 1000, height: 20_000 };
const at = (x: number, y: number) => ({ x, y, w: 18, h: 44 });
const input = (over: Partial<CameraInput> = {}): CameraInput => ({
  wizard: at(500, 1378), // centred: (509, 1400)
  wizardVy: 0,
  view,
  doc,
  dt: 1 / 60,
  userScrolled: false,
  reducedMotion: false,
  recenter: false,
  ...over,
});

/** Runs the camera for `seconds` with the page following its plans; returns the state, the view and every top it asked for. */
const follow = (seconds: number, over: (t: number) => Partial<CameraInput>, start: CameraState = initialCamera, from = view) => {
  let state = start;
  let v = { ...from };
  const tops: number[] = [];
  for (let t = 0; t < seconds; t += 1 / 60) {
    const plan = planCamera(state, input({ view: v, ...over(t) }));
    state = plan.state;
    if (plan.scrollTo) {
      v = { ...v, scrollX: plan.scrollTo.left, scrollY: plan.scrollTo.top };
      tops.push(plan.scrollTo.top);
    }
  }
  return { state, view: v, tops };
};

describe("planCamera: the lab's camera values (playtest builds)", () => {
  it("holds him where the lab says, catches up at the lab's speed, and leaves the shipped camera alone", () => {
    const tuning = { ...CAMERA_TUNING, followAt: 0.6 };
    expect(follow(2, () => ({ wizard: at(500, 3000), tuning })).view.scrollY).toBeCloseTo(3022 - 0.6 * 800, -0.5);
    // A slower spring is further from home after the same quarter second.
    const slow = follow(0.25, () => ({ wizard: at(500, 3000), tuning: { ...CAMERA_TUNING, springOmega: 3 } })).view.scrollY;
    const shipped = follow(0.25, () => ({ wizard: at(500, 3000) })).view.scrollY;
    expect(slow).toBeLessThan(shipped - 200);
    expect(follow(2, () => ({ wizard: at(500, 3000), tuning: CAMERA_TUNING })).view.scrollY).toBe(follow(2, () => ({ wizard: at(500, 3000) })).view.scrollY);
  });

  it("follows sideways sooner with a smaller free edge", () => {
    const wide = { ...view, width: 1000 };
    const doc2 = { width: 5000, height: 20_000 };
    // 650 px across: inside the shipped middle 60%, outside the middle 20% that a 0.4 edge leaves.
    const shipped = follow(1, () => ({ wizard: at(641, 1378), doc: doc2 }), initialCamera, wide).view.scrollX;
    const tight = follow(1, () => ({ wizard: at(641, 1378), doc: doc2, tuning: { ...CAMERA_TUNING, margin: 0.4 } }), initialCamera, wide).view.scrollX;
    expect(shipped).toBe(0);
    expect(tight).toBeGreaterThan(100);
  });
});

describe("planCamera: continuous follow", () => {
  it("settles with the wizard's centre about 40% from the top of the screen", () => {
    const { view: v } = follow(2, () => ({ wizard: at(500, 3000) }));
    expect(v.scrollY).toBeCloseTo(3022 - FOLLOW_AT * 800, -0.5);
  });

  it("moves without stepping: no single frame jumps far, and it never overshoots", () => {
    const { tops } = follow(2, () => ({ wizard: at(500, 3000) }));
    const target = Math.round(3022 - FOLLOW_AT * 800);
    const distance = target - view.scrollY; // 1,700 px away
    for (let i = 1; i < tops.length; i++) {
      expect(Math.abs(tops[i]! - tops[i - 1]!)).toBeLessThan(distance * 0.05); // a glide: under 5% of the way in any one frame
      expect(tops[i]!).toBeLessThanOrEqual(target + 1);
    }
  });

  it("follows small moves too: a wizard well inside the old comfort box still pulls the page", () => {
    const { view: v } = follow(2, () => ({ wizard: at(500, 1500) }));
    expect(v.scrollY).toBeGreaterThan(1150);
  });

  it("asks for nothing while the wizard holds still where it should be", () => {
    const settled = follow(3, () => ({ wizard: at(500, 3000) }));
    expect(planCamera(settled.state, input({ view: settled.view, wizard: at(500, 3000) })).scrollTo).toBeUndefined();
  });

  it("looks ahead in the direction of a fall", () => {
    const still = follow(2, () => ({ wizard: at(500, 3000) }));
    const falling = follow(2, () => ({ wizard: at(500, 3000), wizardVy: 900 }));
    expect(falling.view.scrollY).toBeGreaterThan(still.view.scrollY + 100);
    const rising = follow(2, () => ({ wizard: at(500, 3000), wizardVy: -700 }));
    expect(rising.view.scrollY).toBeCloseTo(still.view.scrollY, -0.5); // no look-ahead up a jump
  });

  it("starts again from where the page is when something else scrolled it (a link to a section, find in page)", () => {
    const moving = follow(0.2, () => ({ wizard: at(500, 3000) })); // under way toward 2622
    const jumped = { ...moving.view, scrollY: 9000 };
    const plan = planCamera(moving.state, input({ view: jumped, wizard: at(500, 9300) }));
    expect(Math.abs((plan.scrollTo?.top ?? 9000) - 9000)).toBeLessThan(40); // from 9,000 (or staying), not back up the page
  });

  it("stays within the page", () => {
    expect(follow(3, () => ({ wizard: at(500, 50) })).view.scrollY).toBe(0);
    expect(follow(5, () => ({ wizard: at(500, 19_950) }), initialCamera, { ...view, scrollY: 18_000 }).view.scrollY).toBe(20_000 - 800);
  });

  it("brings a wizard back to the middle horizontally only once it leaves the middle 60%", () => {
    const wide = { ...view, width: 1000 };
    const doc2 = { width: 3000, height: 20_000 };
    expect(follow(1, () => ({ wizard: at(700, 1378), doc: doc2 }), initialCamera, wide).view.scrollX).toBe(0);
    expect(follow(2, () => ({ wizard: at(900, 1378), doc: doc2 }), initialCamera, wide).view.scrollX).toBeCloseTo(909 - 500, -0.5);
  });
});

describe("planCamera: detaching and recentering", () => {
  it("detaches on the player's own scroll, even with the wizard still in view, and points to it once off screen", () => {
    const plan = planCamera(initialCamera, input({ userScrolled: true }));
    expect(plan.state.mode).toBe("detached");
    expect(plan.scrollTo).toBeUndefined();
    const away = planCamera(plan.state, input({ view: { ...view, scrollY: 3000 } }));
    expect(away.scrollTo).toBeUndefined();
    expect(away.arrow).toMatchObject({ y: 24 }); // at the top edge: the wizard is above the screen
    expect(away.arrow?.angle).toBeCloseTo(-Math.PI / 2, 1);
  });

  it("stays detached while the wizard stays in view, and re-attaches when it comes back into the middle from outside", () => {
    const detached = planCamera(initialCamera, input({ userScrolled: true })).state;
    expect(planCamera(detached, input()).state.mode).toBe("detached"); // never left: still the player's scroll
    const out = planCamera(detached, input({ wizard: at(500, 1750) })).state;
    expect(out.mode).toBe("detached");
    expect(planCamera(out, input()).state.mode).toBe("attached");
  });

  it("re-attaches on the recenter key and glides back", () => {
    const detached = planCamera(initialCamera, input({ userScrolled: true })).state;
    const plan = planCamera(detached, input({ view: { ...view, scrollY: 3000 }, recenter: true }));
    expect(plan.state.mode).toBe("attached");
    const { view: v, tops } = follow(2, () => ({}), plan.state, { ...view, scrollY: 3000 });
    expect(v.scrollY).toBeCloseTo(1400 - FOLLOW_AT * 800, -0.5);
    expect(tops.length).toBeGreaterThan(10); // a glide, not a jump
  });

  it("with reduced motion, moves only when the wizard leaves the middle 60%, instantly", () => {
    expect(planCamera(initialCamera, input({ reducedMotion: true, wizard: at(500, 1500) })).scrollTo).toBeUndefined();
    const plan = planCamera(initialCamera, input({ reducedMotion: true, wizard: at(500, 1700) }));
    expect(plan.scrollTo).toEqual({ left: 0, top: Math.round(1722 - FOLLOW_AT * 800), behavior: "instant" });
    expect(planCamera(initialCamera, input({ reducedMotion: true, recenter: true, view: { ...view, scrollY: 3000 } })).scrollTo?.behavior).toBe("instant");
  });
});
