// CI gate "page-action safety", every edition (ADR-024, amendment 1): for each edition
// in content/namespaces.json, links to its special and media pages are refused by
// every local name and alias, and by the canonical names; its other titles are
// followed, colons included. An edition missing from the file follows no colon title.
import { decidePageAction, wikiPath } from "@webwiz/adapters";
import { EDITION_NAMESPACES } from "@webwiz/content";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";

/** A link in a document on `page`'s edition: an element resolves its href against its own document, as the game's page does (R5). */
const docs = new Map<string, Document>();
const link = (href: string, page: URL) => {
  const doc = docs.get(page.origin) ?? (new Window({ url: page.href }).document as unknown as Document);
  docs.set(page.origin, doc);
  const a = doc.createElement("a");
  a.setAttribute("href", href);
  return a as unknown as Element;
};
/** A path as the edition writes it: encoded, spaces as underscores. */
const path = (title: string) => `/wiki/${encodeURIComponent(title.replace(/ /g, "_")).replace(/%3A/g, ":")}`;
const editions = Object.entries(EDITION_NAMESPACES);

describe("page-action safety gate, every edition in content/namespaces.json", () => {
  it("has the editions the fixtures play, every name lowercased and without the canonical ones", () => {
    for (const lang of ["en", "de", "he", "ja"]) expect(EDITION_NAMESPACES).toHaveProperty(lang);
    for (const [, names] of editions) {
      for (const n of [...names.special, ...names.media]) {
        expect(n).toBe(n.toLowerCase());
        expect(n).not.toMatch(/^(special|media)$/);
        expect(n).not.toContain("_");
      }
    }
  });

  it.each(editions)("%s: refuses its special and media pages by every name, follows its other pages", (lang, names) => {
    const page = new URL(`https://${lang}.wikipedia.org/wiki/X`);
    const decide = (title: string) => decidePageAction(link(path(title), page), page, EDITION_NAMESPACES);
    for (const name of ["Special", "special", ...names.special]) {
      expect(decide(`${name}:Random`), `${lang} ${name}`).toEqual({ allowed: false, reason: "special-page" });
    }
    for (const name of ["Media", "media", ...names.media]) {
      expect(decide(`${name}:A.jpg`), `${lang} ${name}`).toEqual({ allowed: false, reason: "media" });
    }
    expect(decide("Kettle")).toEqual({ allowed: true, kind: "wiki-link" });
    expect(decide("Star Wars: Episode IV")).toEqual({ allowed: true, kind: "wiki-link" });
    expect(wikiPath(link(path("Kettle"), page), page, EDITION_NAMESPACES)).toBe("/wiki/Kettle");
  });

  it("an edition missing from the file follows no colon title (default deny)", () => {
    const page = new URL("https://xx-test.wikipedia.org/wiki/X");
    expect(EDITION_NAMESPACES).not.toHaveProperty("xx-test");
    expect(decidePageAction(link("/wiki/Anything:Here", page), page, EDITION_NAMESPACES).allowed).toBe(false);
    expect(decidePageAction(link("/wiki/Kettle", page), page, EDITION_NAMESPACES)).toEqual({ allowed: true, kind: "wiki-link" });
  });

  it("an inherited property is no edition", () => {
    const page = new URL("https://constructor.wikipedia.org/wiki/X");
    expect(decidePageAction(link("/wiki/A:B", page), page, EDITION_NAMESPACES).allowed).toBe(false);
  });
});
