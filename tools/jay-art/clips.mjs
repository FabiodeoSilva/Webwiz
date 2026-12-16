// Extract the movement lab's reference clips (CC0, Quaternius via KinemIQ) into the compact
// form the game ships: only the clips the lab's poses read, quaternions as int16, slow clips
// at half rate, constant joints stored once. Writes apps/extension/assets/jay/clips.json.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const html = readFileSync(`${here}source/jay-movement-lab-03.1.html`, "utf8");
const m = /const TRACKS=(\{.*?\});\n/s.exec(html);
if (!m) throw new Error("no TRACKS in the lab");
const tracks = JSON.parse(m[1]);
// Clip → keep every nth frame (the lab interpolates with slerp between them).
const KEEP = { idle: 2, walk: 1, run: 1, sprint: 1, land: 1, crouch: 2, crouchWalk: 2, carry: 2 };
const Q = 32767;
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const clips = {};
for (const [name, every] of Object.entries(KEEP)) {
  const c = tracks.clips[name];
  const idx = c.frames.map((_, i) => i).filter((i) => i % every === 0 || i === c.frames.length - 1);
  const joints = tracks.joints.length;
  // Per joint: one quaternion if it never moves, else one per kept frame.
  const q = [];
  for (let j = 0; j < joints; j++) {
    const rows = idx.map((i) => c.frames[i].q[j].map((v) => Math.round(v * Q)));
    const still = rows.every((r) => r.every((v, k) => Math.abs(v - rows[0][k]) <= 2));
    q.push(still ? rows[0] : rows.flat());
  }
  clips[name] = { duration: c.duration, times: idx.map((i) => r4(c.times[i])), t: idx.map((i) => c.frames[i].t.map(r4)), q };
}
const out = {
  source: tracks.source,
  archive_sha256: tracks.archive_sha256,
  joints: tracks.joints,
  bones: tracks.bones.map((b) => ({ parent: b.parent, t: b.t.map((v) => r4(v)), s: b.s.map((v) => r4(v)) })),
  clips,
};
writeFileSync(`${here}../../apps/extension/assets/jay/clips.json`, JSON.stringify(out) + "\n");
console.log(Object.keys(clips).join(" "), JSON.stringify(out).length, "bytes");
