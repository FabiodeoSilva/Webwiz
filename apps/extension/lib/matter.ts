// Translate measured visual primitives to the same material/assembly input.
// DOM identity, masks and texture snapshots never enter the solver. These
// mappings preserve the current P1–P4 preview feel; later primitives can use
// an existing material or author another numeric profile, without sim branches.
import { IMAGE_MATERIAL, RULE_MATERIAL, SURFACE_AREA_FLOOR_PX2, type PiecePhysics, type PropPhysics } from "@webwiz/content";
import { defaultMatterMaterial, progressiveMatter, type MatterAssembly, type NewAtom } from "@webwiz/sim";
import { paintBonds } from "./paint-pieces";
import { bodyBox, type LiveWord } from "./pieces";
import { isImageSource, isPaintSource, isRuleSource } from "./source";

export const matterOf = (words: readonly LiveWord[], physics: PropPhysics, tuning: PiecePhysics): { atoms: NewAtom[]; assembly: MatterAssembly } => {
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
      ? { ...base, attachmentFloorKg: perPx * w.box.h, bondFloorKg: 0, cohesionSpeed: RULE_MATERIAL.cohesionSpeed }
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
