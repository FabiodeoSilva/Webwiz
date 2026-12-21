// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { createCssomWatch } from "../lib/cssom-watch";

it("notices CSSOM-only edits, additions and removals but ignores our own masks", () => {
  const site = new CSSStyleSheet();
  const mask = new CSSStyleSheet();
  const original = document.adoptedStyleSheets;
  try {
    site.replaceSync("p { color: red; }");
    mask.replaceSync("p { opacity: 0; }");
    document.adoptedStyleSheets = [site, mask];
    const poll = createCssomWatch(document, (s) => s === mask);
    expect(poll()).toBe(false);
    mask.replaceSync("p { opacity: 1; }");
    expect(poll()).toBe(false);
    site.replaceSync("p { color: blue; }");
    expect(poll()).toBe(true);
    expect(poll()).toBe(false);
    site.insertRule("div { color: green; }");
    expect(poll()).toBe(true);
    site.deleteRule(0);
    expect(poll()).toBe(true);
    document.adoptedStyleSheets = [mask];
    expect(poll()).toBe(true);
  } finally { document.adoptedStyleSheets = original; }
});
