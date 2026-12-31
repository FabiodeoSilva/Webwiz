// Translate measured visual primitives to the same material/assembly input.
// DOM identity, masks and texture snapshots never enter the solver. These
// mappings preserve the current P1–P4 preview feel; later primitives can use
// an existing material or author another numeric profile, without sim branches.
import { IMAGE_MATERIAL, SURFACE_AREA_FLOOR_PX2, type RuleMaterialSpec, type PiecePhysics, type PropPhysics } from "@webwiz/content";
import { defaultMatterMaterial, progressiveMatter, type MatterAssembly, type MatterMaterial, type NewAtom } from "@webwiz/sim";
import { paintBonds } from "./paint-pieces";
import { ruleFlawOf, ruleMaterialOf } from "./rule-pieces";
import { bodyBox, type LiveWord } from "./pieces";
import { isImageSource, isPaintSource, isRuleSource } from "./source";

/** A rule's segment (P3 B1): its rule's material, its weld as strong as its place's flaw makes it. */
export const ruleAtomMaterial = (base: MatterMaterial, attachmentFloorKg: number, selector: string, from: number, spec: RuleMaterialSpec = ruleMaterialOf(selector).spec): MatterMaterial => {
  // A weld fails by bending, its material's strength (P3 B2). The letters' axial yield (glyphs
  // that slide apart along a word, P2) isn't a weld's: on a rule across a support, the support's
  // friction under Jay pulled its welds apart at 8× their bending load.
  const { axialSpeed: _letters, ...weld } = base;
  return { ...weld, attachmentFloorKg, bondFloorKg: 0, cohesionSpeed: spec.cohesionSpeed * ruleFlawOf(selector, Math.round(from * 1e6), spec.flaw), crackCarry: spec.crackCarry };
};

/** `ruleMaterial`: what its rules are made of, in place of what their elements make them (tests). */
export const matterOf = (words: readonly LiveWord[], physics: PropPhysics, tuning: PiecePhysics, ruleMaterial?: RuleMaterialSpec): { atoms: NewAtom[]; assembly: MatterAssembly } => {
  const base = defaultMatterMaterial(physics, tuning);
  // Rules and paint keep their U3 calibration: a floor per px of length from the surface area floor.
  const perPx = base.attachmentFloorKg * SURFACE_AREA_FLOOR_PX2 / tuning.minAreaPx2;
  const first = words[0]?.source;
  // Rules, images and paint are preview kinds: a p1 build has only words.
  // A rule (B1) is progressive matter like a word: the page holds it, its segments weld.
  const assembly: MatterAssembly = !__PHYSICS_PREVIEW__ || (first && isRuleSource(first)) ? progressiveMatter() : first && isImageSource(first)
      ? { fracture: { mode: "shatter", count: first.count, threshold: { basis: "total-mass", speed: IMAGE_MATERIAL.fractureSpeed } }, propKind: "image" }
      : first && isPaintSource(first)
        ? { fracture: { mode: "shatter", count: first.count, threshold: first.layer === "background" && !first.stroke ? { basis: "total-mass", speed: IMAGE_MATERIAL.fractureSpeed } : { basis: "contact-attachment" } }, propKind: "word", bonds: paintBonds(words) }
        : progressiveMatter();
  const atoms = words.map((w): NewAtom => { const b = bodyBox(w); return {
    key: w.key, sourceSpan: w.interval, x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h,
    material: !__PHYSICS_PREVIEW__ ? base : isRuleSource(w.source)
      ? ruleAtomMaterial(base, perPx * w.box.h, w.source.selector, w.source.from, ruleMaterial)
      : isPaintSource(w.source) && (w.source.layer !== "background" || w.source.stroke)
        ? { ...base, attachmentFloorKg: perPx * (w.source.layer === "left" || w.source.layer === "right" ? w.source.whole.w : w.source.whole.h), bondFloorKg: 0 }
      : isImageSource(w.source)
        ? { ...base, density: physics.density.image }
        : base,
    ...(w.sourceSolid !== undefined ? { sourceSolid: w.sourceSolid } : {}),
    // A letter's word (P2 B1): the page holds the word, and its letters hold to each other (L3).
    // A rule's segments (P3 B1) the same way: the page holds the rule.
    ...(w.group !== undefined && !isImageSource(w.source) && !isPaintSource(w.source) ? { group: w.group } : {}),
  }; });
  return { atoms, assembly };
};
