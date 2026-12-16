# P1 follow-up: momentum through committed support fractures

Proposed amendment to the P1 physics plan and hardening review; stacked on `phys/p1-hardening-review` at `16f0778`. No merge is authorized. P2 remains the letter-body milestone after P1 is playtested.

## Contract

A hard landing or ledge catch has an incoming downward speed before the kinematic controller stops Jay. If the exact contacted text material subsequently breaks its attachment and the post-frame source transaction succeeds, Jay may continue falling with 75% of the captured closing velocity, capped by his normal limits. A material break does not magically remove surviving support: a narrow gap, another line/solid, a stationary prop, or the same surviving ledge prevents continuation. A flying piece can be landed on through the usual prop-surface rules. Previously consumed air jumps are not replenished by a failed support. Coyote and ledge catch locks prevent a phantom jump/catch immediately after failure.

- Hard landing: existing 270 px drop and 800 px/s closing-speed thresholds.
- Ledge: same drop minimum (ordinary jumps must not destroy scenery); provisional 900 px/s minimum, 330 kg·px/s base downward impulse, 7 px tolerance just inside the contacted line edge. Left and right edges use the same rule. Page solids and other non-live surfaces stay unchanged.
- Everything is a fixed-tick simulation outcome; no extra physics step, no DOM work in the fixed step.

## Transaction

The controller captures the actual pre-snap contact and remaining air jumps. The extension applies the impact and arms one local support-load ticket keyed to the exact live piece id. The next Planck step must report that piece's page-weld failure (a neighbor break is insufficient). The source must then be committed successfully using the existing post-frame fracture transaction; ownership conflicts, capacity refusal and lost source data resolve false. On the first fixed tick after the successful transaction, the controller checks whether Jay still touches that exact support at the contact coordinate and whether it truly no longer supports him. Only then does it restore momentum. A jump, climb, changed support, respawn, placement or layout reset cannot resurrect stale momentum. Fall-height tracking resumes from the original apex, allowing a physical cascade if enough speed remains.

This is **not** exact same-tick time-of-impact resolution. There is a provisional contact until a later fixed tick after DOM/source commitment. That deliberately preserves the read/write separation and avoids predicting a hole that the game might refuse. Future continuous collision resolution and material-specific energy dissipation remain tuning/architecture work.

## Tests and acceptance

Real Planck unit tests: full cut resumes motion; no mask means no release; narrow hole and coincident support hold; stable prop holds; moving debris does not freeze fall; player jump cancels; both ledge directions tear their exact source; ordinary catch leaves intact. Support-load tests prove solver/source acknowledgments, identity, rejection, reset and once-only delivery. The existing legality and clearance test wrapper forwards the new contact callbacks (it had discarded the old landing callback).

Full CI, actual browser tests, and owner playtest are required before merge. No P2 letter-body work, new keys, permissions, persistence, wire formats, or telemetry.
