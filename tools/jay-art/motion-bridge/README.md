# Jay Motion Bridge 17

An offline 3D-to-2D motion workbench for Jay. Motion Bridge V3 reads the source, fits the V6 reference skeleton and detects contacts. The Contours 3.5 adapter transfers the result to ten SVG rigs, using the original pivots and shoe outlines. The workbench can run offline. Normal extension play mounts the same three-quarter SVG rig in the document layer.

The hat uses the same relative airflow as the robe. Its tip bends locally while the crown stays attached. The parent hat handles gust flight separately. The live check samples each seam and the moving tip in profile and three-quarter views.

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

## Extension

Normal play uses the three-quarter coat. The canvas still handles the hand sockets for carrying and climbing and the lab’s part picker. The game keeps its existing collision box, speeds and jump physics. At higher ground speeds the driver enters the running gait earlier to avoid compressing the walk cycle. A gust arrives about nine seconds into play and then every 27 seconds. Wind affects only the drawing.

The default checkout works without private motion data. To use the local jump, open the private page, choose **Jump clips**, select the Male Locomotion Pack standing jump, and set **Three-quarter** and **Coat**. Leave **Root travel** and **Stylize jump** off. Export the 2D JSON and run the following from the bridge folder.

```sh
node bake-jump.mjs /path/to/export.json
```

The script writes the 24 fitted 2D targets from launch through recovery to the ignored file `apps/extension/assets/jay/jump-local.json`. Build the extension normally. The game uses vertical velocity to pick the pose so a short jump responds to the key release. The original game jump remains available when that file is absent. Keep builds containing personal motion data private.

## Live motion

The page opens with Jay in profile and three-quarter. Both drawings use one frame from the extension's Jay driver, including its procedural walk, CC0 clips, terrain adaptation and transitions. The controls supply simulated inputs. Choose **Game canvas** to check the extension's existing profile renderer. **Clip studio** returns to recorded takes and export. Append `#clips` to open that workspace directly.

At 1× the preview travels at 80, 248 and 420 px/s for walking, running and sprinting. The walk covers one 1.22 m stride in about 0.91 seconds. Changing the preview speed preserves the distance-based foot placement. The extension still supplies its own movement speeds.

**Jump** defaults to **Recorded** in both live SVG views when a supported standing jump is loaded. The bridge favors the Male Locomotion Pack, then the other locomotion jump, then a clip named Jump. It finds the flight around the highest hip position and fits both views through the same converter used by Clip studio. A standing jump keeps the full lead-in. Running shortens the gather and blends the legs into the take after liftoff. The stage supplies height and gravity, so the shared vertical motion is removed from the recorded feet before solving each shoe against the floor. Choose **Game** for the original driver. The game canvas, double jump and builds without a suitable recording still use the driver. No private recording is shipped with the extension.

**Jump clips** opens the imported takes beside the orbitable 3D source. The shortcut appears when a clip name contains “jump”. It selects the standard Male Locomotion Pack jump when available, otherwise the first matching take. Append `#jumps` to open this comparison directly. In the two standard locomotion jumps, the default Contours fit follows the imported arm swing and knee timing. Enable **Stylize jump** to restore the exaggerated counter-swing and split knees. This option also applies to Contours exports. It leaves the underlying recording and game physics alone.

- Press **Calm**, then **Gust** to see the hat reaction. Wind above 435 px/s can lift the hat. It spins downwind, exposes the hair, and settles back onto the head. Continuous wind does not keep restarting the flight.
- Start at idle with **Calm**, press **Gust**, then sprint and switch to idle. The top of the coat follows the body while the hem catches up. The wind control sets horizontal air velocity in world pixels per second. The extension uses a light breeze on the simulation clock unless JayInput.wind is set.
- Select **Shirt & shorts** for both views or **Coat / shorts** to see both costumes. Use half speed or pause and step through a stride. The check pattern and its clipping path bend with the thigh, and each leg has independent lag.
- Hold an arrow to steer, Shift to sprint, or press Space to jump. A second press in the air triggers a double jump. Try **Crouch / slide** at sprint speed. Rolling ground is a continuous floor probe. The preview omits page geometry, combat and collisions.

The driver feeds velocity, acceleration, relative wind and the final arm and leg angles into damped followers in packages/render/src/jay/fabric.ts. The canvas and Contours use the same response. SVG panels, lining and flame trim deform together in garment coordinates. A separate follower drives each bell sleeve. For recorded takes the clip fitter derives velocity from projected root displacement and warms up cyclic tracks before export. In-place takes with no root travel get stride motion without simulated forward air speed. The stage wind slider only affects live motion.

This is a bounded drawing deformation with no garment collision simulation. Very deep bends can still overlap a thigh or hand. Front, rear three-quarter and back retain their earlier artwork and behavior.

## Footwork and action poses

The walk rounds ankle pitch across the loop seam while retaining the heel and toe anchors. The walk keeps most of the head pitch stable, with a small eye glance and asymmetric arm swing. The run uses equal half-strides with a 23.5% support interval on each side, a tucked recovering heel and more elbow drive. Sprint timing is unchanged. During swing, a cubic path returns the foot one stride forward and eases the ankle back to the contact angle. The contact solver fits the pelvis before solving the two legs. Switching gait blends the foot targets after the contact pass.

Jump, double jump, kick and crouch use shoulder and elbow angles for the free arms. This avoids the elbow changing sides when a wrist crosses its pole. Live motion also smooths projected angles over simulation time. The preview uses a fixed kick target 58 px ahead and 29 px above the ground. In the game the interaction controller still sets the target and timing.

The far sleeve and lining sit behind the legs. The head and clasp sit below the complete near arm, including the cuff and hand. In profile the outer side panel covers the thighs at rest and at walking speed. Its opening rises smoothly into the running pose. In three-quarter, the front retains the split around the shorts. Tailwinds lift the opening instead of pushing the entire hem through the legs. Stride width and wind pull the hem back. The game canvas uses the same layer order with checkered shorts at the hip joints. This is a 2D drawing rule, without a physical cloth collision simulation. The near hand retains its silhouette with dorsal markings in place of palm creases. The three-quarter near shoe uses a dedicated drawing from performance.svg. Both shoes flex around the ball, and the support calculation samples the same outline that gets painted.

When playing a recorded clip in profile or three-quarter, the SVG and its fitted skeleton interpolate between source samples. Each interpolated pose resolves the knees and sole support again. The reference trace, stepping, JSON and SVG sequence exports retain the source frame timing. A change of drawing at a turn remains a discrete cut.

## Inspect motion

- Auto view follows the hip turn on named turn clips. For a fixed drawing, choose Profile, Three-quarter, Rear three-quarter, Front or Back, then Coat or Shirt. Original V6 restores the earlier skin and stick figure. Auto hands chooses a running fist or relaxed jumping hand on the core locomotion clips. The hand menu overrides the pose for both hands. The view selector chooses artwork independently of the projection slider.
- Contours combines profile motion with the transverse component of the recorded joints. The illustrated spine rotates as a unit. Legs use a two-link fit with foreshortening, preserving the contact target and accounting for shoe pitch and outline thickness. Colored floor marks identify detected locks. The clip fitter assumes a flat floor.

- Drag the 3D reference to orbit. **Side view** resets the reference camera. **Projection** sets the horizontal axis for fitting (+Z at zero, +X at 90 degrees).
- **Trace** shows the projected source joints. **Stick** transfers the motion onto Jay's proportions. **Jay** shows the deformed costume. **Compare Jay** pairs the fitted stick figure and costume at the same scale. Turn on **Joint labels** for an overlay.
- **Follow turns** rotates the fitting plane through large hip turns. Trace retains the selected fixed projection. **Swap sides** changes which arm and leg occupy the near layer.
- **Stabilize** applies velocity limits and uses the prior arm pose to resolve ambiguous angles. **Follow-through** animates the Contours hat tip and adds fabric motion in profile and three-quarter. Original V6 also animates hair, facial hair, robe, cuffs and badge and adds a blink on longer takes. Both are optional.
- **Ground feet** fits the pelvis and both legs to a shared floor. **Foot locks** anchors low, stationary feet in world space. Bright bars indicate locks and dim bars indicate estimated low feet. **Root travel** retains displacement. In a centered preview, planted feet still move relative to the screen.
- Space toggles playback. Arrow keys step frames when focus is outside a form field. Matching root-relative endpoints are smoothed across the seam. The Loop checkbox can also replay a one-shot action, which will restart at the beginning.

The named Male and Female Locomotion Pack clips get an acting pass based on swing clearance, compression, speed and clip time. The profile and three-quarter slippers in performance.svg bend around the ball of the foot and the hem lift follows the leg. rear-quarter.svg supplies the cheek and hair inset for the back rig. The generated rigs share the original artwork and pivots. Set the view manually for turned takes with unusual names.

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

verify-game.mjs exercises the game driver in both directions including ground angles, stops, takeoff and landing, and traversal states. It checks opposite winds, fixed shoulders, independent legs, reset behavior, settling and frame-rate sensitivity. verify.mjs compares source coordinates with Blender, tests an isolated head nod, the minimal skeleton, deterministic transfer, cycle endpoints, locks, joint limits and equal limb lengths. measure.mjs compares default motion to the same solver with stabilization and locks disabled. It measures horizontal ball displacement within consecutive locked samples and checks the centered ankle against the same world anchor. Unlocked intervals are excluded. Node uses joint geometry as a floor approximation.

For an independent browser geometry check, install Python Playwright with Chromium and run the following. An existing Chromium binary can be specified with --chromium.

```sh
python check_skin.py Jay-Motion-Bridge.html
python check_live.py Jay-Motion-Bridge.html
```

This renders every embedded pose using Profile and Coat. Use --view Quarter, Rear, Front or Back to test another view, and --outfit Shirt or legacy to change skins. The Contours test independently samples each transformed shoe outline including its stroke and checks the floor and lock heights within 0.1 SVG unit. The V6 test allows one unit on the fill bounds. These tests cannot assess acting, visual appeal or whether every intended contact was detected.

check_live.py measures the lowest shoe against the rendered ground line on each of 130 flat and 90 rolling walking frames per view. It times repeated crossings of the profile ankles, samples the near panel over the standing thigh and measures walking head pitch in still air and a 480 px/s tailwind. It checks hat release and reseating and the layer order of the near sleeve. Its height tolerance is one CSS pixel, including canvas rasterization. It also checks the near-hand and shoe drawings, coat layer order and leg overlap during a gust in both directions, and the peak changes in rendered hand and foot angles across walks, runs, sprints, jumps, kicks and crouches. verify-game.mjs measures horizontal ball drift in the run and sprint stance intervals at 60 Hz.
