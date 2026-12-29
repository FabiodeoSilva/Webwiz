# Jay / Profile rig 05

**Review status** · Static rig candidate for art approval. The extension still uses its existing renderer. All changes live under `tools/jay-art/rig-v5`. No animation clips, movement tuning or physics changed.

## Inspect the rig

From the repository root with Node 24, run the following commands.

```sh
node tools/jay-art/rig-v5/verify.mjs
node tools/jay-art/rig-v5/build.mjs Jay-Rig-V5.html
```

Open the HTML locally in Chromium. Choose **Neutral**, set opacity to 100%, then switch between Source SVG, V4 renderer and Fitted skin. The first two show a fixed reference at rest. Switching to them resets the editable pose to neutral. The red reference always shows the raw rest projection. To inspect the legs without occlusion, choose Near leg or Far leg under Isolation and turn off Depth shading. Turn the fitted skeleton back on after Clean view.

Drag wrist and ankle rings in IK mode. In FK mode drag a child around its parent. Click a joint or use the hierarchy to select a local angle, then use the slider. Root and Balance translate the whole drawing. Choose an ankle in the tree to change its rotation pivot. Use To floor after edits. The floor check uses the full rig and moves its lowest support to the guide. Zoom at the pointer, drag blank space to pan and use Fit to reframe. Select a bone before enabling Selected weights. Angles and positions are saved in exported JSON. Save and Load use browser-local storage.

## What made the far leg thinner?

The source near shin ends at x = 174 and 231. The far shin ends at 225 and 266. The x spans at the sock line are 57 and 41 units, a **28.1% reduction** relative to the near leg. The sock tops also differ, 60 versus 41 units. These are path coordinates before stroke. In the original artwork the far slipper ends 6 units higher. Only the near arm is drawn. The live V4 renderer also generates geometry procedurally, so these source measurements alone cannot explain every V4 frame.

The fitted variant reuses the foreground geometry and stroke styles on both sides. The far arm is offset 34 units and the far leg 44 units. Their brightness is 89%. Drawing the near limb last hides part of the other one. The complete outlines match when isolated. This intentionally changes the original far silhouette. The unmodified SVG remains available.

| Rest measurement | Near | Far |
|---|---:|---:|
| Shin at sock line | 57 | 57 |
| Sock top | 60 | 60 |
| Shin / slipper stroke | 7.4 / 8.7 | 7.4 / 8.7 |
| Leg bounds incl. thigh, before stroke | 187.29 × 345 | 187.29 × 345 |
| Arm bounds before stroke | 210 × 405.19 | 210 × 405.19 |
| Upper arm / forearm lengths | 129.19 / 135.34 | 129.19 / 135.34 |
| Thigh / shin lengths | 134 / 143 | 134 / 143 |

## Alignment and scale

Local SVG coordinates exclude the outer +26 x translation. Positive y points down. One unit corresponds to 220/1143 px at the game's 220 px profile height. The sole centreline is y = 1166. The outer stroke reaches approximately 1170. The shoulder, head hinge and hat brim use authored pivots. Elbow, pelvis, hidden thigh and knee placement are design estimates under loose cloth. The authored leg group anchor at y = 925 is a drawing pivot. The fitted knee centre lies 30 units lower.

The following comparison uses the unmodified 28-joint rest pose at the game's world scale. V4 already adapts this input with separate drawing logic. The offsets quantify the mismatch from directly placing that source on Jay. They are **not** measured V4 rendering errors. Fitted bind positions equal the chosen anchors by construction. Independent checks below measure containment and contact.

| Landmark | Raw x,y rounded | Fitted x,y | Separation at 220 px |
|---|---|---|---:|
| Head endpoint → skull | 302,628 | 237,282 | 67.82 px |
| Near shoulder | 265,741 | 205,497 | 48.35 px |
| Near elbow | 246,812 | 212,626 | 36.41 px |
| Near wrist | 269,882 | 231,760 | 24.53 px |
| Near hip | 263,888 | 205,821 | 17.11 px |
| Near knee | 313,1009 | 205,955 | 23.29 px |
| Near ankle | 301,1147 | 205,1098 | 20.85 px |
| Near ball | 345,1170 | 266,1166 | 15.26 px |

## Three revision passes

1. **Rest proportions.** The initial symmetrical copy fixed the far leg width but exposed a square cap where the existing shin met the newly drawn thigh. The first stress sheet showed that seam in the seated and deep crouch studies.
2. **Bend support.** Rounded the upper shin and added an overlapping thigh fill above the outline. A second sleeve shape supports the upper arm while the cuff folds around the elbow from 35° to 85°. The sharply flexed pose reads more clearly. The arm still covers some chest detail and the broad cuff can mask the fingers.
3. **Support and verification.** Calibrated the two foot contacts in the crouch from a 26.45-unit difference to zero. After adjusting the crawl, the near hand gap went from 36.81 to 0.03 units and both knee contacts are within 0.02 units at two-decimal precision. Rounded shin cubics now appear in the editable weight inspection data. The last cubic revision changed the reported crawl gap slightly.

## Validation

Chromium rendered all 20 studies and three alternates with skin and overlay. All 29 sampled landmarks per pose fell in their assigned skin group or stroke, including occluded geometry. This tests point coverage, not the centre of each painted cross-section. All 92 reachable IK round trips returned within 4.3 × 10⁻¹³ units. Maximum fixed-length drift was 1.43 × 10⁻¹³ units or less. Ground snap residual was at most 0.000245 units across 22 grounded studies. The hanging study is deliberately raised.

The centreline check reported 12 near/far crossings. They occur between distinct depth layers. A separate test sampled the two sleeve, two hand, two foot and robe body outlines at approximately six-unit intervals. No strict self-crossings were found in those sampled outlines. This check can miss tiny loops, tangencies, decorative paths and collisions between layers. Distances exclude stroke thickness. The table reports the lowest support, so an elevated second foot can coexist with zero residual. Per-limb values appear in the measurements JSON.

| Study | Lowest gap (units) | Bone crossings | Sampled outline hits | Missed landmarks |
|---|---:|---:|---:|---:|
| 01 Neutral | 0.0000 | 0 | 0 | 0 |
| 02 Arms horizontal | 0.0000 | 0 | 0 | 0 |
| 03 Overhead | 0.0000 | 0 | 0 | 0 |
| 04 Elbow flexion | 0.0000 | 3 | 0 | 0 |
| 05 Forward reach | 0.0000 | 0 | 0 | 0 |
| 06 Deep crouch | 0.0000 | 1 | 0 | 0 |
| 07 Seated | 0.0000 | 0 | 0 | 0 |
| 08 Kneeling | 0.0002 | 1 | 0 | 0 |
| 09 Balance | 0.0000 | 0 | 0 | 0 |
| 10 High knee | 0.0000 | 0 | 0 | 0 |
| 11 Leg extension | 0.0000 | 1 | 0 | 0 |
| 12 Forward fold | 0.0000 | 0 | 0 | 0 |
| 13 Lean back | 0.0000 | 1 | 0 | 0 |
| 14 Head pitch | 0.0000 | 0 | 0 | 0 |
| 15 Contact and pass | 0.0001 | 1 | 0 | 0 |
| 16 Load and land | 0.0000 | 1 | 0 | 0 |
| 17 Crawl | 0.0000 | 1 | 0 | 0 |
| 18 Kick | 0.0000 | 0 | 0 | 0 |
| 19 Ledge hang | 118.9404 | 1 | 0 | 0 |
| 20 Extreme reach | 0.0002 | 1 | 0 | 0 |
| 21 Head down | 0.0000 | 0 | 0 | 0 |
| 22 Passing | 0.0002 | 0 | 0 | 0 |
| 23 Landing | 0.0000 | 0 | 0 | 0 |

## Binding and retargeting

The source audit covers 74 paths including masks. Parsing expands quadratic curves into cubics, yielding 432 cubic segments and 1,397 point entries. Adaptive subdivision, the second arm and the revised leg geometry yield 86 bound paths with 3,771 point entries. Every influence list sums to one within 2.23 × 10⁻¹⁶. Entries count repeated endpoints and handles. This is vector deformation, with no raster mesh.

The source archive includes **source-audit.json** with normalized path commands, **bindings.json** with rest points and weights in path order, **hierarchy.json**, **projection.json** and **measurements.json**. The generated thigh, backing stroke and sleeve correctives are explicit functions in skin.mjs. Their shapes and the nonlinear lid and elbow adjustments are additional to the base weights.

- **Body and robe.** Chest, Mid and Lumbar blend into two cloth panels and their hem controls. Collar, Cord and Badge have separate pivots. Sleeve and coat masks follow the same weighting rules as the artwork.
- **Arms.** The shoulder cap blends into Sleeve. Elbow influence increases between y = 560 and 695. The lower sleeve transitions to Cuff. Wrist, Palm, Fingers and Thumb share the hand drawing. Fingers move as a group.
- **Legs.** The thigh follows Hip. Knee drives the shin. The sock blends into Ankle between y = 1037 and 1094. Heel, Slipper, Ball and Toe control the shoe. Heel, ball and toe pivot modes compensate by translating the root, so editing one foot can move the other.
- **Head.** Skull is a guide. Lid compresses the eye vertically. Jaw, brow, hair, mustache and goatee use the original profile curves. Crown, brim and tip deform independently.
- **Motion adapter.** `retarget(source, rest)` uses angular differences in the z/y projection. Pelvis to spine_02 drives Lumbar, spine_02 to neck_01 drives Chest and neck_01 to head_leaf drives Head. Left maps to near. Right maps to far. Upperarm, lowerarm, hand, thigh, calf, foot and ball directions drive their counterparts. Local limits apply after parent rotation. Rest against itself returned zero rotations. Root travel and timing remain external. No continuous action was authored or evaluated.

The solved hierarchy is the source of transforms. The balance marker is a translation handle. The displayed mass estimate is a weighted segment approximation. It has no physical simulation role. Layer order is fixed in profile. The high knee can disappear under the robe and the overhead hand can overlap the hat. The hanging pose has no ledge constraint. Arbitrary manual combinations can still fold cloth or put a sole below the floor. Test those cases before adopting this rig for gameplay.

## Research used for design decisions

- [Pixar rigging activity](https://sciencebehindpixar.org/pipeline/rigging/activity) and [Inside Out 2 rigging paper](https://graphics.pixar.com/library/InsideOut2Rig/paper.pdf) informed the separation between animator controls and corrective drawing behaviour.
- [DreamWorks technical abstract](https://research.dreamworks.com/wp-content/uploads/2018/07/05-pohle-abstract.done-Edited.pdf) provided production context for evaluating deformations in challenging poses.
- [Spine weights](https://us.esotericsoftware.com/spine-weights) and [elbow deformation example](https://esotericsoftware.com/forum/d/9149-mesh-deformed-arms) informed joint blending and the elbow stress check.
- [Toon Boom Harmony deformation](https://docs.toonboom.com/help/harmony-27/premium/getting-started/deformation.html), [Live2D parenting](https://docs.live2d.com/en/cubism-editor-manual/system-of-parent-child-relation/) and [Blender Grease Pencil armatures](https://docs.blender.org/manual/en/3.3/grease_pencil/modifiers/deform/armature.html) informed curve deformation, layer parenting and the separation of controls from strokes.
- [Unreal IK retargeting](https://dev.epicgames.com/documentation/en-us/unreal-engine/ik-rig-animation-retargeting-in-unreal-engine) and [Godot's open skeleton example](https://github.com/godotengine/godot-demo-projects/tree/master/2d/skeleton) informed chain mapping and independent bind proportions.

## Hierarchy and rotation limits

N denotes near and F denotes far. Rotations are local degrees, clockwise positive. Zero ranges mark translation helpers or fixed endpoints. Length is measured from the parent.

| Node | Parent | Bind x,y | Length | Range |
|---|---|---|---:|---|
| Root | — | 227, 1166 | 0.00 | 0 … 0 |
| Balance | Root | 227, 743 | 423.00 | 0 … 0 |
| Pelvis | Balance | 227, 821 | 78.00 | -28 … 28 |
| Lumbar | Pelvis | 226, 715 | 106.00 | -32 … 52 |
| Mid | Lumbar | 224, 602 | 113.02 | -28 … 42 |
| Chest | Mid | 222, 495 | 107.02 | -28 … 40 |
| Neck | Chest | 222, 409 | 86.00 | -36 … 32 |
| Head | Neck | 222, 377 | 32.00 | -48 … 40 |
| Skull | Head | 237, 282 | 96.18 | 0 … 0 |
| Jaw | Head | 259, 341 | 51.62 | -3 … 11 |
| Brow | Head | 281, 251 | 139.13 | -14 … 14 |
| Lid | Head | 290, 279 | 119.28 | -5 … 85 |
| Hair | Head | 211, 277 | 100.60 | -11 … 11 |
| Mustache | Jaw | 299, 338 | 40.11 | -12 … 12 |
| Goatee | Jaw | 283, 375 | 41.62 | -16 … 16 |
| Brim | Head | 211, 235 | 142.43 | -12 … 12 |
| Crown | Brim | 205, 180 | 55.33 | -10 … 10 |
| Tip | Crown | 145, 98 | 101.61 | -26 … 26 |
| HatEnd | Tip | 53, 78 | 94.15 | 0 … 0 |
| Collar | Chest | 222, 440 | 55.00 | -8 … 8 |
| Cord | Chest | 289, 510 | 68.66 | -40 … 35 |
| Badge | Cord | 318, 580 | 75.77 | -26 … 26 |
| BackPanel | Lumbar | 169, 696 | 60.08 | -14 … 28 |
| FrontPanel | Lumbar | 279, 696 | 56.30 | -32 … 15 |
| BackHem | BackPanel | 126, 884 | 192.85 | -12 … 12 |
| FrontHem | FrontPanel | 317, 871 | 179.08 | -12 … 12 |
| ClavicleN | Chest | 222, 482 | 13.00 | -25 … 25 |
| ShoulderN | ClavicleN | 205, 497 | 22.67 | -202 … 73 |
| ElbowN | ShoulderN | 212, 626 | 129.19 | -153 … 0 |
| WristN | ElbowN | 231, 760 | 135.34 | -72 … 62 |
| PalmN | WristN | 232, 809 | 49.01 | -18 … 18 |
| FingersN | PalmN | 228, 836 | 27.29 | -39 … 34 |
| ThumbN | PalmN | 249, 809 | 17.00 | -22 … 22 |
| SleeveN | ShoulderN | 203, 552 | 55.04 | -8 … 8 |
| CuffN | ElbowN | 215, 718 | 92.05 | -14 … 14 |
| HipN | Pelvis | 205, 821 | 22.00 | -135 … 62 |
| KneeN | HipN | 205, 955 | 134.00 | 0 … 152 |
| AnkleN | KneeN | 205, 1098 | 143.00 | -66 … 60 |
| HeelN | AnkleN | 184, 1166 | 71.17 | -15 … 15 |
| BallN | AnkleN | 266, 1166 | 91.35 | -32 … 42 |
| ToeN | BallN | 323, 1153 | 58.46 | -14 … 14 |
| SlipperN | AnkleN | 261, 1126 | 62.61 | -8 … 8 |
| ClavicleF | Chest | 222, 482 | 13.00 | -25 … 25 |
| ShoulderF | ClavicleF | 239, 497 | 22.67 | -202 … 73 |
| ElbowF | ShoulderF | 246, 626 | 129.19 | -153 … 0 |
| WristF | ElbowF | 265, 760 | 135.34 | -72 … 62 |
| PalmF | WristF | 266, 809 | 49.01 | -18 … 18 |
| FingersF | PalmF | 262, 836 | 27.29 | -39 … 34 |
| ThumbF | PalmF | 283, 809 | 17.00 | -22 … 22 |
| SleeveF | ShoulderF | 237, 552 | 55.04 | -8 … 8 |
| CuffF | ElbowF | 249, 718 | 92.05 | -14 … 14 |
| HipF | Pelvis | 249, 821 | 22.00 | -135 … 62 |
| KneeF | HipF | 249, 955 | 134.00 | 0 … 152 |
| AnkleF | KneeF | 249, 1098 | 143.00 | -66 … 60 |
| HeelF | AnkleF | 228, 1166 | 71.17 | -15 … 15 |
| BallF | AnkleF | 310, 1166 | 91.35 | -32 … 42 |
| ToeF | BallF | 367, 1153 | 58.46 | -14 … 14 |
| SlipperF | AnkleF | 305, 1126 | 62.61 | -8 … 8 |
