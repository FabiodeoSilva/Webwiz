// Fixture integrity: every page is what tools/fixture-capture wrote, with no
// scripts but MediaWiki's config, its stylesheets saved, and its attribution listed.
import { existsSync, readFileSync } from "node:fs";
import { parse } from "parse5";
import type { DefaultTreeAdapterMap } from "parse5";
import { describe, expect, it } from "vitest";
import { manifest, pageHtml, resource } from "../src/index.js";

type Node = DefaultTreeAdapterMap["childNode"] | DefaultTreeAdapterMap["document"];
const scripts = (n: Node, out: { src?: string; text: string }[] = []) => {
  if ("tagName" in n && n.tagName === "script") {
    out.push({
      src: n.attrs.find((a) => a.name === "src")?.value,
      text: n.childNodes.map((c) => ("value" in c ? String(c.value) : "")).join(""),
    });
  }
  for (const c of "childNodes" in n ? n.childNodes : []) scripts(c as Node, out);
  return out;
};

const m = manifest();

describe("fixture manifest", () => {
  it("lists the pages slice 2 is built against", () => {
    expect(m.pages.map((p) => p.pageName)).toEqual(expect.arrayContaining(["Toaster", "Kettle", "Photosynthesis"]));
  });

  it("names every page in ATTRIBUTION.md with its revision (CC BY-SA 4.0)", () => {
    const attribution = readFileSync(new URL("../ATTRIBUTION.md", import.meta.url), "utf8");
    expect(attribution).toContain("CC BY-SA 4.0");
    for (const p of m.pages) expect(attribution).toContain(`oldid=${p.rev}`);
  });
});

describe.each(m.pages.map((p) => [p.pageName, p] as const))("%s", (_name, page) => {
  const html = pageHtml(page);
  const found = scripts(parse(html));

  it("keeps exactly one script: MediaWiki's inline config, with this page's identity", () => {
    expect(found).toHaveLength(1);
    expect(found[0]?.src).toBeUndefined();
    expect(found[0]?.text).toContain(`"wgArticleId":${page.pageId}`);
    expect(found[0]?.text).toContain(`"wgCurRevisionId":${page.rev}`);
  });

  it("is a main-namespace article in normal view", () => {
    expect(html).toMatch(/<body class="[^"]*\bns-0\b[^"]*"/);
    expect(html).toMatch(/<body class="[^"]*\baction-view\b[^"]*"/);
  });

  it("has every stylesheet it links saved", () => {
    expect(page.stylesheets.length).toBeGreaterThan(0);
    for (const css of page.stylesheets) {
      expect(existsSync(new URL(`../${m.resources[css]}`, import.meta.url))).toBe(true);
      expect(resource(css)?.length).toBeGreaterThan(100);
    }
  });
});
