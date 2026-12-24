// Force fields (P2 A5): the solver's gravity and the fields it doesn't cover. Before each
// step every awake dynamic body gets mass × the fields' acceleration at its centre, props
// then compounds, each in id order. A sleeping body stays asleep: a field doesn't wake it.
import { Vec2, type Body } from "planck";
import type { ForceField } from "@webwiz/content";
import { extraFields, fieldAt, gravityOf, validFields } from "../fields.js";
import { type Host, m, px } from "./host.js";

export const installFields = (host: Host): void => {
  /** False, changing nothing, for fields the sim can't apply. */
  host.setFields = (fields: readonly ForceField[]): boolean => {
    if (!validFields(fields)) return false;
    const g = gravityOf(fields);
    host.world.setGravity(Vec2(m(g.ax), m(g.ay)));
    host.extraFields = extraFields(fields);
    return true;
  };
  /** The extra fields' acceleration at a document point, px/s² (Jay's, through the controller); null with none. */
  host.fieldAt = (x: number, y: number) => (host.extraFields.length ? fieldAt(host.extraFields, x, y) : null);
  host.applyFields = (): void => {
    if (host.extraFields.length === 0) return;
    // A loose compound is a prop too: one body, one force.
    const seen = new Set<Body>();
    const bodies = [
      ...[...host.props.values()].filter((p) => p.mode !== "carried").sort((a, b) => a.id - b.id).map((p) => p.body),
      ...[...host.compounds.values()].filter((c) => c.loose).sort((a, b) => a.id - b.id).map((c) => c.body),
    ];
    for (const body of bodies) {
      if (seen.has(body) || !body.isDynamic() || !body.isAwake()) continue;
      seen.add(body);
      const c = body.getWorldCenter();
      const a = fieldAt(host.extraFields, px(c.x), px(c.y));
      if (a.ax === 0 && a.ay === 0) continue;
      const mass = body.getMass();
      body.applyForceToCenter(Vec2(mass * m(a.ax), mass * m(a.ay)), false);
    }
  };
};
