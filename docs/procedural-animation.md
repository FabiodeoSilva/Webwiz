# Procedural animation for Jay

Work on one requested action at a time on `codex/procedural-animation`. Start with a stick figure drawn from Jay's own joints. The point of the preview is to see weight transfer, contact and timing without the robe or hat hiding the motion.

## Before posing an action

1. Look up the specific action online. Find a side view that shows the whole body, including the supporting foot or hand. Check what the game already does in [motion.ts](../packages/render/src/jay/motion.ts) and [driver.ts](../packages/render/src/jay/driver.ts).
2. Record the source, creator, URL, timestamps or frame numbers, frame rate if known, and reuse terms. For observation-only footage, describe the mechanics and author original poses. For direct keyframe reuse, use material supplied for adaptation or covered by a suitable license and keep any required attribution.
3. Mark the moments where support changes, the body reverses direction or an object makes contact. Track pelvis height, torso angle, limb paths and which joints must stay planted. Preserve the observed spacing between beats when converting time to normalized progress. For a cycle, check the wrap back to the first pose.

## From reference to the game

- Use the parent links and joint positions in [skeleton.ts](../packages/render/src/jay/skeleton.ts). For a side view, project forward z to screen x and up y to negative screen y. Distinguish near and far limbs and show the ground line.
- Use the simulation's position, velocity and contacts. Drive the pose from the relevant event or movement phase. Keep anticipation responsive and align the visible contact with the gameplay event. If the event is missing, flag that gap before changing gameplay.
- Use the existing limb solver to hold contact targets, keep bone lengths fixed and avoid elbow or knee flips. Check arcs during free motion and let trailing limbs settle after the torso.
- Scrub the stick figure through entry, contact, release and recovery. Check both facings, slow playback, normal speed, interruptions and the final [costumed rendering](../packages/render/src/jay/look.ts) at game size. Look for sliding, clipping and abrupt changes in silhouette.
- Add focused tests for timing and contacts. Run `pnpm --filter @webwiz/render test` and `pnpm --filter @webwiz/render typecheck` for renderer changes. Follow the repository verification lane before marking a PR ready.

## Reference shelf

- [John Lasseter, Principles of Traditional Animation Applied to 3D Computer Animation](https://graphics.cs.cmu.edu/nsp/course/15-464/Fall05/papers/lasseter.pdf) covers anticipation, staging, timing, arcs and follow-through.
- [David Rosen, An Indie Approach to Procedural Animation](https://www.youtube.com/watch?v=LNidsMesxSE) gives a game animation example of combining authored poses with procedural adjustments.
- [Two Bone IK](https://docs.unity.cn/Packages/com.unity.animation.rigging%400.1/manual/constraints/TwoBoneIKConstraint.html) illustrates the roles of the target and bend hint.
- [Quaternius Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) is a starting point for humanoid references. The project's [clip extractor](../tools/jay-art/clips.mjs) identifies the existing lab clips as CC0 from Quaternius via KinemIQ. Verify the terms of each new clip separately.
