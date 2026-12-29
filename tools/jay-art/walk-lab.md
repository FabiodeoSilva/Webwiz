# Jay’s walk lab · study 03

Run `node tools/jay-art/walk-lab.mjs Jay-Skin.html` at the repository root with Node 22.13 or newer. Omit the filename for the checks alone. Open the generated file locally in a modern browser. It includes the game modules, Jay's existing profile SVG and the rig data. The HTML in this directory is a build template.

## Review the movement

The preview opens on **Dressed Jay** at 1.15 m/s. **Follow Jay** keeps him centered. Choose **Walk across** to see the slippers against a fixed floor. Use **Scholar versus new walk** to compare the original scholar with the selected style. For a silhouette check, choose **All four walks**, **Skeleton** and **Hide names**.

The neutral walk now samples the shipped walk clip for the spine, neck, shoulders and arms. A periodic cubic spline interpolates the 39 unique samples. The other styles blend their acting poses with this base. The source directions are normalized to the original bone lengths. Hip height, leg placement and foot roll remain procedural. The profile artist's shorter legs use their own knee solve with a soft reach limit. The sleeve angles account for the robe's parent rotation.

| Walk | Main acting choice | What to check |
| --- | --- | --- |
| Neutral | Even loading, relaxed elbow and a stable gaze | Baseline for checking contacts |
| Curious | Lower hips, leading neck, a periodic glance with unequal arm motion | Does the head lead before the hand? |
| Confident | Open chest, lifted chin, wider stance and a long swing | Does the backward lean feel composed? |
| Playful | Deeper compression, later peak, alternating lift and a higher free foot | Are the raised knees still legible under the robe? |

Change **Walk speed** to ease into a new pace. **Playback rate** changes the review clock independently. The two step buttons advance one of 120 phase samples. The glance uses elapsed time in playback and a repeatable one-stride time when scrubbing. The costume takes its phase from the supporting slipper. The cloth amplitude eases in during playback.

The front and three-quarter views project the original 3D joint positions. The SVG costume is side-on. Overlays use skeleton coordinates, so hand and head traces need not coincide with the stylized artwork. The red marker estimates the mass center with fixed segment weights. It does not include clothing. The tiny green marks indicate support. The extra heel line is construction geometry derived from the foot, with no additional joint.

## Reference observations and timing

- [PM&R KnowledgeNow on normal gait](https://now.aapmr.org/biomechanics-normal-gait/) describes heel contact, weight acceptance and progression over the foot. For Jay, contact starts at 10% and 60% of the full stride. Relative to each contact, the heel rolls down by 7.6%, compression peaks near 8.5%, the free leg passes around 25%, the body rises around 30% and the opposite heel touches at 50%. Toe release at 60% gives two short periods of double support. These are artistic choices for this rig.
- In [Muybridge’s hat-tipping walker](https://www.meisterdrucke.us/fine-art-prints/Eadweard-Muybridge/272963/Image-sequence-of-a-man-with-a-hat-walking%2C-%27Animal-Locomotion%27-series%2C-c.1887.html), the leading toe lifts before landing while the torso carries a separate gesture. The lower sequence shows why a hand gesture can span several foot poses. [Walking footage from a movement study](https://commons.wikimedia.org/wiki/File:Observing-a-Movement-Correction-during-Walking-Affects-Evoked-Responses-but-Not-Unperturbed-Walking-pone.0104981.s004.ogv) is an additional viewing reference. No footage was imported.
- The numeric source is Jay's existing [Quaternius](https://quaternius.com/packs/universalanimationlibrary.html) walk via KinemIQ, credited CC0 in the shipped JSON. The 40 stored samples cover 1.30 seconds. In zero-based source frames 0–5 the left ball falls from about 10 to 3 cm. In 6–14 it stays near 2 cm while the pelvis rises toward 95 cm. Frames 15–24 show the ball moving back as the left hand moves forward. Frames 25–30 show toe release and peak lift. Frames 31–39 reach forward again. The source's slight floor offset and seam make direct replay less useful than building contact targets. The solver takes bone lengths from the reference and animates new angles and positions. No external motion pack is required. [SFU](https://mocap.cs.sfu.ca/) specifies research use, so its clips were excluded.
- [Traditional principles in 3D](https://www.dgp.toronto.edu/~patrick/csc418/notes/tutorial11.pdf), [Pixar’s rigging Q&A](https://sciencebehindpixar.org/pipeline/rigging), [DreamWorks animator JP Sans on balance](https://www.youtube.com/watch?v=iu1knDJY-pA) and [Animation Mentor on emotion](https://www.animationmentor.com/blog/tutorial-animating-emotion-through-body-language/) informed the posing. Compression changes joint angles, the arms overlap the hips in time, the wrist follows the elbow and the silhouette carries the attitude. [Tsukuba’s study of Japanese limited animation](https://www.cgg.cs.tsukuba.ac.jp/projects/2013/motion_frame_omission/data/gcad.pdf) informed the sustained gaze and short changes of attention. Foot motion remains continuous.

## Integration and verification

The existing driver accepts an optional third argument such as `{ style: "curious", intensity: 1 }`. It defaults to Neutral. The selector is local to the lab. The driver uses game speed and acceleration, terrain, transitional blends and existing look targets. The preview uses the walk solver directly with a simple acceleration lean. No gameplay physics, rig data, other action choreography or art assets changed.

The generator checks 17,316 phase samples across four styles, three intensities and three speeds. It checks joint coordinates, segment lengths, seam closure at fixed glance time, clearance and planted travel on level ground. Root-to-pelvis translation is excluded from rigid segment checks. It also checks the original 26 lab poses within 3 mm and tests acceleration, braking and deterministic reset through the game driver. These tests do not establish contact accuracy on terrain or through every transition.

For the older study, `walk-study.mjs` now uses the archived acting layer in `scholar.mjs`. Its output remains available independently.

## Artistic assessment

Curious and Confident separate most clearly in profile. The original raised arm is gone. Neutral and Confident can still read similarly from the front, especially near passing. The robe hides much of the hip counter-rotation and the sleeves reduce the contrast between arm arcs. The four walks share a stride length to protect the distance-based foot lock. Playful gets its rhythm mainly from vertical spacing and leg lift. Test it at gameplay scale before choosing it as a default.
