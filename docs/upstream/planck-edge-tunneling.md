# Upstream issue draft: Planck.js edge tunneling

Drafted for the Planck.js issue tracker (F0 week 6, answer 2). Not filed: the owner may file it as written. Our one-way rule and its post-step sweep (`packages/sim`) don't depend on a fix.

---

**Title:** Bullet box passes through a static two-sided Edge when its corner crosses the edge's end vertex

**Planck version:** 1.5.1 (Node 22, also seen in Chromium)

**What happens**
A fast dynamic box with `bullet: true` hits a static two-sided `Edge` near one of the edge's end vertices. It passes straight through the edge and keeps falling, even though its centre ends up over the edge's span. No other fixtures are involved.

**Minimal reproduction**
```js
import { World, Edge, Box, Vec2 } from "planck";

const EDGE_Y = 363.19091796875;
const world = new World({ gravity: Vec2(0, 62.5) }); // y points down
world.createBody().createFixture(new Edge(Vec2(8.25, EDGE_Y), Vec2(12.68212890625, EDGE_Y))); // static, two-sided

const box = world.createBody({ type: "dynamic", bullet: true, position: Vec2(6.806084375, 362.07393046875) });
box.createFixture(new Box(0.15625, 0.25), { density: 1, friction: 0.4 });
box.setLinearVelocity(Vec2(37.88861141556919, 21.875)); // 43.75 m/s, 30° below horizontal, toward the edge's start
box.setAngularVelocity(6);

for (let i = 0; i < 5; i++) {
  world.step(1 / 60, 8, 3);
  const p = box.getPosition();
  console.log(`step ${i}: centre (${p.x.toFixed(4)}, ${p.y.toFixed(4)}), ${p.y > EDGE_Y ? "BELOW the edge" : "above the edge"}`);
}
```

Output:
```
step 0: centre (7.4376, 362.4559), above the edge
step 1: centre (8.0690, 362.8552), above the edge
step 2: centre (8.7005, 363.2718), BELOW the edge
step 3: centre (9.3320, 363.7059), BELOW the edge
step 4: centre (9.9635, 364.1573), BELOW the edge
```

**Expected:** the box stops on the edge, or bounces off it. Its centre is at x 8.70, inside the edge's span [8.25, 12.68], so it is not sliding past the end.

**How often:** we swept the start height in steps of 0.0003 (400 heights) at five angular velocities (−6 to 6 rad/s), 2,000 runs in all. In 65 of them the centre crossed the edge within its span. The failures cluster where the box's lowest corner passes within about 0.003 of the edge's start vertex.

**What we think happens (not verified inside Planck):** at the time-of-impact pose, the box's lowest corner is at the edge's end vertex. Edge-vs-polygon collision clips the box's bottom face to the edge and keeps fewer than two points, so the manifold at that pose is empty. The TOI contact is skipped for the step. By the next step the centre is already below the edge, and the two-sided edge then pushes the box down instead of up.

**Workaround:** we handle it in our own wrapper. After each step, a box that was over the edge's span and above it, and is now below it, is put back on the edge. We would prefer not to need this. We haven't checked whether Box2D 2.4.x itself behaves the same way.
