import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { makeRig, JOINTS, len, type ClipData, type Joint } from "../src/jay/skeleton.js";
import { makeWalk, walkFoot, heelLength } from "../src/jay/walk.js";

const data = JSON.parse(readFileSync(new URL("../../../apps/extension/assets/jay/clips.json", import.meta.url), "utf8")) as ClipData;
const pose = makeWalk(makeRig(data));

describe("Jay's dressed walk", () => {
  it.each([1, 1.22, 1.34])("keeps the support fixed at a %s m stride", stride => {
    let slip = 0, floor = 0, bone = 0;
    for (let i = 0; i <= 240; i++) {
      const u = i / 240;
      const p = pose(u, { stride }, 1, u * 1.1);
      for (const [index, name] of JOINTS.entries()) {
        if (index < 2) continue;
        const b = data.bones[index]!;
        bone = Math.max(bone, Math.abs(len(p[name], p[JOINTS[b.parent] as Joint]) - Math.hypot(...b.t)));
      }
      for (const s of ["l", "r"] as const) {
        const f = walkFoot(u, s, stride);
        const b = p[`ball_${s}`];
        floor = Math.min(floor, b[1], p[`ball_leaf_${s}`][1]);
        if (!f.planted) continue;
        const z = b[2] - heelLength * Math.cos(f.heel);
        slip = Math.max(slip, Math.abs(z + f.t*stride - (.145 + .216*stride - heelLength)));
      }
    }
    expect(bone).toBeLessThan(1e-6);
    expect(slip).toBeLessThan(1e-6);
    expect(floor).toBeGreaterThanOrEqual(-1e-7);
  });

  it("loads each step before rising and closes the loop", () => {
    for (const offset of [0, .5]) {
      const down = pose(offset+.093).pelvis[1];
      expect(down).toBeLessThan(pose(offset).pelvis[1]);
      expect(pose(offset+.35).pelvis[1] - down).toBeGreaterThan(.04);
    }
    expect(pose(0)).toEqual(pose(1));
  });
});
