# P1 stabilization: A2 plus layout-phase experiment

December 20, 2026. Separate integration candidate; no merge or playtest.

## Evidence
PR #163's failed GitHub Actions job 154076004455 reports **one** failed case:
the existing frame-budget gate. Its extension-attributed full-document Layout took
8.8 ms, with a MessageChannel stack. All lint, typechecking, unit tests, production
build and permission gates passed. This is consistent with the after-frame race
reported by #160. The minified stack alone does not identify which particular read
(or scroll) forced layout. The failed assertion is not an A2 healing assertion.

## Proposed extension of ADR-019 amendment 3 (not a final ruling)
Port #160's contained sentinel probe, camera behavior, viewport tests and pointer
test synchronization onto A2. Make the probe the only scheduler of ordinary play
geometry work, remove the MessageChannel after-paint task, and avoid pretending
that an entire observer callback is automatically clean: any DOM write can dirty
layout again.

- In rAF: fixed steps and draw unchanged; schedule one probe if there is work.
- In the observer: read the exact viewport before comparing a queued scroll.
- Background lane: read scanner, level snapshot, live text zone, hole measures,
  target and inspect card, and hit-effect boxes. Then scroll, then publish the
  measured hole/target/reaction/level state. A scan can heal pieces and change
  CSS, so its level publication is last. No next geometry read follows these
  writes in this lane.
- Interaction lane: handle one props or link action alone. These calls are
  allowed to write a toast or perform an allowed page action; they must not
  precede scanner/target reads. The camera skips that opportunity and replans
  next frame. If both lanes remain busy, alternate them; when both action families
  are pending, alternate those too.
- Paused/parked/hidden callbacks do not execute gameplay. Resume discards any
  stale scroll plan and requests a fresh viewport.
- No extra key, no normalization, cap, permission, storage or healing rule change.
  Every existing timing and counted threshold remains unchanged. A new diagnostic
  reports pre-paint callback duration separately; the existing FPS and measured
  scanning and game-frame limits still apply. The extra diagnostic is not a new
  budget or a substitute for the end-to-end FPS gate.

## Validation and open risks
The four isolated arbitration test bodies pass with Node (including 1,000 opportunities under sustained contention). The changed TypeScript files parse, but native Vitest, typechecking and browser execution are CI work: the local repository checkout is blocked by TLS certificate validation. The probe also guards an already-queued observer delivery after teardown.
The Chromium regression mutates a real image's height across rendering
opportunities while the wizard runs and waits for the scan to complete; the
existing zero-forced-layout assertion is also preserved.

The 20-run probe p95 target from #160 remains **unresolved** (reported 0.135 ms
against 0.1 ms). The callback's full pre-paint cost and startup/target responsiveness
must be measured on actual Chromium. Arbitrary page ResizeObservers can themselves
mutate layout; observer phase is not a universal clean-layout guarantee. Authority
grant callbacks and other exceptional/user-triggered DOM reads outside this
scheduler are unchanged here; #169 covers a separate transaction problem. The
interactive lane deliberately trades one potential camera update for isolated
interaction work. Check the feel before accepting it. Existing tests changed only
where the explicit prop-action method name replaces afterFrame, and #160's
camera-dependent click setup waits for scroll stability. Do not use a green
single PR run to declare #160's flake eliminated: require repeated trace runs,
the original nightly timing gate, and the reference startup run before approving.
No P2 work starts until P1 exits and the owner approves.
