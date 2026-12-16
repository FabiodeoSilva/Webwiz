// The movement lab's own poses for a few motions and phases, with the surroundings its
// contact pass saw: the reference the TypeScript port is tested against
// (packages/render/test/fixtures/jay-lab-poses.json).
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");
const here = fileURLToPath(new URL(".", import.meta.url));
const CASES = { idle: [0.1, 0.5], walk: [0, 0.3, 0.6, 0.85], run: [0.2, 0.7], sprint: [0.4], crouch: [0.5], crouchwalk: [0.3], slide: [0.5], jump: [0.15, 0.4, 0.7, 0.9], double: [0.45], wallslide: [0.3], hang: [0.5], climb: [0.3, 0.6, 0.9], walljump: [0.25], drop: [0.4], brake: [0.4], throw: [0.46] };
const b = await chromium.launch();
const page = await b.newPage();
await page.goto(pathToFileURL(`${here}source/jay-movement-lab-03.1.html`).href);
const out = await page.evaluate((cases) => {
  const r = [];
  for (const [id, us] of Object.entries(cases)) {
    const m = MOTIONS.find((x) => x.id === id);
    for (const u of us) {
      const t = u * m.duration;
      const s = preview(id, t);
      const p = movement.finalPose(id, s.u, t, 0.75, s);
      const ledge = s.ledge && !s.ledge.oneway ? { z: ((s.ledge.edge ?? s.ledge.x) - s.x) * s.facing, top: s.ledge.top - s.y } : null;
      r.push({ id, u: s.u, t, ground: s.ground, ledge, wallZ: s.wall ? 0.47 : null, floorBelow: -s.y, pose: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.map((x) => Math.round(x * 1e4) / 1e4)])) });
    }
  }
  return r;
}, CASES);
await b.close();
writeFileSync(`${here}../../packages/render/test/fixtures/jay-lab-poses.json`, JSON.stringify(out) + "\n");
console.log(out.length, "poses");
