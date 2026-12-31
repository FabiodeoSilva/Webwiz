# Jay Motion Bridge

An offline stick figure workbench for Mixamo-style Y-up FBX motion. This lives outside gameplay. Jay's V6 skeleton, SVG, and skin weights remain unchanged.

## Build

From this folder, use Node 24, npm, and Blender 4.3. Blender generates a synthetic calibration clip and world-space reference positions. Skip the Blender step if calibration.fbx and reference.json are already present.

```sh
npm ci
blender -b --factory-startup -t 2 --python fixture.py
node verify.mjs
node build.mjs Jay-Converter.html
```

Open Jay-Converter.html in a desktop browser. Drop trusted FBX files or ZIP packs into the window. Imported clips stay in memory until reload. Multi-file packs skip X Bot.fbx. Limit each FBX to 64 MiB and 120 seconds, each ZIP to 250 FBX entries and 200 MiB unpacked. See source.mjs for the 22 required joint names. FBX animation is sampled at an estimated 30 or 60 fps including the endpoint.

For a personal copy with clips embedded, run the following from this folder. Keep private.json, generated pages, exports and source packs out of Git.

```sh
node verify.mjs /path/to/packs/*.zip
node scan.mjs /path/to/packs/*.zip
node build.mjs --private Jay-Motion-Bridge.html
```

## Inspect a motion

Drag the left figure to orbit. On the right, **Trace** shows projected source joints, **Stick** transfers segment directions to V6 with fixed lengths and angle limits, and **Jay** shows the existing skin. Use Projection to choose the horizontal axis (+Z at zero, +X at 90 degrees). Swap sides changes the near limb assignment. Root travel keeps displacement in a stationary camera. Turn smoothing down to zero to check fast actions. The timeline stripes estimate foot contact from source height.

Ground feet adjusts vertical placement from the deformed shoe soles while retaining estimated airborne height. With Foot locks enabled, low stationary feet are anchored horizontally in source world space. Dim bars identify low feet and bright bars identify locks. In-place playback subtracts the source pelvis travel, so a planted foot moves across the screen. Turn on Root travel to inspect its world position. A bounded knee adjustment reduces gaps under the supporting foot. Large mismatches, particularly in turns, can still leave vertical gaps. A horizontal lock does not guarantee vertical contact. Motion toward the camera can collapse into short segments in Trace and ambiguous bends in Stick. Inspect turns, gestures, jumps and sideways clips before using them in gameplay. Fingers and gaze are approximations.

## Export

- Frame SVG and SVG sequence capture the current right panel, including enabled overlays and excluding the grid. The ZIP includes timing.json.
- Export 2D JSON writes webwiz.poses.v1. Each frame contains seconds (t), projected source points (trace), V6 local pose (pose), and fitted positions (joints). Pass pose to solve in ../rig-v6/rig.mjs. Coordinates are SVG units with Y down and clockwise angles in degrees. Use timestamps for playback, especially for clips with a repeated final pose.

The verification script compares FBX world coordinates with Blender, checks deterministic sampling, and checks V6 joint limits and segment lengths. Visual review is still needed for performance quality.

## Rig checks

Steady arms estimates elbow flexion in 3D when the projected bend reverses, then limits angular velocity using forward and backward passes. Shoulder and elbow caps are 810 and 960 degrees per second respectively. Very fast intentional gestures may soften. Disable this control and Foot locks to compare the earlier transfer.

After scan.mjs, run `node measure.mjs` to compare the two transfers on the local clips. Add `--verbose` to list the largest vertical gaps per clip using the unskinned joint approximation. The horizontal measurement uses the ball of the foot on adjacent samples within a single detected contact. The test also checks that the centered ankle plus root travel agrees with the world anchor. It excludes swing and unrecognized contacts.

JSON frames include a locks object keyed by N (near) and F (far) for active locks. Each entry stores the world-space ankle anchor worldX and the original pelvis displacement rootX, both in V6 units. When Root travel is off, add rootX to the exported horizontal ankle position to recover worldX.
