// Weight on the page (the ruling on ADR-029's T2). An attachment has two capacities: an
// impact strength (an impulse, attachmentStrength, for blows) and a load capacity (a sustained
// impulse per step, F·dt, for weight). Standing on attached matter, his weight per step is
// shared between the attached atoms under his feet by how much of his width each one carries.
// An attachment gives way only after its share passes its load capacity loadBreakSteps steps
// in a row; then it cracks, and what has no attachment left falls loose (L3) as after a strike.
import { AABB } from "planck";
import { FIXED_DT } from "../world.js";
import { type AtomData, type Atom, type Compound, type Host, m, px } from "./host.js";

/** How far below his feet an attached atom still carries him, px: a line's top sits a little above its words. */
const UNDER_PX = 6;

export const installLoad = (host: Host): void => {
  host.overload = new Map<string, number>();
  host.bearOnPage = (): void => {
    const load = host.jayLoad;
    const next = new Map<string, number>();
    const breaking = new Map<number, Set<string>>();
    if (load && "page" in load && host.compounds.size > 0) {
      const { x0, x1, y } = load.page;
      const under: { c: Compound; a: Atom; width: number }[] = [];
      const seen = new Set<string>();
      host.world.queryAABB(new AABB({ x: m(x0), y: m(y - 1) }, { x: m(x1), y: m(y + UNDER_PX) }), (f) => {
        const d = f.getUserData() as AtomData | null;
        if (!d || !("atom" in d)) return true;
        const c = host.compounds.get(d.piece);
        const a = c?.atoms.find((q) => q.key === d.atom);
        if (!c || !a || c.loose || !a.attached || seen.has(a.key)) return true;
        const p = c.body.getPosition();
        const angle = c.body.getAngle();
        const cx = px(p.x) + a.lx * Math.cos(angle) - a.ly * Math.sin(angle);
        const cy = px(p.y) + a.lx * Math.sin(angle) + a.ly * Math.cos(angle);
        const width = Math.min(x1, cx + a.w / 2) - Math.max(x0, cx - a.w / 2);
        if (width <= 0 || cy - a.h / 2 > y + UNDER_PX || cy + a.h / 2 < y) return true;
        seen.add(a.key);
        under.push({ c, a, width });
        return true;
      });
      const total = under.reduce((sum, u) => sum + u.width, 0);
      const perStep = load.massKg * host.world.getGravity().y * FIXED_DT; // N·s this step
      const steps = host.pieceTuning().loadBreakSteps;
      for (const u of under) {
        if ((perStep * u.width) / total <= u.a.material.loadCapacity) continue;
        const count = (host.overload.get(u.a.key) ?? 0) + 1;
        next.set(u.a.key, count);
        if (count >= steps) breaking.set(u.c.id, (breaking.get(u.c.id) ?? new Set()).add(u.a.key));
      }
    }
    host.overload = next;
    for (const id of [...breaking.keys()].sort((a, b) => a - b)) {
      const c = host.compounds.get(id)!;
      const keys = breaking.get(id)!;
      const attached = c.atoms.map((a) => a.attached && !keys.has(a.key));
      const runs = host.runsOf(c.atoms, c.bonds);
      // What would come off: each run with no attachment left. If the gate has no room, it holds this step.
      const off = runs.filter((run) => run.every((j) => !attached[j]));
      if (off.length > 0 && !host.roomFor(off.length, off.flat().map((j) => c.atoms[j]!))) continue;
      c.atoms.forEach((a, j) => {
        if (a.attached && !attached[j]) host.pieceEvents.push({ kind: "cracked", atom: a.key });
        a.attached = attached[j]!;
      });
      for (const k of keys) host.overload.delete(k);
      host.settleRuns(c, runs, 0);
    }
  };
};
