# Jay — soft cloth/slipper walking study V4

This is a procedural **offline** animation study, not a runtime rig. It preserves Jay's V7 profile art and the 580×1194 artboard/ground anchor (290,1170). The V4 generator samples 16 art poses per direction from continuous gait functions at a provisional 20 FPS.

Changes since V3:
- A flexible forefoot/ball hinge with impact compression, heel rise, toe peel, swing relaxation and a matching soft crease.
- Adaptive cubic path deformation, fitted to the deformed curves rather than blindly moving their old control points. The outline, shading, flame art, and matching clipping paths bend together.
- Independently lagging sleeve fabric, gathering folds and loose robe corners. Original hat, limbs, badge, colors and asymmetry are preserved.
- The raised knee anatomy is retained; upper/lower leg lengths are 100/175 artwork units throughout all 16 poses.
- Manifest now lists all 16 frames per direction. The V3 manifest inadvertently listed only the first eight, despite the V3 atlas having 16.

Contents:
- `build_walk.py`: standalone standard-library Python procedural SVG generator. `base/jay-profile.svg` is its unchanged V7 source.
- `make_previews.py`: Inkscape/Pillow rendering, atlas and review preview builder.
- `frames/right`, `frames/left`: 16 standalone vectors per direction.
- `atlases`: editable vector sheet and transparent PNG/lossless WebP at 96/144/240 artboard heights.
- `walk-manifest.json`: artboard, anchors, pose sequence, timing, joint metadata, flex/compression values and raster/vector atlas placements.
- `jay-walk-v4-preview.gif`: animation review.
- `jay-walk-v4-frames.png`: key pose review sheet.
- `jay-walk-v4-detail.gif`: close-up V3/V4 matched-phase cloth and foot comparison.

All standalone SVG references and IDs validated; 32 rendered poses have no clipping and share the ground baseline. The SVG source is an authoring prototype, not an extension runtime bundle. The V4 contact pivot is an approximation; distance synchronization and the final rendered sprite size need actual game playtests. No game source was changed.

A runtime implementation should move pose math into the render package, not the pure simulation. Start with a shared distance-driven gait, leg IK, toe/ankle pivots and bounded secondary-motion deformation. Match the collision/physics body, rather than allowing art changes to move it. Pause/teleport/navigation must reset cosmetic spring states. Keep the runtime compact and measure frame budget at the reference machine before approval.
