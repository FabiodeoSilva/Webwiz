// Prop physics: the Planck.js wrapper (extension doc, Section 5.8). Planck stays
// behind this file; the rest of the engine sees props as plain records.
//
// - 32 px = 1 m. World coordinates are document px with y down; Planck gets
//   metres, y down, gravity +y.
// - A fixed 60 Hz step: `step()` advances exactly FIXED_DT. The caller's loop
//   decides how many steps a frame runs (loop.ts).
// - Static bodies come from the Level, only near props (≤ maxStaticBodies, in id
//   order, rebuilt every step): line and block-top platforms are one-way edges
//   (a prop lands on them from above and passes through from below, decided in
//   `pre-solve`); solids are boxes. The page's sides and bottom are walls.
// - Carried props are kinematic; thrown props are dynamic bullets (continuous
//   collision detection). Sleeping is on. At most maxDynamicProps props.
// - Deterministic: no clocks, no Math.random. The only randomness, a throw's spin,
//   comes from the seeded generator passed in, and bodies are created and stepped
//   in a fixed order, so the same inputs give the same states on the same runtime.
//   (Planck times each step with Date.now for its own profile; nothing reads it,
//   and it never reaches the simulation.)
//
// The code lives in modules along the matter seams (P2 A1): physics/host.ts (shared state),
// statics, admission, publication, retirement, contact, bodies and structure. This file
// wires them and is the API the engine uses.
import { PX_PER_M } from "./matter.js";
import type { GloveApi } from "./physics/glove.js";
import { initHost, installHost, type Host, px, type PropState, type Hit, type MatterState, type PieceEvent, type PhysicsOptions } from "./physics/host.js";
import { installStatics } from "./physics/statics.js";
import { installAdmission } from "./physics/admission.js";
import { installPublication } from "./physics/publication.js";
import { installRetirement } from "./physics/retirement.js";
import { installContact } from "./physics/contact.js";
import { installBodies } from "./physics/bodies.js";
import { installStructure } from "./physics/structure.js";
import { installJay } from "./physics/jay.js";
import { installJayBody } from "./physics/jay-body.js";
export type { LooseJay } from "./physics/jay-body.js";
import { installPlanes } from "./physics/planes.js";
import { installBoot } from "./physics/boot.js";
export type { Plane } from "./physics/planes.js";
import { installFields } from "./physics/fields.js";
import { installLoad } from "./physics/load.js";
import { installHinges } from "./physics/hinges.js";
import { installDormancy, type DormancyOptions, type DormantInfo } from "./physics/dormancy.js";
export { DEFAULT_DORMANCY, type DormancyOptions, type DormantInfo } from "./physics/dormancy.js";
export { PX_PER_M } from "./matter.js";
export { MAX_HITS, HIT_REPEAT_STEPS } from "./physics/host.js";
export type { PropMode, PropState, Hit, PropMatter, NewProp, NewAtom, AtomState, MatterState, PieceEvent, StrikeRecord, StrikeResult, PhysicsOptions, FractureGate } from "./physics/host.js";

export { GLOVE_MARKER, installGlove, type GloveApi } from "./physics/glove.js";

export const createPhysics = (opts: PhysicsOptions & { glove?: (host: Host) => GloveApi }) => {
  const host = {} as Host;
  installHost(host, opts);
  installStatics(host, opts);
  installAdmission(host, opts);
  installPublication(host, opts);
  installRetirement(host, opts);
  installContact(host, opts);
  installBodies(host, opts);
  installStructure(host, opts);
  installJay(host, opts);
  installJayBody(host);
  installFields(host);
  installLoad(host);
  installHinges(host);
  installDormancy(host);
  installPlanes(host);
  installBoot(host, opts);
  initHost(host, opts);
  const glove = opts.glove ? opts.glove(host) : null;
  return {
    /** The lab's glove (G2): only in builds that pass `installGlove` in; null otherwise. */
    glove,
    setLevel: host.setLevel,
    addProp: host.addProp,
    supports: host.supports,
    bounds: host.bounds,
    bodiesIn: host.bodiesIn,
    carry: host.carry,
    fixtureAt: host.fixtureAt,
    fixtureBody: host.fixtureBody,
    throwProp: host.throwProp,
    /** Whether a throw from his hand has room to be let go (triage ruling 3). */
    mayRelease: host.mayRelease,
    placeProp: host.placeProp,
    removeProp: host.removeProp,
    step: host.step,
    surfaces: host.surfaces,
    setJay: host.setJay,
    /** Out of control (ADR-032 spike, preview): his body becomes a dynamic body; false if there's no room. */
    launchJay: host.launchJay,
    /** His out-of-control body now, or null in control. */
    jayLoose: host.jayLoose,
    /** Back in control: his dynamic body goes. */
    landJay: host.landJay,
    /** His out-of-control body's prop id (not one of the game's props), or null. */
    jayLooseId: () => host.jayLooseId,
    /** The kick's boot for the next step, from the kick's state (ADR-031, ruling 3). */
    setKick: host.setKick,
    /** The boot's pose this step, or null outside the strike's steps. */
    boot: () => host.bootPose,
    /** Bodies in the solver's world (PL4: no boot outlives its strike). */
    bodyCount: () => host.world.getBodyCount(),
    /** PL1: touching contacts across planes (always none). */
    crossPlaneContacts: host.crossPlaneContacts,
    /** The blocks whose pockets behind the page hold Back matter (ADR-031, decision 7), in order. */
    pockets: (): number[] => [...host.pockets.keys()].sort((a, b) => a - b),
    setJayMatter: host.setJayMatter,
    setFields: host.setFields,
    fieldAt: host.fieldAt,
    jayContacts: host.jayContacts,
    bear: host.bear,
    addCompound: host.addCompound,
    activateMatter: host.activateMatter,
    setSupportNetworks: host.setSupportNetworks,
    setContainments: host.setContainments,
    removeCompound: host.removeCompound,
    takeAtom: host.takeAtom,
    takeAtoms: host.takeAtoms,
    takeCapacityDemand: () => {
      const demand = host.capacityDemand;
      host.capacityDemand = null;
      return demand;
    },
    reattach: host.reattach,
    strike: host.strike,
    /** Every compound's atoms where they are now (attached or loose), by id. */
    atoms: host.atomsOf,
    /** Locate the same atom across regrouping, release, carrying and splits. */
    matterAt: (key: string): MatterState | null => {
      for (const c of [...host.compounds.values(), ...host.dormantCompounds().map((d) => d.compound)]) {
        const a = c.atoms.find((a) => a.key === key);
        if (!a) continue;
        const b = host.atomBox(c,a);
        const phase = host.dormantCompound(c.id) ? "settled" : !c.loose ? (a.attached ? "attached" : "suspended")
          : host.props.get(c.id)?.mode === "carried" ? "carried" : c.body.isAwake() ? "dynamic" : "settled";
        return { key:a.key,x:b.x,y:b.y,w:a.w,h:a.h,angle:b.angle,attached:a.attached,body:c.id,phase,
          ...(a.sourceSpan ? { sourceSpan:{ ...a.sourceSpan } } : {}) };
      }
      for (const p of host.props.values()) {
        if (p.matter?.key !== key) continue;
        const at=p.body.getPosition();
        return { key,body:p.id,x:px(at.x),y:px(at.y),w:p.w,h:p.h,angle:p.body.getAngle(),attached:false,
          phase:p.mode==="carried"?"carried":p.body.isAwake()?"dynamic":"settled",
          ...(p.matter.sourceSpan?{sourceSpan:{...p.matter.sourceSpan}}:{}) };
      }
      return null;
    },
    /** A loose compound's hinge to the page (B2): its pivot (document px), the atom it holds by, and its strength (kg·px/s). */
    /** `angle0`: the body's angle when it was first pinned; `limit`: how far either way of it the hinge lets it turn, rad (none: free). */
    hinge: (id: number): { x: number; y: number; atom: string; strength: number; rope?: number; angle0: number; limit?: number } | null => {
      const h = host.hinges.get(id) ?? host.dormantHinge(id); // dormant, it still hangs (ADR-030, amended)
      return h ? { x: h.x, y: h.y, atom: h.atom, strength: h.strength, angle0: h.angle0, ...(h.rope !== undefined ? { rope: h.rope } : {}), ...(h.limit !== undefined ? { limit: h.limit } : {}) } : null;
    },
    /** Stable-key connections still present in a compound (debug/tests). */
    bonds: (id: number): {a:string;b:string}[] => (host.compounds.get(id)?.bonds ?? []).map(({a,b})=>({a,b})),
    /** Compound ids, attached ones then loose ones (dormant ones included: still matter, without bodies; dormant() lists them), each in id order. */
    compounds: (): { attached: number[]; loose: number[] } => {
      const all = [...host.compounds.values(), ...host.dormantCompounds().map((d) => d.compound)].sort((a, b) => a.id - b.id);
      return { attached: all.filter((c) => !c.loose).map((c) => c.id), loose: all.filter((c) => c.loose).map((c) => c.id) };
    },
    /** ADR-030: turn dormancy on (or off with null), the live zone, and whether bodies are under pressure. */
    setDormancy: (o: DormancyOptions | null) => { host.dormancy = o; },
    setActiveRegion: (box: { x: number; y: number; w: number; h: number } | null, pressure = false) => { host.activeRegion = box ? { ...box } : null; host.bodyPressure = pressure; },
    dormant: (): DormantInfo[] => host.dormantInfo(),
    dormantAtoms: (): number => host.dormantAtoms(),
    /** Dormant islands waiting for room under the body cap (triage ruling 1). */
    wakeDeferred: (): number => host.wakeDeferred(),
    dormantReclaimOrder: (): number[] => host.dormantReclaimOrder(),
    /** A strike, a grab or a changed source wakes every dormant island the box meets; the compound ids woken. */
    wakeIn: (box: { x: number; y: number; w: number; h: number }): number[] => host.wakeIn(box),
    /** The host restored a dormant island's matter (L8 at a cap): its record goes. */
    dropDormant: (island: number): number[] => host.dropDormant(island),
    /** Live words now: attached atoms (against maxPieces), and compounds attached and loose. */
    pieceCount: () => ({ atoms: host.attachedAtomCount(), attached: [...host.compounds.values()].filter((c) => !c.loose).length, loose: [...host.compounds.values()].filter((c) => c.loose).length + host.dormantCompounds().length }),
    /** What happened to the live words since the last call, in order (and forgets it). */
    takeEvents: (): PieceEvent[] => host.pieceEvents.splice(0),
    /**
     * One step's cost, counted (the lab's frame profile, owner 2026-12-29): the solver's bodies awake
     * and asleep (statics apart), its contacts and how many of them touch, and its joints.
     */
    census: (): { awake: number; asleep: number; statics: number; contacts: number; touching: number; joints: number } => {
      let awake = 0, asleep = 0, statics = 0, contacts = 0, touching = 0, joints = 0;
      for (let b = host.world.getBodyList(); b; b = b.getNext()) {
        if (b.isStatic()) statics++;
        else if (b.isAwake()) awake++;
        else asleep++;
      }
      for (let c = host.world.getContactList(); c; c = c.getNext()) { contacts++; if (c.isTouching()) touching++; }
      for (let j = host.world.getJointList(); j; j = j.getNext()) joints++;
      return { awake, asleep, statics, contacts, touching, joints };
    },
    /** How many dynamic or carried bodies there are (props and loose pieces). */
    propCount: (): number => host.props.size,
    /** Every prop, in id order. */
    /** I12 (ADR-031): every body in exactly one plane, its fixtures agreeing with its record; the violations, if any. */
    planeViolations: (): string[] => host.planeViolations(),
    props: (): PropState[] => [...host.props.values()].sort((a, b) => a.id - b.id).map(host.state),
    /** A prop's state; a dormant compound's from its record (ADR-030), `dormant: true`. */
    prop: (id: number): PropState => host.dormantState(id) ?? host.state(host.get(id)),
    mass: (id: number): number => {
      const rest = host.dormantCompound(id);
      if (rest) return rest.compound.atoms.reduce((s, a) => s + a.mass, 0);
      const prop = host.get(id);
      const c = host.compounds.get(id);
      if (c && prop.body.isKinematic()) return c.atoms.reduce((s, a) => s + a.mass, 0);
      return prop.body.isKinematic() ? prop.w * prop.h * host.physics.density[prop.kind] / (PX_PER_M * PX_PER_M) : prop.body.getMass();
    },
    /** The hits since the last call, in the order they happened (and forgets them). */
    takeHits: (): Hit[] => host.hits.splice(0),
    /** Static bodies alive now, and how many the props wanted before the cap. */
    statics: () => ({ alive: host.statics.size, wanted: host.staticsWanted }),
    speedCapPx: host.speedCapPx,
    /** The preview paths that ran ("ww-preview-sim-<kind>"), sorted: always empty in a p1 build. */
    previewPaths: (): string[] => [...host.previewRan].sort(),
  };
};


export type Physics = ReturnType<typeof createPhysics>;
