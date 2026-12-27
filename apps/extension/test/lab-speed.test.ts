import { describe, expect, it } from "vitest";
import { SPEED_PASSES, speedVerdict, type PassResult } from "../entrypoints/options/speed-test";

const passes = (fps: Record<string, number>): PassResult[] => SPEED_PASSES.map((p) => ({ id: p.id, fps: fps[p.id] ?? fps.asIs!, slow: 0, ourMs: 1 }));

describe("the lab's speed test verdict (owner, 2026-12-27: \"It's still very slow. It's 30 frames per second\")", () => {
  it("says the browser or the machine holds the page when nothing of ours drawn is still slow", () => {
    expect(speedVerdict(passes({ asIs: 30, noSky: 31, nothing: 30 }))).toEqual({ key: "labSpeedCapped", fps: 30 });
  });
  it("names the part that costs most when one does", () => {
    expect(speedVerdict(passes({ asIs: 30, noSky: 52, noGame: 38, nothing: 60 }))).toEqual({ key: "labSpeedPart", part: "noSky", fps: 30, gain: 22 });
  });
  it("says the cost is spread out when no one part gains 5 fps", () => {
    expect(speedVerdict(passes({ asIs: 40, noSky: 43, noGame: 42, nothing: 60 }))).toEqual({ key: "labSpeedSpread", fps: 40, gain: 20 });
  });
  it("says there's nothing to find at full speed", () => {
    expect(speedVerdict(passes({ asIs: 60, nothing: 60 }))).toEqual({ key: "labSpeedFine", fps: 60 });
  });
  it("tries every part and nothing at all, starting as it is", () => {
    expect(SPEED_PASSES.map((p) => p.id)).toEqual(["asIs", "noSky", "skyStill", "noGame", "noHud", "noPanels", "noEffects", "nothing"]);
  });
});
