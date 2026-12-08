// Classifier rules (extension doc, Section 5.4.1; ADR-010). Data only: the
// adapters' classifier takes these as input. Rules are tried in order and the first
// that matches wins: a rule matches when the element's tag is in `tags` (or the rule
// names none), it carries one of `classes` (if given) and its role is in `roles`
// (if given). An element no rule matches is "unknown", a crate (not liftable
// before M3).
//
// Tier 1 (presence, a reaction when hit, inspect) covers every element. The MVP
// ships four materials: paper, stone, glass, rope. Kinds whose own material comes
// after M3 (lists and tables: wood; code: rune; quotes: echo; controls: switch)
// play as crates until then, with their own kind and inspect text.

export type Material = "paper" | "stone" | "glass" | "wood" | "rope" | "rune" | "echo" | "switch" | "crate";
export type Ability = "liftable";
export type ProfileGeometry = "platform" | "solid" | "ladder" | "inline" | "none";

export type ClassifierRule = {
  /** Lowercase tag names; absent matches any tag (then `classes` or `roles` must be given). */
  tags?: readonly string[];
  /** Class names, any one of which matches (Wikipedia's own classes). */
  classes?: readonly string[];
  /** ARIA roles, from the `role` attribute. */
  roles?: readonly string[];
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

const MATHML = [
  "math", "semantics", "annotation", "annotation-xml", "mrow", "mi", "mo", "mn", "ms", "mtext", "mspace", "mstyle",
  "msub", "msup", "msubsup", "mfrac", "msqrt", "mroot", "mover", "munder", "munderover", "mpadded", "mphantom",
  "menclose", "mtable", "mtr", "mtd", "mmultiscripts", "mprescripts", "none",
];
const SVG = ["svg", "g", "path", "circle", "ellipse", "line", "polyline", "polygon", "rect", "text", "tspan", "defs", "use", "title", "desc"];

const crate = (kind: string, geometry: ProfileGeometry, inspectKey = kind) =>
  ({ kind, material: "crate", geometry, abilities: [], inspectKey }) as const;

export const CLASSIFIER_RULES: readonly ClassifierRule[] = [
  // Wikipedia's own classes first: they refine what the tag alone would say.
  { classes: ["mw-editsection"], ...crate("interface", "none") },
  { tags: ["sup"], classes: ["reference"], ...crate("citation", "inline") },
  { classes: ["mwe-math-element"], ...crate("math", "inline") },
  { tags: ["table"], classes: ["infobox"], ...crate("infobox", "solid") },
  { classes: ["ambox", "ombox", "tmbox", "cmbox", "fmbox", "imbox"], ...crate("notice", "solid") },
  { classes: ["navbox", "navbox-inner", "sistersitebox", "metadata"], ...crate("navigation", "solid") },
  { roles: ["navigation"], ...crate("navigation", "solid") },
  { roles: ["note"], kind: "note", material: "paper", geometry: "platform", abilities: [], inspectKey: "note" },
  { roles: ["button"], ...crate("control", "solid") },

  // The four MVP materials.
  { tags: ["a"], kind: "link", material: "rope", geometry: "inline", abilities: ["liftable"], lift: "element", inspectKey: "link" },
  { tags: ["img"], kind: "image", material: "glass", geometry: "solid", abilities: ["liftable"], lift: "element", inspectKey: "image" },
  { tags: ["picture", "svg"], kind: "image", material: "glass", geometry: "solid", abilities: [], inspectKey: "image" },
  { tags: ["h1", "h2", "h3", "h4", "h5", "h6"], kind: "heading", material: "stone", geometry: "platform", abilities: ["liftable"], lift: "element", inspectKey: "heading" },
  { tags: ["p", "dd"], kind: "paragraph", material: "paper", geometry: "platform", abilities: ["liftable"], lift: "word", inspectKey: "paragraph" },
  {
    tags: ["b", "strong", "i", "em", "u", "s", "small", "big", "sub", "sup", "abbr", "cite", "bdi", "bdo", "span", "mark", "time", "data", "dfn", "q", "wbr", "br", "font", "ins", "del", "ruby", "rt", "rp"],
    kind: "text", material: "paper", geometry: "inline", abilities: [], inspectKey: "text",
  },

  // Kinds whose material comes after M3: crates with their own inspect text.
  { tags: ["ul", "ol", "dl", "menu"], ...crate("list", "platform") },
  { tags: ["li", "dt"], ...crate("list-item", "platform", "list") },
  { tags: ["table"], ...crate("table", "solid") },
  { tags: ["caption", "thead", "tbody", "tfoot", "tr", "td", "th", "colgroup", "col"], ...crate("table-part", "none", "table") },
  { tags: ["pre", "code", "kbd", "samp", "var", "tt"], ...crate("code", "solid") },
  { tags: ["blockquote"], ...crate("quote", "platform") },
  { tags: ["button", "input", "select", "option", "textarea", "label", "form", "fieldset", "legend", "details", "summary"], ...crate("control", "solid") },
  { tags: ["figure"], ...crate("figure", "none") },
  { tags: ["figcaption"], ...crate("caption", "platform") },
  { tags: ["map", "area"], ...crate("image-map", "none") },
  { tags: ["audio", "video", "source", "track"], ...crate("media", "solid") },
  { tags: ["hr"], ...crate("rule", "solid") },
  { tags: MATHML, ...crate("math", "inline") },
  { tags: SVG, ...crate("drawing", "none") },
  { tags: ["div", "section", "article", "aside", "header", "footer", "nav", "main", "center", "address", "hgroup"], ...crate("container", "none") },
  // Present in the markup, never drawn: no presence, no reaction.
  { tags: ["style", "link", "meta", "noscript", "script", "template"], ...crate("hidden", "none") },
];
