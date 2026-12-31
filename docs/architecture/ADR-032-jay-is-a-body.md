# ADR-032: Jay is a body

**Status:** accepted as the direction (architect and owner, 2026-12-31). Walking stays as it is; only out-of-control Jay is a dynamic body. The switch lands after the spike passes the owner's check. It supersedes ADR-029's decision that Jay is kinematic.

## Context

ADR-029 kept Jay kinematic: his controller moves him directly, and the engine feels him only through what the controller reports (his standing weight, and the strikes the judges send). That choice protected his feel, but it made every interaction a translation rule: landings, ledge catches, pushes, the push chain, impacts per face. Each new case needed its own judge. The owner's principle is one law for everything, and the translation rules break it.

## Decision (amended the same day with the owner: two states, one body)

Jay has two states, and the switch between them is the only rule.

- **In control** (walking, running, his own jumps and wall jumps, ledge catches): exactly as today. Kinematic, driven by his controller, with ADR-025's feel untouched. His own moves never break anything, because they stay below `strikeSpeedMin`.
- **Out of control** (thrown, knocked back, launched, blasted, or falling harder than `hardLandingDropPx`): his body becomes a **dynamic body** in the engine (Planck `setType`), with `jayMassKg`, a capsule shape and his current velocity. From then on he is a body like a crate:
  - gravity, collisions, bounces and spin;
  - breaking by L4–L6, in every direction, with no judges;
  - he can't catch ledges; he flails.
- **Into out-of-control:** an outside impulse above a threshold, or a fall past the hard-landing height. The drop formula is no longer needed, because the body's real speed is the energy.
- **Back in control:** once he's on the ground and slower than a threshold for a few steps, he gets up in a short recovery, and the controller takes over again (`setType` kinematic) from where he lies.
- **Determinism is unchanged:** Planck is deterministic, and both states run on the fixed step.

## What this replaces

The per-face impact judges, the landing judge for hard falls, and the strike-speed rules in `impacts.md`. Once the switch works, impacts are just contacts of the out-of-control body. Walking and jumping keep today's code.

## The spike (first, small)

On its own branch, preview builds only:
1. `setType` dynamic on a big knockback or a hard fall, with the capsule, his mass and his velocity.
2. Recovery on the ground, back to kinematic.
3. A thrown Jay, a hard fall and a knockback, played.

**The checks:**
- Walking and jumping unchanged (the existing movement tests pass untouched).
- The impacts behaviour tests pass from real contacts: the drop ladder, the side ladder, from below, diagonal and mirror.
- The frame cost is reported.
- The owner plays it, with a switch in the pause menu.

## Consequences

- The impacts PR stops building controller judges. Its behaviour tests (the drop ladder, side ladder, from below, diagonal, mirror) become the spike's acceptance tests. Ledge catches stay in control, as today.
- ADR-029's decisions 5 (standing load) and 6 (the push chain) stay for the in-control state.
