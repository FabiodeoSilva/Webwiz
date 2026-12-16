# Jay's art and motion

Jay, the player's wizard, is posed live every drawn frame. Nothing is baked.

- **Motion:** `packages/render/src/jay/`, a port of the movement lab (`source/jay-movement-lab-03.1.html`).
  - `skeleton.ts`: clips, slerp, forward kinematics and gait blending.
  - `motion.ts`: every motion's pose and the world pass (feet on the floor, hands on ledges, the wall).
  - `driver.ts`: picks the lab's motion from the wizard's state in `sim`, with the lab's cross-fades.
- **Look:** `look.ts` draws Jay's own vector rig (`apps/extension/assets/jay/jay-profile.svg`) from the skeleton. It is a port of the walk V4 generator (`source/build_walk.py`):
  - IK legs and slippers;
  - sleeves bent at the elbow;
  - cloth, hat tip and badge sway.

  Everything is drawn in our document layer.
- **Shipped data:** `apps/extension/assets/jay/clips.json` and the SVG, both inlined in `game.js` (Rule 12).

## Regenerating

- `node tools/jay-art/clips.mjs` writes `clips.json` from the lab's clips.
- `node tools/jay-art/golden.mjs` samples the lab headless with Playwright. It writes `packages/render/test/fixtures/jay-lab-poses.json`, the reference that `jay-motion.test.ts` holds the port to (3 mm).

Run both again whenever the lab changes.

## Credits

- **Motion clips:** Quaternius Universal Animation Library, retargeted and cleaned by KinemIQ. Licensed CC0 1.0. The archive hash is in `clips.json`.
- **Jay's art, the walk generator and the movement lab:** made for Web Wizard by the owner.
