// The motion port against the movement lab itself: for each sampled motion and phase, the
// TypeScript pose (clips as shipped, int16 and half rate for slow clips) stays within 3 mm
// of the lab's own, joint by joint; and the skeleton never stretches.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { JOINTS, makeMovement, makeRig, type ClipData, type MotionId, type Pose } from "../src/jay/index.js";

const clips = JSON.parse(readFileSync(new URL("../../../apps/extension/assets/jay/clips.json", import.meta.url), "utf8")) as ClipData;
type Case = { id: MotionId; u: number; t: number; ground: boolean; ledge: { z: number; top: number } | null; wallZ: number | null; floorBelow: number; pose: Pose };
const lab = JSON.parse(readFileSync(new URL("./fixtures/jay-lab-poses.json", import.meta.url), "utf8")) as Case[];

const movement = makeMovement(makeRig(clips));
const solve = (c: Case): Pose => {
  const p = movement.pose(c.id, c.u, c.t, 0.75);
  return movement.alignAction(movement.contacts(p, c.id, c.u, { ground: c.ground, ledge: c.ledge, wallZ: c.wallZ, floorBelow: c.floorBelow }), c.id, c.u);
};
const worst = (a: Pose, b: Pose) => Math.max(...JOINTS.map((n) => Math.hypot(a[n][0] - b[n][0], a[n][1] - b[n][1], a[n][2] - b[n][2])));

describe("Jay's motion port", () => {
  it.each(lab.map((c) => [`${c.id} at ${c.u.toFixed(2)}`, c] as const))("%s matches the lab within 3 mm", (_, c) => {
    expect(worst(solve(c), c.pose)).toBeLessThan(0.003);
  });

  it("bones keep their lengths in every pose", () => {
    const rest = solve(lab[0] as Case);
    const pairs = [["thigh_l", "calf_l"], ["calf_l", "foot_l"], ["upperarm_r", "lowerarm_r"], ["lowerarm_r", "hand_r"], ["pelvis", "spine_01"]] as const;
    const d = (p: Pose, a: (typeof pairs)[number][0], b: (typeof pairs)[number][1]) => Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1], p[a][2] - p[b][2]);
    for (const c of lab) {
      const p = solve(c);
      for (const [a, b] of pairs) expect(Math.abs(d(p, a, b) - d(rest, a, b)), `${c.id} ${a}-${b}`).toBeLessThan(0.003);
    }
  });
});
