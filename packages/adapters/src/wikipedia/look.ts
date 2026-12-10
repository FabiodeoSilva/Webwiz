// A text prop's look (ADR-023, decision 6): the source's font family, size, weight,
// style and color, sampled from its computed style, as a closed record. Only values
// that fit protocol's snapshot schema get through (they end up in our stylesheet);
// when the family can't be kept or a value is out of range, there's no style and the
// prop wears the page's look, sampled once per page. Reads computed style: call it in
// the task after the frame (ADR-019).
import type { PropSnapshot } from "@webwiz/protocol";

export type TextStyle = NonNullable<PropSnapshot["style"]>;

const COLOR = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/;
const NAME = /^[A-Za-z0-9 _-]{1,60}$/;
const FAMILY_MAX = 200;

/** The family list with only plain names kept (quoted when they hold a space), or null when none is. */
export const safeFamily = (family: string): string | null => {
  const names = family
    .split(",")
    .map((n) => n.trim().replace(/^(["'])(.*)\1$/, "$2").trim())
    .filter((n) => NAME.test(n))
    .map((n) => (n.includes(" ") ? `"${n}"` : n));
  const out = names.join(", ");
  return out !== "" && out.length <= FAMILY_MAX ? out : null;
};

type StyleLike = Pick<CSSStyleDeclaration, "fontFamily" | "fontSize" | "fontWeight" | "fontStyle" | "color"> & { direction?: string };

/** The closed style record from a computed style, or null. */
export const textStyleOf = (cs: StyleLike): TextStyle | null => {
  const family = safeFamily(cs.fontFamily);
  const sizePx = Math.round(parseFloat(cs.fontSize) * 100) / 100;
  const weight = Number(cs.fontWeight);
  if (family === null || !(sizePx >= 1 && sizePx <= 200) || !Number.isInteger(weight) || weight < 1 || weight > 1000 || !COLOR.test(cs.color)) return null;
  const style: TextStyle = { family, sizePx, weight, italic: cs.fontStyle !== "normal", color: cs.color };
  // The source's direction (ADR-024, decision 7): right-to-left text stays right to left.
  return cs.direction === "rtl" ? { ...style, dir: "rtl" } : style;
};
