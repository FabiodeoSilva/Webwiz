// Fixture integrity: every page is what tools/fixture-capture wrote, with no
// scripts but MediaWiki's config, its stylesheets saved, and its attribution listed.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { parse } from "parse5";
import type { DefaultTreeAdapterMap } from "parse5";
import { describe, expect, it } from "vitest";
import { enginePairs, manifest, pageHtml, resource, revisionPairs } from "../src/index.js";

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
    for (const p of [...m.pages, ...(m.pairs ?? []), ...(m.skins ?? []), ...(m.revisions ?? []), ...(m.others ?? [])]) expect(attribution).toContain(`oldid=${p.rev}`);
    // Special pages have no revision: by address and capture date.
    for (const p of m.specials ?? []) expect(attribution).toContain(`/wiki/${encodeURIComponent(p.pageName)}) | special page, no revision | ${p.engine} | ${p.capturedAt.slice(0, 10)} |`);
  });

  it("lists every saved page once, and saves no page it doesn't list", () => {
    const listed = [...m.pages, ...(m.pairs ?? []), ...(m.skins ?? []), ...(m.revisions ?? []), ...(m.others ?? []), ...(m.specials ?? [])].map((p) => p.file);
    expect(new Set(listed).size).toBe(listed.length);
    const otherDirs = [...new Set((m.others ?? []).map((p) => `others/${p.lang}`))];
    const saved = ["pages/en", "pairs/en", "skins/en", "revisions/en", "specials/en", ...otherDirs].flatMap((dir) =>
      existsSync(new URL(`../${dir}/`, import.meta.url)) ? readdirSync(new URL(`../${dir}/`, import.meta.url)).map((f) => `${dir}/${f}`) : [],
    );
    expect(saved.sort()).toEqual([...listed].sort());
    // An article and engine is a full page or a content-only capture, never both.
    const pageKeys = new Set(m.pages.map((p) => `${p.pageName} ${p.engine}`));
    expect((m.pairs ?? []).filter((p) => pageKeys.has(`${p.pageName} ${p.engine}`))).toEqual([]);
  });

  it("has spike S11's skins: each at its Vector 2022 page's revision", () => {
    for (const s of m.skins ?? []) {
      expect(s.skin, s.file).toMatch(/^(vector|minerva)$/);
      const base = m.pages.find((p) => p.pageName === s.pageName && p.engine === s.engine);
      expect(base?.rev, `${s.pageName} (${s.skin})`).toBe(s.rev);
    }
  });

  it("has S11's revision pairs: each before a captured legacy revision of its article", () => {
    for (const r of m.revisions ?? []) expect(r.rev, r.pageName).toBeLessThan(r.newRev);
    expect(revisionPairs()).toHaveLength((m.revisions ?? []).length);
  });

  it("has spike S5's pairs: articles in both engines, each at one revision", () => {
    const pairs = enginePairs();
    expect(pairs.length).toBeGreaterThanOrEqual(50);
    for (const p of pairs) expect(p.parsoid.rev, p.pageName).toBe(p.legacy.rev);
  });
});

describe.each((m.pairs ?? []).map((p) => [`${p.pageName} (${p.engine}, content only)`, p] as const))("%s", (_name, pair) => {
  const html = pageHtml(pair);

  it("is the article content alone, with no scripts", () => {
    expect(scripts(parse(html))).toHaveLength(0);
    expect(html).toContain('id="mw-content-text"');
    expect(html).toContain("mw-parser-output");
    expect(html).not.toContain('id="mw-head"'); // none of the page around it
  });
});

describe.each([...m.pages, ...(m.skins ?? [])].map((p) => [`${p.pageName}${p.skin ? ` (${p.skin})` : ""}`, p] as const))("%s", (_name, page) => {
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

// ADR-024, decision 7: other editions and namespaces, in the game's normal view.
describe.each((m.others ?? []).map((p) => [`${p.lang}: ${p.pageName}`, p] as const))("other page %s", (_name, page) => {
  const html = pageHtml(page);
  const found = scripts(parse(html));

  it("keeps exactly one script: MediaWiki's inline config, with this page's identity", () => {
    expect(found).toHaveLength(1);
    expect(found[0]?.text).toContain(`"wgArticleId":${page.pageId}`);
    expect(found[0]?.text).toContain(`"wgCurRevisionId":${page.rev}`);
  });

  it("is a page in normal view, from its own edition", () => {
    expect(html).toMatch(/<body class="[^"]*\baction-view\b[^"]*"/);
    expect(page.url.startsWith(`https://${page.lang}.wikipedia.org/wiki/`)).toBe(true);
  });

  it("has every stylesheet it links saved", () => {
    // Saved, whatever their size (an edition's own site styles can be a line).
    for (const css of page.stylesheets) expect(resource(css), css).not.toBeNull();
  });
});

// ADR-024, amendment 1: special pages, with no page ID or revision.
describe.each((m.specials ?? []).map((p) => [p.pageName, p] as const))("special page %s", (_name, page) => {
  const html = pageHtml(page);
  const found = scripts(parse(html));

  it("keeps exactly one script: MediaWiki's inline config, with page ID 0 and a canonical name", () => {
    expect(found).toHaveLength(1);
    expect(found[0]?.text).toContain(`"wgArticleId":0`);
    expect(found[0]?.text).toMatch(/"wgCanonicalSpecialPageName":"[A-Za-z]+"/);
    expect(page).toMatchObject({ lang: "en", pageId: 0, rev: 0, engine: "legacy" });
  });

  it("is a special page in normal view", () => {
    expect(html).toMatch(/<body class="[^"]*\bns-special\b[^"]*"/);
    expect(html).toMatch(/<body class="[^"]*\baction-view\b[^"]*"/);
  });

  it("has every stylesheet it links saved", () => {
    for (const css of page.stylesheets) expect(resource(css), css).not.toBeNull();
  });
});
