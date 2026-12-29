// Node 22.13+ from repository root. Inline the actual rig for offline review.
import { readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import assert from "node:assert/strict";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const source = name => stripTypeScriptTypes(read("../../packages/render/src/jay/" + name + ".ts"));
const uri = js => "data:text/javascript;base64," + Buffer.from(js).toString("base64");
const skeleton = uri(source("skeleton"));
const motion = uri(source("motion").replace('"./skeleton.js"', JSON.stringify(skeleton)));
const data = JSON.parse(read("../../apps/extension/assets/jay/clips.json"));
const { makeRig, JOINTS, len } = await import(skeleton);
import { scholar } from "./scholar.mjs";
const api = await import(motion);
const { makeMovement, GAITS } = api;
const movement = makeMovement(makeRig(data));
assert.deepEqual(data.joints, JOINTS);
const walk = (u, value) => value ? scholar(movement, api, u) : movement.contacts(movement.pose("walk", u, 0, value), "walk", u, { ground: true });
const first = walk(0, 0.75);
for (let i = 0; i <= 480; i++) {
  const u = i / 480;
  const p = walk(u, 0.75);
  const base = walk(u, 0);
  for (const [j, name] of JOINTS.entries()) {
    assert(p[name].every(Number.isFinite));
    if (i === 480) assert(len(p[name], first[name]) < 1e-6, name + " seam");
    const parent = JOINTS[data.bones[j].parent];
    if (parent) assert(Math.abs(len(p[parent], p[name]) - len(base[parent], base[name])) < 1e-6, name);
  }
  for (const side of ["l", "r"]) {
    const ball = "ball_" + side;
    assert.deepEqual(p[ball], base[ball]);
    const [start, end] = GAITS.walk.stance[side];
    const t = u < start ? u + 1 : u;
    if (t <= end) {
      const anchor = walk(start, 0)[ball][2];
      assert(Math.abs(p[ball][1]) < 0.001);
      assert(Math.abs(p[ball][2] + GAITS.walk.stride * (t - start) - anchor) < 0.001);
    }
  }
  assert(p.hand_l[1] > p.pelvis[1] + 0.1);
}
console.log("481 walk samples passed");
if (process.argv[2]) {
  writeFileSync(process.argv[2], read("walk-study.html")
    .replace("/*SCHOLAR*/", () => read("scholar.mjs").replace("export const", "const"))
    .replace('"JAY_SKELETON"', JSON.stringify(skeleton))
    .replaceAll('"JAY_MOTION"', JSON.stringify(motion))
    .replace("/*CLIPS*/null", JSON.stringify(data)));
}
