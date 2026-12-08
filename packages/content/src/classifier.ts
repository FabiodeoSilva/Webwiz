// Classifier rules (extension doc, Section 5.4.1; ADR-010). Data only: the
// adapters' classifier takes these as input. The first rule whose tags match the
// element wins; an element no rule matches is "unknown", a crate (not liftable
// before M3). The MVP ships the first four materials.

export type Material = "paper" | "stone" | "glass" | "wood" | "rope" | "rune" | "echo" | "switch" | "crate";
export type Ability = "liftable";
export type ProfileGeometry = "platform" | "solid" | "ladder" | "inline" | "none";

export type ClassifierRule = {
  /** Lowercase tag names. */
  tags: readonly string[];
  kind: string;
  material: Material;
  geometry: ProfileGeometry;
  abilities: readonly Ability[];
  /**
   * What a grab lifts: the element itself, or the single word under the point
   * (paragraph text). Only with "liftable".
   */
  lift?: "element" | "word";
  inspectKey: string;
};

export const CLASSIFIER_RULES: readonly ClassifierRule[] = [
  { tags: ["a"], kind: "link", material: "rope", geometry: "inline", abilities: ["liftable"], lift: "element", inspectKey: "link" },
  { tags: ["img"], kind: "image", material: "glass", geometry: "solid", abilities: ["liftable"], lift: "element", inspectKey: "image" },
  { tags: ["h2", "h3", "h4", "h5", "h6"], kind: "heading", material: "stone", geometry: "platform", abilities: ["liftable"], lift: "element", inspectKey: "heading" },
  // Lists, tables and quotes get their own materials after M3 (wood, wood, echo).
  { tags: ["p", "dd"], kind: "paragraph", material: "paper", geometry: "platform", abilities: ["liftable"], lift: "word", inspectKey: "paragraph" },
];
