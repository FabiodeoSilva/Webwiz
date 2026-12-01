// The article content root (ADR-001: "the exact selector is defined per site and skin by the adapter").
export const contentRoot = (doc: Document): Element | null =>
  doc.querySelector("#mw-content-text .mw-parser-output") ?? doc.querySelector(".mw-parser-output");
