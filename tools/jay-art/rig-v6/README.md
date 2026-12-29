# Jay V6 • Technical and artistic review

**Decision — review candidate.** Keep V5 and the extension intact. The strongest gain is in the thigh and hem relationship in high flexion. The biggest unresolved art issue is hand readability when a sleeve overlaps the head, body or opposite sleeve. I would review the folded arms, squat and hang at game size before authoring cycles.

## Reproduce and inspect

Run these commands from the repository root or the extracted archive with Node 24.24.

```sh
node tools/jay-art/rig-v6/verify.mjs
node tools/jay-art/rig-v6/build.mjs Jay-Rig-V6.html
```

Open the resulting standalone HTML locally in Chromium. No runtime network, package installation or server is required. For browser validation run the contents of `tools/jay-art/rig-v6/audit.js` in the page console and call `auditJay(50)` with all layers visible. The test resets the studio to neutral. Save any edits first.

1. Select **26 Deep crouch**, then **V5 / V6 · compare**. Both use the same input angles. V5 has no scapular travel or V6 corrective channels. The reference uses the V5 solver and SVG skin. The V4 and original SVG views are fixed rest references.
2. Use **Clean view** for painted art. Switch to Anatomy, X-ray, Costume, Silhouette or 220 px preview. Each sheet fits its panels individually except paired crops. The preview fixes scale to 220/1143 CSS px per unit. For measurement, return to the editable artwork view.
3. Click a control or choose it in the hierarchy. FK dragging swings a child around its parent. In IK mode, move wrist and ankle rings. The pelvis, balance and root handles translate the character in IK. The angle slider edits local rotation. Shift the scapula using the shrug and reach channels.
4. Under Pin targets, check a wrist or ankle, then move the pelvis a short distance. A pin holds endpoint position and orientation within reach. The editor displays residual error when a target exceeds limits. The ankle pivot selector changes the material pivot without moving the opposite leg. Unpin the active foot when editing its roll.
5. Change the face preset and tune the face sliders. The body, clothing and face controls are saved with the pose. Browser-local storage can vary by file location. JSON is portable. Pan on empty space, wheel to zoom and Fit to restore framing.
6. To inspect a corrective, turn on Corrective influence. Blue indicates smaller displacements and warmer points indicate larger differences from the base warp. Selected weights displays base influences. The two views answer different questions. Collision markers flag projected chain crossings. The green support interval comes from near-floor outline samples. The mass marker uses segment estimates, without dynamic simulation.
7. Secondary response is optional. Set secondary to 1, change time from 0 to 2 seconds, and compare the tip, badge, cuffs and hem under different stiffness, damping and gravity settings. The response is sampled from rest at 120 Hz for reproducibility. It is a control study without a live history of movement.

## Five revision passes

| Pass | Failure seen | Change | Visual retest |
|---|---|---|---|
| 1 · Anatomy | V5 kept its shoulder socket fixed in overhead poses. New shoulder travel initially shifted both hands during crawl. | Added translating scapulae, independent clavicles, construction volumes, spine compression and separate arch nodes. Kept shoulder automation at zero in the floor-supported crawl. | Checked rest, seated, knee raise, overhead, squat, hang and crawl in the anatomical overlay. |
| 2 · Skin | Blended ankle points pinched on roll. The upper arm showed through a partly transparent folded sleeve. | Interpolated the sock around the ankle and added a rounded upper sleeve behind the folding cuff. Made its support opaque earlier. | Inspected angle crops and isolated limbs. The impact is clearest near 60° elbow bend. |
| 3 · Costume | The straight V5 hem followed torso lean and masked thigh direction. | Subdivided long lines, including implicit closing seams. Applied one warp to fill, outline, flame artwork and mask. Folds use hip elevation, torso flexion and pressure. | Paired the two skins in the squat, sit, high knee, fold and crawl. The seat needed a separate rear limit. |
| 4 · Appeal | Seated fabric crossed the inferred seat. Smile and surprise were hard to distinguish under the mustache. | Added a seat bound, lifted the mustache with smile and differentiated open-mouth shapes. Adjusted arm positions for visibility. | Compared the 13 faces and all 40 silhouettes. The profile still merges the two arms in several poses. |
| 5 · Regression | Two-foot stances showed gaps up to about 17 units. The crawl cuff extended beyond the hand plane. Some displayed hem handles stayed behind the bent robe. | Matched sole heights with per-leg IK, capped sleeve paths near ground and applied the garment warp to marker positions. Replaced repeated DOM arc-length sampling in the outline test with subdivision of the solved curves. | Rechecked five views per authored study, 50 seeded variants, sweeps and browser interaction. |

## Technical scope

The authoritative V6 solve uses local SVG coordinates before the outer artwork translation. Axes point right and down. Joint offsets are stored in the hierarchy JSON. Neutral torso pivots follow the original art. Hidden anatomy is inferred. Capsule volumes are construction guides. The profile is two-dimensional and has no hidden 3D model.

The pipeline is pose → joint limits and IK → optional secondary offsets → solved transforms → weighted curves → corrective warps → SVG. V6 retains the angle-based adapter for the existing 28-joint reference. No new game driver or movement data is installed. The V5 comparison lives in a separate namespaced drawing.

- **62 nodes.** The core limbs have fixed lengths. Scapular translations and three axial translations allow shoulder travel and torso compression. The hand has palm, grouped fingers and thumb. Knee caps and rib-cage volumes use the existing knee and thoracic transforms.
- **86 bound paths, 3,836 point entries.** Counts include handles and mask curves. The archived bind weights sum to one within 2.23 × 10⁻¹⁶. The source SVG is included. The cheek, lip overrides, pleats, upper sleeve support and backing geometry have procedural definitions in skin.mjs.
- **Symmetry.** The far side uses the near-side limb paths and stroke styles. Horizontal bind offsets are 34 for the arm and 44 for the leg. Both shin seams are 57 units wide. Brightness is 89% on the far side. The original asymmetric drawing remains in Source SVG.
- **Fabric.** A single profile garment combines front and back panels. The more elevated thigh drives the common edge, with adjustable near and far influence. The two thighs do not have fully independent occluding skirt meshes. Fold depth, gravity, seat height, manual panel rotations and the torso angle shape the result.
- **Secondary response.** The same damped response drives weighted accessory offsets, with independent rotation controls. Opening the response editor does not play an action. Star rotation, gaze and cheek offsets are scalar channels separate from the bone tree.

## Verification results

| Check | Observed result | Scope |
|---|---|---|
| FK and symmetry | Maximum drift 1.28 × 10⁻¹³ units, paired difference 2.28 × 10⁻¹³ or less | 2,000 deterministic configurations, fixed segments only |
| IK round trips | Maximum endpoint error below 5 × 10⁻¹³ units | 160 preset endpoints, targets derived from FK |
| Pin movement | Worst sampled error below 0.000001 units | Four reachable pin tests with root translated by (3, 4) |
| Pivot isolation | Opposite ankle stayed fixed | Heel, ball and toe in a crouch |
| Terrain | Ankle target and orientation errors below 10⁻⁹ | Flat, 24-unit step and ±12° orientation. These are solver tests, not an automatic terrain collision system. |
| Landmark coverage | 0 misses in 2,610 checks | 29 group-level fill or stroke tests × 90 poses. Occlusion and exact anatomical centring are separate. |
| Ground snap | Maximum absolute residual 0.000611 units across grounded authored studies | Lowest hand, shin or shoe contour, excluding outer stroke. Hanging is deliberately raised. |
| Costume clearance | Smallest sleeve clearance 1.31 units, smallest lining clearance 40.80 | Centreline bounds in the 40 studies. Outer ink may cross the guide. |
| Intersections | No strict sampled self-crossings on the tested outlines | 40 studies, 50 seeded poses and 238 sweep samples. Main sleeve, hand, foot and robe-body contours only. Sampling can miss tiny loops or touching curves. |
| Projected crossings | 26 authored, 52 randomized | Overlap across depth layers is often intentional. These flags are not full cloth collision detection. |
| Sweep continuity | Largest point step 20.75 units at elbow −60° | 3° increments across shoulder, elbow, knee and ankle. This measures displacement, without guaranteeing continuity of derivatives. |
| Numerical health | No nonfinite paths in the sampled whole poses | Checked solved path strings and finite transforms. No proof against every degenerate curve. |
| Editor timing | 5.2 ms median, 15.3 ms 95th percentile | 75 synchronous updates with SVG bounds in headless Chromium. Excludes final compositing, optional overlays and device variation. |
| FK timing | About 100 microseconds per solve | Node 24, 10,000 runs on this host |
| Interaction | No uncaught page errors | 17 display modes, drag in both modes, mode switching, history, save/load, export/import including a pin and face preset |

**Projected area is a diagnostic.** The main sleeve endpoint polygon ranges from approximately 27,687 to 42,923 square units in the elbow sweep. This excludes the supporting upper sleeve. The shin polygon holds at 5,727.5 and the foot spans approximately 13,232–13,596 in the ankle sweep. These are 2D endpoint polygons. They cannot establish physical volume conservation. The elbow transition deserves the closest visual review. For the video, six isolated 90-sample manipulations are held briefly at the limit and then reviewed in reverse at 60 fps. The video frame rate is independent of the interactive benchmark.

## Artistic review at profile scale

The following are visual judgments, not automated scores. I reviewed the finished drawing, anatomy, skeleton, garment isolation and black silhouette in each row. The static samples have no momentum or support physics. A readable action pose can project its mass beyond its planted foot.

| Study | Projected crossings | Main observation |
|---|---:|---|
| 01 Neutral | 0 | Strong model match. Single profile hides much of the rear arm. |
| 02 Relaxed | 0 | Asymmetric elbows soften the stance. The badge still competes with the wrist. |
| 03 Forward shift | 0 | Chest leads clearly. Keep the hip shift restrained on flat feet. |
| 04 Backward shift | 0 | Back tilt reads, though the front sleeve can look heavy. |
| 05 Single-leg balance | 0 | The arms counterbalance the raised leg. The heel needs a clearer gap. |
| 06 On toes | 0 | The lifted heel is visible. Both shoes overlap strongly. |
| 07 On heels | 0 | The upturned sole is clear. Wrist overlap reduces negative space. |
| 08 Wide stance | 1 | The long base reads well. The symmetrical arm spread looks posed. |
| 09 Horizontal arms | 0 | The forward line reads. The two hands merge at small size. |
| 10 Overhead | 0 | Shoulder travel now helps the reach. Cuff overlaps the face. |
| 11 Folded arms | 1 | The two sleeves collapse into a compact mass. The crossed forearms are ambiguous. |
| 12 Elbow flexion | 1 | Good rounded elbow. The internal sleeve line is visually busy. |
| 13 Forward reach | 0 | Staggered hands suggest reach. The badge cuts across the sleeve. |
| 14 Backward reach | 0 | Clear opposing arm shapes. The far hand remains tucked in. |
| 15 Reach down | 1 | Fingertips approach the ground. The hand and shoe silhouettes converge without a planted grip. |
| 16 Hands on hips | 0 | The elbow flare is visible. Hands on hips remain ambiguous in profile. |
| 17 Shrug | 2 | Raised shoulders convey the shrug. The far cuff almost disappears. |
| 18 Shoulder elevation | 0 | Good upward shoulder movement. The near hand disappears against the hat. |
| 19 Forward fold | 0 | Torso and falling arms read. The robe still simplifies the waist. |
| 20 Lean back | 1 | Chin and chest communicate extension. The rear wrist is hard to see. |
| 21 Compressed | 1 | The head sinks toward the collar. Compression is subtle at game size. |
| 22 Extended | 1 | A tall line runs through the toes. The hand overlaps the brim. |
| 23 C-curve | 3 | The arc reads strongly, with a dense upper silhouette. |
| 24 S-curve | 0 | The opposing bends are clearer in the control overlay than in the robe. |
| 25 Shallow crouch | 1 | The knee bend is understated. The feet remain planted. |
| 26 Deep crouch | 1 | The waist gathers. The cuff still dominates the forward silhouette. |
| 27 Full squat | 1 | The low base reads, though most of the knees are under the robe. |
| 28 Seated | 1 | The hem responds to the seat plane. With the guide off, the invisible seat weakens the pose. |
| 29 Kneeling | 1 | The rear knee and slipper read. There is little room between outlines. |
| 30 High knee | 0 | The lifted leg now pushes the ornament upward. The exact knee centre is obscured. |
| 31 Forward extension | 1 | The extension reads. Watch the ankle where the sock enters the shoe. |
| 32 Backward extension | 2 | Strong counterpose. The rear heel and trailing hem are close. |
| 33 Contact | 1 | The two feet separate. The profile overlap compresses the upper thighs. |
| 34 Passing | 1 | The free shoe clears the floor. The leg passing behind still loses definition. |
| 35 Running extension | 1 | Strong limb separation. This is a single extension study, without a flight trajectory. |
| 36 Anticipation | 1 | Clear rear arm direction. The cuff intersects the robe silhouette. |
| 37 Landing | 0 | Forward hands counterbalance the low torso. Fingers merge on the far side. |
| 38 Crawl | 1 | Hands and knees meet the floor. The rear cuff crowds the near wrist. |
| 39 Kick | 0 | Clear high foot. A little more space at the thigh would improve the kick. |
| 40 Ledge hang | 1 | The elevated hands meet the hat silhouette. No ledge or grip constraint is simulated. |

## Approval targets

| Category | Review / 10 | Target / 10 |
|---|---:|---:|
| Anatomical credibility | 7 | 9 |
| Skeleton alignment | 8.5 | 9.5 |
| Limb symmetry at bind | 10 | 10 |
| Shoulder deformation | 8 | 9 |
| Elbow deformation | 7 | 9 |
| Knee deformation | 8 | 9 |
| Foot articulation | 7.5 | 9 |
| Costume deformation | 7.5 | 9 |
| Facial expressiveness | 7 | 9 |
| Silhouette readability | 7 | 9 |
| Character appeal | 7.5 | 9 |
| Rig usability | 8 | 9 |
| Production readiness | 7 | 9 |

**Recommended next changes.** Draw profile-specific hand shapes for gripping and folded arms. Add a front/back occlusion switch for the cuff in overhead poses. Separate the two skirt edges where the foot passes behind the knee. Verify these changes at 220 px and test contact under moving terrain before merging. Action cycles remain paused.

## Research and design decisions

- [Disney Animation · A Hybrid Approach to Facial Rigging](https://media.disneyanimation.com/uploads/production/publication_asset/52/asset/hybridFacialTalk.pdf#page=1) — Combine coordinated face presets with per-feature overrides.
- [Pixar · Inside Out 2 character rig challenges](https://graphics.pixar.com/library//InsideOut2Rig/paper.pdf#page=2) — Adapt controls to unusual character proportions. The original paper URL may redirect to the Pixar library.
- [DreamWorks · Fast and Deep Deformation Approximations](https://research.dreamworks.com/wp-content/uploads/2018/08/Rig_Approximation-Edited.pdf#page=1) — Benchmark the underlying solve separately from the drawing pipeline. The implementation uses deterministic formulas.
- [CGWORLD Japan · Lasengle cel-shaded character design interview](https://admin.cgworld.jp/special-feature/202610-lasengle.html) — Evaluate clothing interference and profile-specific hand and face shapes against the design.
- [Toon Boom Harmony · Deformers](https://docs.toonboom.com/help/harmony-20/premium/getting-started/deformation.html) — Warp the curve handles, contour and clipped ornament together.
- [Spine · Weights](https://us.esotericsoftware.com/spine-weights) — Use graded local weights and make them inspectable.
- [Live2D · Parent and child keyforms](https://docs.live2d.com/en/cubism-editor-manual/keyform-parent-chilid-relation/) — Keep fine facial changes beneath the head transform.
- [Blender · Grease Pencil armatures](https://docs.blender.org/manual/nl/5.0/grease_pencil/modifiers/deform/armature.html) — Separate the guide skeleton from the weighted drawing.
- [Godot · Open 2D skeleton demo](https://github.com/godotengine/godot-demo-projects/blob/master/2d/skeleton/README.md) — Use an inspectable hierarchy and independent rest geometry.
- [Animation Mentor · Building appealing character poses](https://www.animationmentor.com/blog/tutorial-building-appealing-character-poses-for-animation/?et_blog=) — Evaluate silhouette, action line and counterpose separately from numeric validation.
- [Blender Rigify · Limbs](https://docs.blender.org/manual/ru/dev/addons/rigify/rig_types/limbs.html) — Separate heel, ankle and toe pivot operations.
- [Autodesk Maya · Pose-space deformation](https://help.autodesk.com/view/MAYAUL/2026/ENU/?guid=GUID-00699C13-8CA1-450C-937D-57C7B3DFD8C6) — Use joint-angle combinations for corrective responses at articulation limits.
- [Spine · Mesh deformed arms](https://esotericsoftware.com/forum/d/9149-mesh-deformed-arms) — Inspect the elbow at intermediate angles for inside pinching.
- [Spine · Rigging new poses](https://tr.esotericsoftware.com/blog/Rigging-new-poses-tutorial) — Test clothing geometry in non-neutral poses.

All artwork derives from the project's Jay profile. The external material informed the technical approach and review criteria. No third-party character frames or studio rigs were imported.
