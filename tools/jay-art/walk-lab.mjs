// node tools/jay-art/walk-lab.mjs Jay-Walk-V2.html (Node 22.13+)
// Bundle the same local game modules into an offline study. No runtime loader.
import { readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import assert from "node:assert/strict";
import { scholar } from "./scholar.mjs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const sources = {};
const imports = {};
const modules = {};
for (const name of ["skeleton", "motion", "walk", "driver", "look"]) {
  const src = stripTypeScriptTypes(read("../../packages/render/src/jay/" + name + ".ts"));
  const exports = Array.from(src.matchAll(/^export const (\w+)/gm), m => m[1]);
  sources[name] = "const " + name + " = (() => {\n" + src
    .replace(/^import \{([^}]+)\} from "\.\/(\w+)\.js";/gm, "const {$1} = $2;")
    .replace(/^export const /gm, "const ") + "\nreturn {" + exports.join(",") + "};})();";
  if (name !== "look") {
    const code = src.replace(/"\.\/(\w+)\.js"/g, (_, dep) => JSON.stringify(imports[dep]));
    imports[name] = "data:text/javascript;base64," + Buffer.from(code).toString("base64");
    modules[name] = await import(imports[name]);
  }
}
const data = JSON.parse(read("../../apps/extension/assets/jay/clips.json"));
const { makeRig, len, JOINTS } = modules.skeleton;
const { makeWalk, walkFoot } = modules.walk;
const rig = makeRig(data);
const walk = makeWalk(rig);
assert.deepEqual(data.joints, JOINTS);
const styles = ["neutral", "curious", "confident", "playful"];
let maxError = 0, maxSlip = 0, count = 0;
for (const style of styles) for (const intensity of [0, 1, 1.35]) for (const pace of [0.45, 1, 1.5]) {
  const at = u => walk(u, { style, intensity }, pace, 1.3);
  const first = at(0);
  for (let i = 0; i <= 480; i++) {
    const u = i / 480;
    const p = at(u);
    count++;
    for (const [j, n] of JOINTS.entries()) {
      assert(p[n].every(Number.isFinite));
      if (i === 480) assert(len(p[n], first[n]) < 1e-7);
      if (j < 2) continue; // pelvis translation relative to the root is animated.
      const b = data.bones[j];
      maxError = Math.max(maxError, Math.abs(len(p[n], p[JOINTS[b.parent]]) - Math.hypot(...b.t)));
    }
    for (const side of ["l", "r"]) {
      const { t, heel, planted } = walkFoot(u, side);
      const ball = p["ball_" + side];
      assert(Math.min(ball[1], p["ball_leaf_" + side][1]) >= -1e-8);
      if (!planted) continue;
      const heelZ = ball[2] - 0.19 * Math.cos(heel);
      maxSlip = Math.max(maxSlip, Math.abs(heelZ + t * 1.4 - 0.256), Math.abs(ball[1] - 0.19 * Math.sin(heel)));
    }
  }
}
assert(maxError < 1e-6 && maxSlip < 1e-6);
console.log({ count, maxError, maxSlip });
const movement = modules.motion.makeMovement(rig);
// Keep the original lab matching the shipped reference poses, including
// non-walking actions. The driver applies V2 separately.
const fixtures = JSON.parse(read("../../packages/render/test/fixtures/jay-lab-poses.json"));
for (const c of fixtures) {
  const pose = movement.pose(c.id, c.u, c.t, 0.75);
  const p = movement.alignAction(movement.contacts(pose, c.id, c.u, c), c.id, c.u);
  for (const n of JOINTS) assert(len(p[n], c.pose[n]) < 0.003, c.id + " " + n);
}
const speeds = () => ({ walkSpeed: 220, runSpeed: 290, sprintSpeed: 420, jumpSpeed: 720, maxFallSpeed: 1100 });
for (const style of styles) {
  const driver = modules.driver.createJayDriver(movement, speeds, { style });
  const run = () => Array.from({ length: 241 }, (_, n) => {
    const vx = Math.min(1, n / 40, (240 - n) / 40) * 155;
    const f = driver.step({ contact: "ground", side: 0, vx, vy: 0, facing: 1, posture: "stand", locomotion: "walk", carrying: false, airJumpsLeft: 1, dropping: false, climb: null, ledge: null }, 1 / 60);
    assert(JOINTS.every(j => f.pose[j].every(Number.isFinite)));
    return [f.motion, f.lean, f.pose.Head];
  });
  const trace = run();
  assert(trace[30][1] > 0 && trace[230][1] < 0 && trace[100][0] === "walk");
  driver.reset();
  assert.deepEqual(run(), trace);
}
if (process.argv[2]) {
  const svg = read("../../apps/extension/assets/jay/jay-profile.svg");
  const js = [ ...Object.values(sources), scholar.toString().replace(/^/, "const scholar = "),
    "const data = " + JSON.stringify(data) + ";",
    "const svg = " + JSON.stringify(svg).replaceAll("<", "\\u003c") + ";"
  ].join("\n");
  writeFileSync(process.argv[2], read("walk-lab.html").replace("/*GAME*/", () => js));
}
