// Which Wikipedia skin the page uses, from the body's classes: the crash
// report's skin field (extension doc, Section 10.3), and later the layout
// test's skin matrix. Vector 2022 bodies also carry "skin-vector", so the more
// specific class wins.
import { SKINS } from "@webwiz/protocol";

type Skin = (typeof SKINS)[number];

export const skinOf = (doc: Document): Skin => {
  const classes = doc.body?.classList;
  return SKINS.find((skin) => skin !== "other" && classes?.contains(`skin-${skin}`)) ?? "other";
};
