// Universal Web Matter, U1: material and assembly are plain simulation inputs.
// No source tags, browser data, or runtime dependency on content. Explicit bond topology is independent of the material and fracture policy.
import type { PiecePhysics, PropKind, PropPhysics } from "@webwiz/content";

export const PX_PER_M = 32;

/** All quantities are game units, with lengths in CSS px and mass in kg. */
export type MatterMaterial = Readonly<{
  density: number;
  friction: number;
  restitution: number;
  attachmentFloorKg: number;
  attachmentSpeed: number;
  bondFloorKg: number;
  cohesionSpeed: number;
  /** Load capacity: the sustained impulse per step its attachment holds, N·s (impact strength is attachmentSpeed × mass). */
  loadCapacity: number;
  /** Optional along-bond impulse limit per kg for loose-body fracture. */
  axialSpeed?: number;
  /** B2: the last attachment edge a blow peels becomes a hinge to the page instead of letting go. */
  weldBreaksTo?: "hinge";
  /**
   * P3 B1, brittleness: the share of a blow's load, 0 to 1, that runs on past a weld it breaks,
   * levered from the break. 0 or absent (words): the first break on a side ends the crack.
   */
  crackCarry?: number;
}>;

export type MatterFracture =
  | Readonly<{ mode: "progressive" }>
  | Readonly<{
      /** Shatter cuts every internal bond; release keeps the connected body. */
      mode: "shatter" | "release";
      /** Never release an incomplete authored cohort. Any positive count is valid. */
      count: number;
      threshold: Readonly<{ basis: "contact-attachment" } | { basis: "total-mass"; speed: number }>;
    }>;

/** Kind labels the legacy prop record, but never determines fracture or mass. */
export type MatterBond = Readonly<{
  a: string; b: string;
  /** Optional authored contact/hinge in document px at admission. */
  point?: Readonly<{ x: number; y: number }>;
  /** Cross section of the bond in px. Default: projected common width. */
  spanPx?: number;
  /** Relative strength of this connection, independent of the end materials. */
  strength?: number;
}>;
export type MatterAssembly = Readonly<{
  fracture: MatterFracture;
  propKind: PropKind;
  bonds?: readonly MatterBond[];
  /** Opt into actual fixture contact geometry instead of a filled bounds proxy. */
  geometry?: "fixtures";
  /**
   * B2 rope (the architect's ruling: authored data only in Season 0; nothing on the page
   * creates one). Once loose, the assembly hangs from the page by its atom `atom`, at that
   * atom's home centre, on a rope at most `lengthPx` long: a maximum distance, no stiffness.
   * Over `strength` (kg·px/s a step, as a hinge's) it lets go with the cut.
   */
  rope?: MatterRope;
}>;
export type MatterRope = Readonly<{ atom: string; lengthPx: number; strength: number }>;
export const progressiveMatter = (): MatterAssembly => ({ fracture: { mode: "progressive" }, propKind: "word" });

/** Compatibility defaults for P1/P2. Hosts can supply any material instead. */
export const defaultMatterMaterial = (physics: PropPhysics, tuning: PiecePhysics): MatterMaterial => {
  const floor = tuning.minAreaPx2 * physics.density.word / (PX_PER_M * PX_PER_M);
  return {
    density: physics.density.word, friction: physics.friction, restitution: physics.restitution,
    attachmentFloorKg: floor, attachmentSpeed: tuning.attachSpeed,
    bondFloorKg: floor, cohesionSpeed: tuning.cohesionSpeed, loadCapacity: tuning.loadCapacity,
    ...(tuning.looseAxialSpeed !== undefined ? { axialSpeed: tuning.looseAxialSpeed } : {}),
    ...(tuning.weldBreaksTo !== undefined ? { weldBreaksTo: tuning.weldBreaksTo } : {}),
  };
};

export const validMatterMaterial = (m: MatterMaterial): boolean =>
  Number.isFinite(m.density) && m.density > 0 &&
  [m.friction, m.restitution, m.attachmentFloorKg, m.bondFloorKg, m.loadCapacity].every((n) => Number.isFinite(n) && n >= 0) &&
  m.restitution <= 1 &&
  [m.attachmentSpeed, m.cohesionSpeed].every((n) => Number.isFinite(n) && n > 0) &&
  (m.axialSpeed === undefined || (Number.isFinite(m.axialSpeed) && m.axialSpeed > 0)) &&
  (m.weldBreaksTo === undefined || m.weldBreaksTo === "hinge") &&
  (m.crackCarry === undefined || (Number.isFinite(m.crackCarry) && m.crackCarry >= 0 && m.crackCarry <= 1));

export const validMatterAssembly = (assembly: MatterAssembly): boolean => {
  const f = assembly.fracture;
  const r = assembly.rope;
  return (r === undefined || (typeof r.atom === "string" && Number.isFinite(r.lengthPx) && r.lengthPx >= 0 && Number.isFinite(r.strength) && r.strength > 0)) &&
    (assembly.geometry === undefined || assembly.geometry === "fixtures") && (f.mode === "progressive" || ((f.mode === "shatter" || f.mode === "release") &&
    Number.isSafeInteger(f.count) && f.count > 0 &&
    (f.threshold.basis === "contact-attachment" || (f.threshold.basis === "total-mass" &&
      Number.isFinite(f.threshold.speed) && f.threshold.speed > 0))));
};

export const matterMass = (w: number, h: number, material: Pick<MatterMaterial, "density">): number =>
  w * h * material.density / (PX_PER_M * PX_PER_M);

export type MatterBondEnd = { mass: number; h: number; material: MatterMaterial };

export const attachmentStrength = (a: MatterBondEnd): number =>
  Math.max(a.mass, a.material.attachmentFloorKg) * a.material.attachmentSpeed;

/** An atom as its attachment sees it: a letter (P2 B1) carries its word's group. */
export type AttachedEnd = MatterBondEnd & { key: string; attached: boolean; group?: string };

/**
 * What holds atom i to the page (L3): its own attachment, or for a letter its word's: the
 * group's attached atoms, their masses summed (at least the material's floor, once). The members
 * are what crack together when the load is over it; a letter leaves its word only by its bond.
 * The group's attachment is the sum of its members' edges (B2, peeling): `edges[k]` is member k's
 * share, by mass.
 */
export const groupAttachment = (atoms: readonly AttachedEnd[], i: number): { strength: number; members: number[]; edges: number[] } => {
  const a = atoms[i]!;
  if (a.group === undefined) { const s = attachmentStrength(a); return { strength: s, members: [i], edges: [s] }; }
  const members: number[] = [];
  let mass = 0, floor = 0, speed = Infinity;
  for (const [j, b] of atoms.entries()) {
    if (b.group !== a.group || !b.attached) continue;
    members.push(j);
    mass += b.mass;
    floor = Math.max(floor, b.material.attachmentFloorKg);
    speed = Math.min(speed, b.material.attachmentSpeed);
  }
  const strength = Math.max(mass, floor) * speed;
  return { strength, members, edges: members.map((j) => strength * atoms[j]!.mass / mass) };
};

/** The weaker end limits a heterogeneous bond. Homogeneous P1/P2 is unchanged. */
/** A throw's share of the launch speed for a prop of `massKg` (ADR-029 point 10): full up to `fullSpeedKg`, then equal energy. */
export const throwFactor = (massKg: number, fullSpeedKg: number): number =>
  Number.isFinite(massKg) && massKg > 0 ? Math.min(1, Math.sqrt(fullSpeedKg / massKg)) : 0;

export const bondMass = (a: MatterBondEnd, b: MatterBondEnd): number =>
  Math.max(Math.min(a.mass, b.mass), Math.min(a.material.bondFloorKg, b.material.bondFloorKg));

export const cohesionStrength = (a: MatterBondEnd, b: MatterBondEnd): number =>
  bondMass(a, b) * Math.min(a.material.cohesionSpeed, b.material.cohesionSpeed) * Math.min(a.h, b.h);

/** A crack runs on past a weld only as far as the tougher end lets it (P3 B1). */
export const bondCrackCarry = (a: MatterBondEnd, b: MatterBondEnd): number =>
  Math.min(a.material.crackCarry ?? 0, b.material.crackCarry ?? 0);

export const bondAxialSpeed = (a: MatterBondEnd, b: MatterBondEnd): number | undefined => {
  const x = a.material.axialSpeed, y = b.material.axialSpeed;
  return x === undefined ? y : y === undefined ? x : Math.min(x, y);
};

export const shatterThreshold = (policy: Extract<MatterFracture, { mode: "shatter" | "release" }>, atoms: readonly MatterBondEnd[], contact: number): number =>
  policy.threshold.basis === "total-mass"
    ? atoms.reduce((sum, a) => sum + a.mass, 0) * policy.threshold.speed
    : attachmentStrength(atoms[contact]!);
