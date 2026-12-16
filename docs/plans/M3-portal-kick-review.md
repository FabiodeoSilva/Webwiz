# M3 portal kick prototype — review

Stack on PR #148. Draft for owner playtest and full CI; no merge or new binding.

## Interaction

- F on a touched, currently allowlisted Wikipedia page link or resting link prop, standing on ground and moving no faster than 80 px/s, stages one targeted low kick. Other F cases retain the original immediate action (including crouching, air, wall, ledge, slide, fast movement, show/hide and audio). Reduced-motion preference bypasses this cosmetic windup.
- Timeline (ms): 0–65 chamber, 65–100 extension, 100–140 contact hold, 140–260 recovery. At 140 the existing worker acknowledgment flow starts **only if the same target is still touched and has the same allowed destination**. Check identity and path, page URL and point drift (12 px). No retarget to a different element. This does not lock motion, change collision, expand reach, damage enemies, or directly mutate the host page.
- F repeat while staged cannot restart it. Movement out of the qualifying stance, a changed/removed target, pause, document hide, reflow, teleport, respawn or teardown cancels the uncommitted kick. V and prop-click travel retain their original meaning. An old worker acknowledgment cannot navigate after disposal, resume, or change of source page. Delayed clicks on a link prop revalidate its current identity/path/position and active-play state.
- The action is a pose overlay after locomotion contacts, not a new sim state or protocol command. The profile uses the existing signed foot projection; the near leg chambers and plants its ball at a target point, the rear leg supports it. The small painted orange contact rays use the existing canvas, are a physical gesture cue rather than an authority-success indicator. Navigation waits for the worker, and debug state distinguishes authorizing from followed.

## Decisions

The user previously requested that Jay punch or kick a link to open it. A low kick fits the existing feet-box action volume without broadening the page-action allowlist. Standing-only, 80 px/s, contact timing and 12 px retreat tolerance are provisional product/test values, not final balance. This is not melee combat. Airborne/wall/ledge kicks, punching, a wider body interaction, targeting-outline unification, enemy hit volumes and a true game-action animation/state pipeline still require owner judgment.

## Verification

Isolated Node checks execute the real pose, driver, link controller, and Wikipedia allowlist sources with workspace module paths adapted and small simulated DOM/ASCII protocol fixtures: both facings, fixed leg lengths and recovery, ball target at contact in tested ranges, support foot, single link use at contact, authority wait/rejection, removed or changed target, pause, airborne interruption, different source URL, blocked href, teardown and fast-moving fallback. Vitest regressions cover these behaviors in the existing test files. Full checkout, TypeScript check, browser E2E, bundle/frame/start-up gates, and actual visual review are not available here and must run before merge. No gates, permissions, saves, normalization, action allowlist, telemetry, or simulation rules changed.
