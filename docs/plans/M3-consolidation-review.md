# M3 consolidation — follow-up to PR #147

**Status:** draft implementation for architect and owner review; not an exit review.
Base: `c56307b2f519ed31630055dd2f7183cdfc943f82`.

## Confirmed defects and repairs

- The canvas and animation driver used different metres-to-pixels conversions. Use the profile leg's calibrated scale in both; the projected sole retains signed height. The 220 px art height and 54 × 44 px simulation box are not changed.
- The floor probe uses clipped line pieces, valid prop slopes, the document floor and the controller's drop state. Foot contact influence is continuous and filtered across frames, rather than switching at a height threshold.
- Driver reset clears phase, clock, motion, facing, acceleration and contact filters. A moving landing retains its locomotion instead of interrupting sprint with an idle landing. Facing tracks velocity during grounded deceleration.
- A visual climb has a 300 ms easing window with grip release and a standing endpoint. The simulation still climbs in one step; new movement or loss of ground cancels the visual climb. Capture the corner before the sim moves, and clear climb state on level replacement and respawn. Both camera and pointer ring follow the visual offset.
- The palm for an ordinary carried item and the item's kinematic body share a stable socket (100 px above feet). Holding and throwing still follow Authority request/confirmation; there is no optimistic ownership change.
- A held-item click throws without the double-click delay. Delayed empty-hand clicks are revalidated against current reach, play state and hand state. Repeat keydown does not repeat discrete navigation/inspect/put-down actions.
- Bugs and spiders outside the vertical view and range release their slots before spawning. Spawn bounds are limited vertically; spider wall spots are clipped to the visible region and chase sight counts intact line pieces. Both temporary swarms are cleared on a level replacement; their stale numeric geometry IDs are not carried into a new scan.

## Decisions requiring owner / architect approval

- The 300 ms climb duration, 150 px hang palm height, and 100 px carry socket are proposed presentation parameters, not final playtest values. Keep B2's immediate simulation climb in this patch. A true timed mantle with physical collision during the move would be a simulation change and needs a ruling.
- Keep foot-box-based page actions and damage until an explicit interaction/hurt-volume design is approved. The pointer ring and camera follow the drawing; keyboard targeting/links are not silently broadened. The existing safe page-action allowlist stays unchanged. Punch/kick animation of link activation is not implemented here.
- Carrying on a wall or ledge still requires a one-hand vs. two-hand decision; there is no new ability restriction or auto-drop.
- The art still uses a separate 2D knee/cloth geometry solve. Precise visual silhouette collisions, arm reach constraints, cloth lag/collision, full gait retargeting and the long-term replay animation format need visual and architectural validation. The shell-only checks do not establish animation quality.
- Spawn selection still depends on viewport, using the existing external view input. A layout-independent replay/multiplayer enemy system requires an explicit state/seed and world-coordinate policy; do not change normalization or wire schemas in this patch.
- Combat feedback, damage volumes, animation events with authority-confirmed throws, and progression/stakes need separate design and acceptance work.

## Verification

Isolated Node execution of the changed pure modules checks signed pixel scale, full reset, stance speed samples, moving landings, climb endpoint, terrain and wall contacts, holes, drop-through, document bottom, spider line-of-sight, and vertical enemy cleanup. The harness substitutes module paths only for workspace aliases and supplies the existing protocol limit. Regression cases are added to the existing Vitest files; full `pnpm verify`, bundle/frame/start-up gates, extension E2E, and visual playtests have **not** run in this environment (Git transport couldn't obtain the full checkout). Do not merge or mark ready before those pass. No permissions, persistence schema, normalization, telemetry, page actions or CI gate changes are proposed.
