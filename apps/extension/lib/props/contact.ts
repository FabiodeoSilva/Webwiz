// Contact (P2 A1): the wizard meeting matter: strikes (L4–L6), thrown props as hitters,
// prop surfaces under his feet, a landing's push, and where thrown props met the page.
import type { Hit, Hitter, PropSurface, StrikeRecord, StrikeResult } from "@webwiz/sim";
import type { Host, PropsOptions } from "./host";

export const installContact = (host: Host, _o: PropsOptions): void => {
  /**
   * A strike by the wizard (P1, L4–L6): a kick, or a landing being judged. What breaks
   * off leaves the page in this same call (absorb), so a judged landing sees the hole.
   */
  host.strike = (r: StrikeRecord): StrikeResult => {
    if (!host.physics || !host.pieces || (host.pieces.count() === 0 && host.props.size === 0)) return { hit: "none" };
    const result = host.physics.strike(r, host.gate());
    const demand = host.physics.takeCapacityDemand();
    host.absorb();
    if (demand && r.prop === undefined && result.hit === "piece" && result.loose === null) {
      host.capacityRefusals++;
      if (host.wizardAt) host.reclaimFor(host.wizardAt, demand);
    }
    // A solver release is provisional until the source and views publish.
    if (result.hit==="piece" && result.loose!==null && ![...host.props.values()].some(p=>p.body===result.loose)) return {...result,loose:null};
    // The lab's 04 reading (owner, 2026-12-29): the blow that freed it, beside its mass and speed.
    if (__PHYSICS_PREVIEW__ && result.hit === "piece" && result.loose !== null) {
      host.struck.set(result.loose, Math.hypot(result.impulse.x, result.impulse.y));
      if (host.struck.size > 256) host.struck.delete(host.struck.keys().next().value!);
    }
    return result;
  };
  /** Where thrown props met the page since the last call (ADR-021, decision 2). */
  host.takeHits = (): Hit[] => host.physics?.takeHits() ?? [];
  /** M3 combat: thrown props in flight this step, their boxes and speeds (a bug they touch fast enough is squashed). */
  host.hitters = (): Hitter[] => {
    if (!host.physics) return [];
    const out: Hitter[] = [];
    for (const p of host.props.values()) {
      if ((p.phase !== "flying" && p.phase !== "throwing") || p.body === null) continue;
      const s = host.physics.prop(p.body);
      const speed = Math.hypot(s.vx, s.vy);
      if (host.physics.fixtureBody(p.body)) {
        for (const a of host.physics.atoms(p.body)) {
          const c = Math.abs(Math.cos(a.angle)), d = Math.abs(Math.sin(a.angle));
          const w = a.w*c + a.h*d, h = a.w*d + a.h*c;
          out.push({ x:a.x-w/2, y:a.y-h/2, w, h, speed });
        }
      } else out.push({ x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h, speed });
    }
    return out;
  };
  /** This step's prop surfaces for the wizard (ADR-023, decision 3); carried props aren't any. */
  host.surfaces = (): PropSurface[] => host.physics?.surfaces() ?? [];
};
