# ADR-032: Jay is a body

**Status:** accepted as the direction (architect and owner, 2026-12-31). The switch is made after the spike below passes the owner's feel check. It supersedes ADR-029's decision that Jay is kinematic.

## Context

ADR-029 kept Jay kinematic: his controller moves him directly, and the engine feels him only through what the controller reports (his standing weight, and the strikes the judges send). That choice protected his feel, but it made every interaction a translation rule: landings, ledge catches, pushes, the push chain, impacts per face. Each new case needed its own judge. The owner's principle is one law for everything, and the translation rules break it.

## Decision

- **Jay is a dynamic body** in the engine, with `jayMassKg` and a capsule shape. His parts come later.
- **He meets the world as any body does:** mass, speed and contact, by L4–L6. There are no separate judges for landing, the side or below: what he hits, he hits.
- **His controller drives him and doesn't place him.** It sets target velocities and applies impulses (run, jump, air control, wall jump) through the engine, so his moves stay his moves, and outside forces (a hit, a blast, a seesaw) act on him for free.
- **One-way lines are contact filters:** in `preSolve`, a line contact is disabled unless he arrives from above, which is the standard one-way platform. A fast hit from below or the side is the same contact: filtered when it's movement, and solid when it strikes. That makes the threshold one number on one contact, not a rule per direction.
- **Determinism is unchanged:** Planck is deterministic, and his state is engine state on the fixed step.

## The feel that must stay

These stay within 5% of ADR-025's numbers, measured in the lab: jump height, run speed and acceleration, air control, wall-jump height and distance, and ledge-catch reach. It's checked by the owner playing. What may change is how he reacts to being hit, pushed or launched, which is the point.

## The spike (first, small)

On its own branch, preview builds only:
1. Jay as a capsule with a target-velocity controller.
2. One-way lines through `preSolve`.
3. Ground snapping, so he doesn't float off slopes or steps.

It's measured against today's Jay on the numbers above, plus frame cost. Then the owner plays both, with a switch in the pause menu.
- **If it passes,** the impacts rules collapse to "Jay is a body", and the push chain and landing judges are retired in a follow-up.
- **If it fails,** we stay kinematic and keep the judges, and this ADR records why.

## Consequences

- The impacts PR stops building controller judges. Its behaviour tests (the drop ladder, side ladder, from below, diagonal, ledge catch, mirror) become the spike's acceptance tests.
- ADR-029's decisions 5 (standing load) and 6 (the push chain) become plain contact physics once the switch lands.
