# Jay Motion Bridge 4

An offline 3D-to-2D motion workbench for Jay. Motion Bridge V3 reads the source, fits the V6 reference skeleton and detects contacts. The Contours 3.4 adapter transfers the result to ten SVG rigs, using the original pivots and shoe outlines. The workbench runs independently of gameplay.

## Build and test

Use Node 24 and npm from this folder. Blender 4.3 generates an original 22-joint calibration clip with independent world-space reference positions.

```sh
npm ci
blender -b --factory-startup -t 2 --python fixture.py
node verify.mjs
node verify-game.mjs
node build.mjs Jay-Converter.html
```

Open the generated file in a desktop browser. Drop trusted Mixamo-style Y-up FBX files or ZIP packs into the window. Imported clips stay in memory until reload. Multi-file packs skip X Bot.fbx. Each FBX is limited to 64 MiB and 120 seconds. A ZIP can contain up to 250 FBX files totaling 200 MiB unpacked.

For a private offline copy with clips embedded, use your own local pack paths.

```sh
node verify.mjs /path/to/packs/*.zip
node scan.mjs /path/to/packs/*.zip
node measure.mjs --verbose
node build.mjs --private Jay-Motion-Bridge.html
```

Check scan output for errors before building. Keep private.json, generated pages, exports and source packs out of Git. The private page contains the recorded motions. Share the converter built with the synthetic fixture when distributing the tool.

## Game preview

Use **Game preview** to try the extension's Jay driver, procedural movement, canvas skin and bundled CC0 reference clips against synthetic inputs. Select a speed or use the left and right arrows. Hold Shift for sprint, press Space for jump or double jump and try Crouch at sprint speed for a slide. Rolling ground provides a continuous floor probe. This view does not simulate the extension's page geometry, combat or collision system. The main studio uses the SVG rigs for clip transfer and exports.

## Inspect motion

- Auto view follows the hip turn on named turn clips. For a fixed drawing, choose Profile, Three-quarter, Rear three-quarter, Front or Back, then Coat or Shirt. Original V6 restores the earlier skin and stick figure. Auto hands chooses a running fist or jumping palm on the core locomotion clips. The hand menu overrides the pose for both hands. The view selector chooses artwork independently of the projection slider.
- Contours combines profile motion with the transverse component of the recorded joints. The illustrated spine rotates as a unit. Legs use a two-link fit with foreshortening, preserving the contact target and accounting for shoe pitch and outline thickness. Colored floor marks identify detected locks. The stage assumes a flat floor.

- Drag the 3D reference to orbit. **Side view** resets the reference camera. **Projection** sets the horizontal axis for fitting (+Z at zero, +X at 90 degrees).
- **Trace** shows the projected source joints. **Stick** transfers the motion onto Jay's proportions. **Jay** shows the deformed costume. **Compare Jay** pairs the fitted stick figure and costume at the same scale. Turn on **Joint labels** for an overlay.
- **Follow turns** rotates the fitting plane through large hip turns. Trace retains the selected fixed projection. **Swap sides** changes which arm and leg occupy the near layer.
- **Stabilize** applies velocity limits and uses the prior arm pose to resolve ambiguous angles. **Follow-through** animates the Contours hat tip. Original V6 also animates hair, facial hair, robe, cuffs and badge and adds a blink on longer takes. Both are optional.
- **Ground feet** fits the pelvis and both legs to a shared floor. **Foot locks** anchors low, stationary feet in world space. Bright bars indicate locks and dim bars indicate estimated low feet. **Root travel** retains displacement. In a centered preview, planted feet still move relative to the screen.
- Space toggles playback. Arrow keys step frames when focus is outside a form field. Matching root-relative endpoints are smoothed across the seam. The Loop checkbox can also replay a one-shot action, which will restart at the beginning.

The named Male and Female Locomotion Pack clips get an acting pass based on swing clearance, compression, speed and clip time. The profile slipper in performance.svg bends around its ball and the hem lift follows the leg. rear-quarter.svg supplies the cheek and hair inset for the back rig. The generated rigs share the original artwork and pivots. Set the view manually for turned takes with unusual names.

## Transfer

The reader samples world coordinates plus the head's forward direction relative to its bind orientation. It requires the 22 bones listed in source.mjs. The head tip, toe ends and finger chains are optional. A complete X Bot gives 65 positions. Sampling uses key spacing with denser sampling for subframe tracks. The rate is an estimate. Frame timestamps include the final endpoint.

The solver fits the upper arm and forearm together, considering elbow flexion, wrist reach, depth and joint limits. Hand orientation and curl use finger landmarks where present. The V6 artwork has a single hand silhouette and a thumb, so separate finger articulation is approximate. Hip roll, shoulder reach and shrug, torso lean and head pitch come from the source. Foot correction uses the actual cubic shoe curves in the browser. A low-body adjustment helps a forward fall settle when the torso approaches the floor.

Contours uses discrete drawings and fixed layer ordering. A limb pointing straight into the camera can become ambiguous, and crossing arms can hide the face. Strong twists, hand contacts, prop grips, floor poses and fast direction changes still need visual review. Changing the yaw, side assignment or stabilization can help. No prop constraints or game state transitions are inferred.

## Export

- **Frame SVG** and **SVG sequence** export transparent artwork from the right panel, including enabled overlays and excluding the grid. The ZIP includes timing.json.
- **Export 2D JSON** writes webwiz.poses.v1 with the clip timing, settings and cycle flag. Each frame has seconds (t), the selected profileYaw, projected source points (trace), the V6 local pose (pose), fitted positions (joints) and active foot locks (locks). Pass pose, including its options, to solve in ../rig-v6/rig.mjs. Coordinates are SVG units with Y down and clockwise angles in degrees.
- The studio leaves Loop off for jumps and turns. A lock stores worldX at the ankle and rootX for the removed pelvis displacement. Add rootX only when Root travel is disabled. For seamless cycle playback, avoid displaying the repeated endpoint twice. If retaining displacement, accumulate the cycle travel between loops.
- Contours exports also include art selection, per-frame contours (local transforms) and contourJoints (stage-space positions). For a centered preview add (contours.world - contours.x) / (253 / 277) to the Contours ankle X to recover its world position. The original locks and joints fields retain V6 coordinates.

## Regression checks

verify-game.mjs exercises the game driver in both directions including ground angles, stops, takeoff and landing, and traversal states. verify.mjs compares source coordinates with Blender, tests an isolated head nod, the minimal skeleton, deterministic transfer, cycle endpoints, locks, joint limits and equal limb lengths. measure.mjs compares default motion to the same solver with stabilization and locks disabled. It measures horizontal ball displacement within consecutive locked samples and checks the centered ankle against the same world anchor. Unlocked intervals are excluded. Node uses joint geometry as a floor approximation.

For an independent browser geometry check, install Python Playwright with Chromium and run the following. An existing Chromium binary can be specified with --chromium.

```sh
python check_skin.py Jay-Motion-Bridge.html
```

This renders every embedded pose using Profile and Coat. Use --view Quarter, Rear, Front or Back to test another view, and --outfit Shirt or legacy to change skins. The Contours test independently samples each transformed shoe outline including its stroke and checks the floor and lock heights within 0.1 SVG unit. The V6 test allows one unit on the fill bounds. These tests cannot assess acting, visual appeal or whether every intended contact was detected.
