import { describe, expect, it } from "vitest";
import { chooseLayoutLane, type LayoutAction } from "../lib/layout-lane";

describe("layout lane arbitration", () => {
  it("keeps scanning when there is no action", () => {
    expect(chooseLayoutLane({ props: false, link: false, background: true, previousAction: null, lastAction: "link" })).toBe("background");
  });
  it("gives a sole action its next opportunity", () => {
    expect(chooseLayoutLane({ props: true, link: false, background: true, previousAction: null, lastAction: "link" })).toBe("props");
    expect(chooseLayoutLane({ props: false, link: true, background: true, previousAction: null, lastAction: "props" })).toBe("link");
  });
  it("never starves the scanner or either action under continuous pressure", () => {
    const lanes = [];
    let previousAction: LayoutAction | null = null;
    let lastAction: LayoutAction = "link";
    for (let i = 0; i < 1000; i++) {
      const lane = chooseLayoutLane({ props: true, link: true, background: true, previousAction, lastAction });
      lanes.push(lane);
      previousAction = lane === "background" ? null : lane;
      if (previousAction !== null) lastAction = previousAction;
    }
    expect(lanes.slice(0, 8)).toEqual(["props", "background", "link", "background", "props", "background", "link", "background"]);
    expect(lanes.filter((lane) => lane === "background")).toHaveLength(500);
    expect(lanes.filter((lane) => lane === "props")).toHaveLength(250);
    expect(lanes.filter((lane) => lane === "link")).toHaveLength(250);
  });
  it("does not waste an extra rendering opportunity if there is no background work", () => {
    expect(chooseLayoutLane({ props: true, link: true, background: false, previousAction: "props", lastAction: "props" })).toBe("link");
  });
});
