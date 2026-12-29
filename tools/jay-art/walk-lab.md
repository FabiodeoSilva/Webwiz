# Jay’s walk · study 04

Jay walks as though he has found a detail worth reading and is trying to keep moving. His eyes shift first. He inclines his head, checks the page and recovers without breaking stride. This study changes walking and its presentation only.

## How to review it

Open the generated HTML offline. It starts with the original profile costume, traveling at 1.15 m/s. The floor stays still in **Walk across**. **Follow Jay** moves the camera with him. **Treadmill** adds a belt with moving distance ticks. **V3 versus V4** starts both walks at left contact. They drift apart in phase because they cover the same ground in different numbers of steps.

- Watch a few strides in profile, then choose **Silhouette** and **Game size**. Game size uses the renderer's nominal 220 CSS px height at browser zoom 100%.
- Press Space to pause, then step with the arrow keys or the buttons. The timeline divides the current stride into 120 samples. Use the controls at one-half and one-quarter speed to inspect the transition from support to swing.
- **Onion skin** samples the rig on both sides of the current phase. Trails show the left hand in orange, left ball of foot in blue and head tip in purple. The red marker is a segment-weighted center estimate. The green line spans the active support points. Neither affects simulation.
- The art uses different proportions from the human rig. The overlays show its underlying coordinates. The hat, hem and drawn hands can extend beyond those marks.
- The eight secondary checkboxes control the tip, brim, hair, eye movement and blink, hem, sleeves, wrists and badge. Disable them to separate the performance from follow-through. The sliders affect V4. Speed affects both walks. The lab keeps the costume's spring history during manual scrubbing. Replay at slow speed to inspect the actual response to a step.
- **Reset** returns to the opening view. No settings persist and no assets are fetched.

To build from the repository root with Node 22.13 or newer, run `node tools/jay-art/walk-lab.mjs Jay-Walk-V4.html`. The generator reads V3 from `f033c3224cc34e9fc009cbea5610ac6ca9a67c08` with Git. In a shallow checkout supply the path to that commit's `packages/render/src/jay` directory as the second argument. The study shares unchanged skeleton, motion and art data. It bundles the previous walk, driver and costume code separately. Only the preview raises the canvas sampling density for close-ups. Running the script without arguments just runs the numeric checks.

## What changed in the motion

A full stride is now 1.22 m, down from 1.40 m. At 1.15 m/s that takes 1.061 s instead of 1.217 s. The live driver advances phase by actual ground travel divided by stride. Simulation velocity, collisions and player input are unchanged. The lab's speed control is in rendered metres per second and is independent of the playback rate.

| Left stride | Pose to inspect | Acting or contact decision |
| --- | --- | --- |
| 0% | Contact | Raise the toe and plant the heel while the opposite slipper is rolling forward. |
| 4.3% | Load | Settle the forefoot and move the chest over the leading foot. |
| 9.3% | Down | Reach the first low point. The opposite toe is about to leave. |
| 16.5% | Support | Fold the trailing knee and recover vertically. |
| 25.2% | Passing | Let the swing foot pass under the hem as the planted leg extends. |
| 35.3% | High | Crest the rise with a small lag in the head and wrist. |
| 43.8% | Reach | Let the swing foot skim forward while the supporting heel lifts. |
| 50% | Opposite contact | Reverse the support and arm relationship. |
| 58.9–60.5% | Late roll and release | Transfer the load to the far leg before the near toe leaves. |
| 73.2% | Swing | Raise the slipper for clearance, with the toe still pointing down. |
| 93.5–100% | Next reach | Lift the toe for the next heel strike. |

The near-side pelvis low and high are 0.852 and 0.909 m. The far-side values are 0.854 and 0.905 m. A cyclic cubic track passes through the authored poses with zero slope at reversals. The foot moves continuously around a virtual heel and planted ball. The leg solver keeps the original lengths. The costume remaps the actual knee in the hip-to-ankle frame to accommodate the slipper pivot. V3 independently solved the knee in art coordinates, which could give the leg a different bend.

The secondary motion uses bounded damped followers with substeps no longer than 1/180 s. Pelvis descent, change in torso angle, arm velocities, foot separation, clearance and facing changes drive separate responses. The eye gesture and blink are deterministic. The badge has more overshoot than the brim. The costume is still the owner's SVG and the existing 28-joint rig has no new bones.

## Reference study

- [Muybridge, walking and taking off a hat, plate 44](https://api.nga.gov/iiif/f2a25e1b-e9ca-4b94-bdf8-54d69c3d2574/full/full/0/default.jpg). In the first three visible views the trailing heel rises, the knee comes underneath and the leading foot extends. In the lower row the head and hand remain engaged in a separate gesture across the stride. Jay's glance similarly has its own time base.
- [Side-view coated walker with boots](https://booth.pm/ja/items/7031714). In the top row the rear boot rolls up while the forward boot settles. In the bottom row the moving boot briefly disappears behind the supporting shin. This is a useful silhouette check for the robe. No artwork or keys from the sheet were imported.
- [Monmouth University on the Richard Williams walk sequence](https://animation.monmouth.edu/instruct/animation/walk-cycle/) and [Animation Mentor on character size](https://www.animationmentor.com/blog/tutorial-animating-big-and-small-characters/). Block opposite contacts and passing first, then use the down and high positions to set the scale of the character. The 25-frame teaching example inspired the relative beats. Runtime timing follows travel.
- [Normal gait mechanics](https://now.aapmr.org/biomechanics-normal-gait/). Heel, forefoot and toe support happen in sequence. The study uses 60.5% support for each foot. Clearance and body height are stylized for Jay.
- [Traditional animation principles](https://www.cs.cmu.edu/~jkh/462_s07/19_keyframing.pdf), [Pixar's rigging discussion](https://sciencebehindpixar.org/pipeline/rigging) and [DreamWorks animator JP Sans on balance](https://www.youtube.com/watch?v=iu1knDJY-pA). The practical checks were staging in silhouette, squash through joint flexion, anticipation before contact, pose-to-pose blocking, straight-ahead simulation of loose parts, easing, arcs, overlap, secondary action, timing, restrained exaggeration, solid proportions and appeal.
- [Japanese research on cartoon timing](https://cir.nii.ac.jp/crid/1570572702908207744). The eye movement happens quickly and the head sustains the attitude. The planted foot stays continuous even during the hold.
- [David Rosen's procedural animation talk](https://www.youtube.com/watch?v=LNidsMesxSE), [secondary motion research](https://norawillett.com/secondary_animation/index.html) and [damped spring mathematics](https://www.ryanjuckett.com/damped-springs/). The contact solver, keyed body motion and delayed costume response are separate so a cuff cannot move a planted foot.
- [KinemIQ formal walk](https://kinemiq.app/animations/walk-formal/) is an example of a reusable Quaternius clip. The shipped JSON credits Quaternius via KinemIQ under CC0. Its 40 stored walk samples span 1.30 s. Left forefoot height falls from about 10 to 3 cm in samples 0–5, stays near 2 cm in 6–24 and peaks near 20 cm in 25–30 before reaching forward. The V4 keys are newly authored. Only the existing rig measurements are used at runtime for this walk.

## Three review passes

1. **Support and silhouette.** Replaced the independent art knee with the projected rig bend. Rendered the first 1.18 m stride in costume. At release the back slipper was almost hidden and the near hand merged with the robe.
2. **Clearance and overlap.** Opened the stride to 1.22 m, reduced the steep trailing ankle angle, raised early swing clearance and opened the elbow. Added separate costume followers, a short glance and blinks. At game size the cuff and hem still converged around passing.
3. **Readability at game size.** Staggered shoulder reversals, reduced the near foot's peak lift from 14.5 to 13.2 cm before speed scaling, increased badge damping and reduced hem lift. Reviewed the dressed and silhouette passes, including matched-speed V3/V4 playback at normal, half and quarter speed.

## Validation and critique

The generator samples 17,316 combinations of stride, bounce, speed and phase and checks finite joints, bone lengths, seam closure, clearance and contact displacement on level ground. It also verifies the original 26 pose fixtures, acceleration, braking and reset. Four V4 tests supplement the existing Jay motion and renderer tests. The renderer's expected drawing trace was refreshed for the intentional geometry and costume changes. No test tolerances were widened.

The main improvement is the weight change between contact and release. The knee and slipper now agree on the direction of the bend. The shortened stride lets the head lead without making the character look as though he is reaching for the ground. The hand can still disappear into the robe for a few passing frames, and the glance repeats on a timer. Exact contact results apply to the rig on flat ground. The stylized sole, transitions between actions, and uneven terrain still deserve an in-extension playtest.
