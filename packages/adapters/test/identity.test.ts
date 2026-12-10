import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { isEligiblePage, isSpecialPage, langFromHost, readPageIdentity, specialPageOf } from "../src/index.js";

const parse = (html: string, url = "https://en.wikipedia.org/wiki/Clockwork_kettle") =>
  new new Window({ url }).DOMParser().parseFromString(html, "text/html") as unknown as Document;

// The inline config MediaWiki writes into the page head (Vector 2022).
const RLCONF = `<script>document.documentElement.className="client-js";RLCONF={"wgBreakFrames":false,"wgPageName":"Clockwork_kettle","wgTitle":"Clockwork kettle","wgCurRevisionId":1190000001,"wgRevisionId":1190000001,"wgArticleId":4212345,"wgIsArticle":true,"wgAction":"view","wgNamespaceNumber":0,"wgPageContentLanguage":"en"};RLSTATE={"ext.gadget.charinsert-styles":"ready"};</script>`;

describe("langFromHost", () => {
  it.each([
    ["en.wikipedia.org", "en"],
    ["en.m.wikipedia.org", "en"],
    ["simple.wikipedia.org", "simple"],
    ["zh-min-nan.wikipedia.org", "zh-min-nan"],
  ])("%s → %s", (host, lang) => {
    expect(langFromHost(host)).toBe(lang);
  });

  it.each(["www.wikipedia.org", "wikipedia.org", "en.wikipedia.org.evil.example", "en.wiktionary.org"])("rejects %s", (host) => {
    expect(langFromHost(host)).toBeNull();
  });
});

describe("readPageIdentity: from the page's inline config (Section 5.3)", () => {
  it("reads language, page ID and revision", () => {
    const doc = parse(`<html><head>${RLCONF}</head><body></body></html>`);
    expect(readPageIdentity(doc, new URL("https://en.wikipedia.org/wiki/Clockwork_kettle"))).toEqual({
      lang: "en",
      pageId: 4212345,
      rev: 1190000001,
    });
  });

  it("reads the displayed revision, not the current one, on an old revision", () => {
    const old = RLCONF.replace('"wgRevisionId":1190000001', '"wgRevisionId":1100000000');
    const doc = parse(`<html><head>${old}</head><body></body></html>`);
    expect(readPageIdentity(doc, new URL("https://en.wikipedia.org/w/index.php?oldid=1100000000"))?.rev).toBe(1100000000);
  });

  // Since 2026-12-02 anonymous page views carry "wgRevisionId":0, with the real
  // revision only in wgCurRevisionId (found by the live check in F0 week 2).
  const zeroRev = RLCONF.replace('"wgRevisionId":1190000001', '"wgRevisionId":0');

  it("falls back to the current revision when wgRevisionId is 0", () => {
    const doc = parse(`<html><head>${zeroRev}</head><body></body></html>`);
    expect(readPageIdentity(doc, new URL("https://en.wikipedia.org/wiki/Clockwork_kettle"))?.rev).toBe(1190000001);
  });

  it("takes an old revision from the URL's oldid when wgRevisionId is 0", () => {
    const doc = parse(`<html><head>${zeroRev}</head><body></body></html>`);
    expect(readPageIdentity(doc, new URL("https://en.wikipedia.org/w/index.php?title=Clockwork_kettle&oldid=1100000000"))?.rev).toBe(1100000000);
  });

  it.each([
    ["a diff, which shows the diff revision", "diff=1100000005&oldid=1100000000"],
    ["direction=next, which shows the revision after oldid", "oldid=1100000000&direction=next"],
  ])("fails safely on %s when wgRevisionId is 0", (_name, query) => {
    const doc = parse(`<html><head>${zeroRev}</head><body></body></html>`);
    expect(readPageIdentity(doc, new URL(`https://en.wikipedia.org/w/index.php?title=Clockwork_kettle&${query}`))).toBeNull();
  });

  it("fails safely when neither revision field is usable", () => {
    const none = zeroRev.replace('"wgCurRevisionId":1190000001,', "");
    const doc = parse(`<html><head>${none}</head><body></body></html>`);
    expect(readPageIdentity(doc, new URL("https://en.wikipedia.org/wiki/Clockwork_kettle"))).toBeNull();
  });

  it("reads the older mw.config.set format", () => {
    const doc = parse(
      `<html><head><script>(RLQ=window.RLQ||[]).push(function(){mw.config.set({"wgArticleId":77,"wgRevisionId":88,"wgNamespaceNumber":0});});</script></head><body></body></html>`,
    );
    expect(readPageIdentity(doc, new URL("https://simple.wikipedia.org/wiki/X"))).toEqual({ lang: "simple", pageId: 77, rev: 88 });
  });

  it.each([
    ["no config at all", `<html><head></head><body></body></html>`],
    ["a page that doesn't exist (article ID 0)", RLCONF.replace('"wgArticleId":4212345', '"wgArticleId":0')],
    ["a missing revision", RLCONF.replace('"wgRevisionId":1190000001,', "").replace('"wgCurRevisionId":1190000001,', "")],
    ["a config only in the body text", `<html><body><p>"wgArticleId":5,"wgRevisionId":6</p></body></html>`],
  ])("fails safely with %s", (_name, html) => {
    const doc = parse(html.startsWith("<html") ? html : `<html><head>${html}</head><body></body></html>`);
    expect(readPageIdentity(doc, new URL("https://en.wikipedia.org/wiki/X"))).toBeNull();
  });

  it("fails safely off Wikipedia", () => {
    const doc = parse(`<html><head>${RLCONF}</head><body></body></html>`);
    expect(readPageIdentity(doc, new URL("https://example.org/wiki/X"))).toBeNull();
  });
});

describe("isEligiblePage (Section 5.2; ADR-024, decision 7)", () => {
  const body = (classes: string) => parse(`<html><body class="${classes}"></body></html>`);

  it("accepts a main-namespace article in normal view", () => {
    expect(isEligiblePage(body("mediawiki ltr ns-0 ns-subject page-Toaster action-view skin-vector-2022"))).toBe(true);
  });

  it.each([
    ["a talk page", "mediawiki ns-1 ns-talk action-view"],
    ["a category", "mediawiki ns-14 ns-subject action-view skin-vector-2022"],
    ["a user page", "mediawiki ns-2 ns-subject action-view"],
    ["a special page (ADR-024, amendment 1)", "mediawiki ns--1 ns-special action-view"],
  ])("accepts %s: every namespace in normal view", (_name, classes) => {
    expect(isEligiblePage(body(classes))).toBe(true);
  });

  it.each([
    ["the editor", "mediawiki ns-0 action-edit"],
    ["the history", "mediawiki ns-0 action-history"],
    ["a page with no MediaWiki classes", ""],
  ])("rejects %s", (_name, classes) => {
    expect(isEligiblePage(body(classes))).toBe(false);
  });
});


describe("special pages (ADR-024, amendment 1)", () => {
  // Special:Search's config: page ID 0, and the canonical name whatever the edition calls it.
  const SPECIAL = `<script>RLCONF={"wgCanonicalNamespace":"Special","wgCanonicalSpecialPageName":"Search","wgNamespaceNumber":-1,"wgPageName":"Spezial:Suche","wgArticleId":0,"wgCurRevisionId":0,"wgRevisionId":0,"wgIsArticle":false};</script>`;
  const special = parse(`<html><head>${SPECIAL}</head><body class="mediawiki ns--1 ns-special action-view"></body></html>`, "https://de.wikipedia.org/wiki/Spezial:Suche");

  it("is a special page with its canonical name, and no page identity", () => {
    expect(isSpecialPage(special)).toBe(true);
    expect(specialPageOf(special)).toBe("Search");
    expect(readPageIdentity(special, new URL("https://de.wikipedia.org/wiki/Spezial:Suche"))).toBeNull();
  });

  it("an article is no special page and has no special name", () => {
    const doc = parse(`<html><head>${RLCONF}</head><body class="mediawiki ns-0 action-view"></body></html>`);
    expect(isSpecialPage(doc)).toBe(false);
    expect(specialPageOf(doc)).toBeNull();
  });

  it("reads only the head's config, and only a plain name", () => {
    const inBody = parse(`<html><head></head><body class="ns-special">${SPECIAL}</body></html>`);
    expect(specialPageOf(inBody)).toBeNull();
    const odd = parse(`<html><head>${SPECIAL.replace('"Search"', '"Se<arch"')}</head><body></body></html>`);
    expect(specialPageOf(odd)).toBeNull();
  });
});
