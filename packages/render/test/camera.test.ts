// The camera (extension doc, Section 5.10): it nudges instead of controlling.
import { describe, expect, it } from "vitest";
import { NUDGE_MS, initialCamera, planCamera, type CameraInput } from "../src/index.js";

const view = { scrollX: 0, scrollY: 1000, width: 1000, height: 800 };
const doc = { width: 1000, height: 20_000 };
const at = (x: number, y: number) => ({ x, y, w: 18, h: 44 });
const input = (over: Partial<CameraInput> = {}): CameraInput => ({
  wizard: at(500, 1378), // centred: (509, 1400)
  view,
  doc,
  now: 0,
  userScrolled: false,
  reducedMotion: false,
  recenter: false,
  ...over,
});

describe("planCamera", () => {
  it("leaves the page alone while the wizard is in the middle 60% of the screen", () => {
    for (const y of [1200, 1378, 1550]) {
      expect(planCamera(initialCamera, input({ wizard: at(500, y) })).scrollTo).toBeUndefined();
    }
  });

  it("scrolls smoothly to bring a wizard leaving the comfort box back to the middle", () => {
    const plan = planCamera(initialCamera, input({ wizard: at(500, 1700), now: 5 })); // centre 1722: below 1640
    expect(plan.scrollTo).toEqual({ left: 0, top: 1722 - 400, behavior: "smooth" });
    expect(plan.state).toEqual({ mode: "attached", nudgeUntil: 5 + NUDGE_MS });
  });

  it("doesn't pile up nudges while one is under way", () => {
    const first = planCamera(initialCamera, input({ wizard: at(500, 1700), now: 0 }));
    expect(planCamera(first.state, input({ wizard: at(500, 1710), now: 100 })).scrollTo).toBeUndefined();
    expect(planCamera(first.state, input({ wizard: at(500, 1710), now: NUDGE_MS + 1 })).scrollTo).toBeDefined();
  });

  it("moves instantly with reduced motion", () => {
    expect(planCamera(initialCamera, input({ wizard: at(500, 1700), reducedMotion: true })).scrollTo?.behavior).toBe("instant");
  });

  it("stays within the page", () => {
    expect(planCamera(initialCamera, input({ view: { ...view, scrollY: 500 }, wizard: at(500, 50) })).scrollTo?.top).toBe(0);
    expect(planCamera(initialCamera, input({ view: { ...view, scrollY: 18_000 }, wizard: at(500, 19_950) })).scrollTo?.top).toBe(20_000 - 800);
  });

  it("detaches when the player scrolls the wizard out of the box, and points to it", () => {
    const plan = planCamera(initialCamera, input({ view: { ...view, scrollY: 3000 }, userScrolled: true }));
    expect(plan.state.mode).toBe("detached");
    expect(plan.scrollTo).toBeUndefined();
    expect(plan.arrow).toMatchObject({ y: 24 }); // at the top edge: the wizard is above the screen
    expect(plan.arrow?.angle).toBeCloseTo(-Math.PI / 2, 1);
  });

  it("stays detached while the wizard is out of the box, and re-attaches when it comes back in", () => {
    const detached = { mode: "detached" as const, nudgeUntil: 0 };
    expect(planCamera(detached, input({ wizard: at(500, 1700) })).state.mode).toBe("detached");
    expect(planCamera(detached, input({ wizard: at(500, 1700) })).scrollTo).toBeUndefined();
    const back = planCamera(detached, input());
    expect(back.state.mode).toBe("attached");
    expect(back.arrow).toBeNull();
  });

  it("shows no arrow while the wizard is on screen, even detached", () => {
    expect(planCamera({ mode: "detached", nudgeUntil: 0 }, input({ wizard: at(500, 1700) })).arrow).toBeNull();
  });

  it("re-centres and re-attaches on the recenter key", () => {
    const plan = planCamera({ mode: "detached", nudgeUntil: 0 }, input({ view: { ...view, scrollY: 3000 }, recenter: true }));
    expect(plan.state.mode).toBe("attached");
    expect(plan.scrollTo).toEqual({ left: 0, top: 1000, behavior: "smooth" });
  });
});
