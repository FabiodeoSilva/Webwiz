// CI gate "page-action safety" (extension doc, Sections 5.13 and 11.1): only
// allowlisted actions can fire, and the blocked categories hold on every control.
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { audioOf, blockedReason, decidePageAction, toggleOf, wikiPath, type EditionNamespaces } from "../src/index.js";

/**
 * A few editions' names, as content/namespaces.json spells them (every edition's table
 * is checked in the extension's tests, which may read content).
 */
const NS: EditionNamespaces = {
  en: { special: [], media: [] },
  de: { special: ["spezial"], media: ["medium"] },
  he: { special: ["מי", "מיוחד"], media: ["מדיה"] },
  ja: { special: ["特別"], media: ["メディア"] },
};

const page = new URL("https://en.wikipedia.org/wiki/Clockwork_kettle");
const html = readFileSync(new URL("./pages/controls.html", import.meta.url), "utf8");
const doc = new new Window({ url: page.href }).DOMParser().parseFromString(html, "text/html");
const all = [...doc.querySelectorAll("*")] as unknown as Element[];
/** A link in a document at `at`: an element resolves its href against its own document, as the game's page does (R5). */
const anchorOn = (at: string, href: string): Element => {
  const a = new Window({ url: at }).document.createElement("a");
  a.setAttribute("href", href);
  return a as unknown as Element;
};
/**
 * Every element of the controls page the allowlist lets through: the "Read" tab
 * (the article itself, harmless), the article link and the file page's link (a
 * page view in another namespace: ADR-024, decision 7); since M2 A1, the article's
 * two show/hide toggles (a link-like one and a button), with what's inside them; and,
 * since M2 A2, the article's two audio players.
 */
const ALLOWED_ON_CONTROLS_PAGE = [
  "li#ca-view > a",
  "a#article-link",
  "a#file-link",
  "caption# > span",
  "a#collapse-toggle",
  "button#button-toggle",
  "button#button-toggle > span",
  "audio#audio",
  "audio#tmh-audio",
  "audio#tmh-audio > source",
];
const byId = (id: string) => {
  const el = doc.getElementById(id);
  if (!el) throw new Error(`no #${id} in the controls page`);
  return el as unknown as Element;
};

describe("page-action safety gate", () => {
  it("covers a page with every kind of control", () => {
    expect(all.length).toBeGreaterThan(50);
  });

  it("allows nothing outside the allowlist, on every element: links to pages of this edition, and the article's show/hide toggles (M2 A1)", () => {
    const allowed = all.filter((el) => decidePageAction(el, page, NS).allowed);
    for (const el of allowed) {
      const decision = decidePageAction(el, page, NS);
      if (decision.allowed && decision.kind === "local-toggle") {
        expect(toggleOf(el, page, NS), el.localName).not.toBeNull();
        continue;
      }
      if (decision.allowed && decision.kind === "audio") {
        expect(audioOf(el, page, NS)?.localName, el.localName).toBe("audio");
        continue;
      }
      expect(decision, el.localName).toEqual({ allowed: true, kind: "wiki-link" });
      expect(wikiPath(el, page, NS), el.localName).not.toBeNull();
    }
    const label = (el: Element) => (el.id ? `${el.localName}#${el.id}` : `${el.parentElement?.localName}#${el.parentElement?.id} > ${el.localName}`);
    expect(allowed.map(label)).toEqual(ALLOWED_ON_CONTROLS_PAGE);
  });

  it.each([
    ["searchInput", "form"],
    ["searchButton", "form"],
    ["vote", "form"],
    ["vote-submit", "form"],
    ["picker", "editable"],
    ["notes", "editable"],
    ["inside-editable", "editable"],
    ["pt-login", "account-or-edit"],
    ["pt-preferences", "account-or-edit"],
    ["ca-edit", "account-or-edit"],
    ["ca-watch", "account-or-edit"],
    ["section-edit", "account-or-edit"],
    ["thank", "account-or-edit"],
    ["rollback", "account-or-edit"],
    ["undo", "account-or-edit"],
    ["red-link", "account-or-edit"],
    ["special-logout", "special-page"],
    ["external-link", "leaves-wiki"],
    ["other-wiki", "leaves-wiki"],
    ["js-link", "leaves-wiki"],
    ["special-random", "special-page"],
    // Inside show/hide toggles (M2 A1): every blocked category still wins.
    ["toggle-in-form", "form"],
    ["toggle-submit", "submit"],
    ["toggle-input", "editable"],
    ["toggle-editable", "editable"],
    ["toggle-edit", "account-or-edit"],
    ["toggle-outside-link", "leaves-wiki"],
    ["toggle-special", "special-page"],
    // Audio players (M2 A2): the same.
    ["audio-in-form", "form"],
    ["audio-editable", "editable"],
    ["phonos-link", "leaves-wiki"],
  ])("blocks #%s as %s", (id, reason) => {
    expect(blockedReason(byId(id), page, NS)).toBe(reason);
    expect(decidePageAction(byId(id), page, NS)).toEqual({ allowed: false, reason });
  });

  it("checks the element's enclosing link, not just the element itself", () => {
    const inner = doc.createElement("span");
    byId("external-link").appendChild(inner as never);
    expect(blockedReason(inner as unknown as Element, page, NS)).toBe("leaves-wiki");
  });

  it.each([
    ["a visual-editor edit link", "/wiki/Clockwork_kettle?veaction=edit", "account-or-edit"],
    ["a source-editor link", "/wiki/Clockwork_kettle?veaction=editsource", "account-or-edit"],
    ["an encoded special page", "/wiki/Special%3AUserLogout", "special-page"],
    ["a special-page alias", "/wiki/Special:Login", "special-page"],
    ["a lowercase special page", "/wiki/special:userlogin", "special-page"],
    // MediaWiki drops a title's leading colon (and spaces or underscores): still a special page.
    ["a special page after a leading colon", "/wiki/:Special:Preferences", "special-page"],
    ["a special page after an encoded leading colon", "/wiki/%3ASpecial:UserLogout", "special-page"],
    ["a special page after an underscore and a colon", "/wiki/_:Special:Preferences", "special-page"],
    ["a media link after a leading colon", "/wiki/:Media:Toaster.jpg", "media"],
    ["a special page via index.php", "/w/index.php?title=Special:UserLogout", "account-or-edit"],
  ])("blocks %s", (_name, href, reason) => {
    const a = doc.createElement("a");
    a.setAttribute("href", href);
    expect(blockedReason(a as unknown as Element, page, NS)).toBe(reason);
  });

  it("allows a link to a main-namespace article, and anything inside it", () => {
    expect(decidePageAction(byId("article-link"), page, NS)).toEqual({ allowed: true, kind: "wiki-link" });
    const inner = doc.createElement("b");
    byId("article-link").appendChild(inner as never);
    expect(decidePageAction(inner as unknown as Element, page, NS)).toEqual({ allowed: true, kind: "wiki-link" });
  });

  it.each([
    ["a talk page", "/wiki/Talk:Clockwork_kettle"],
    ["a category", "/wiki/Category:Kettles"],
    ["a file page", "/wiki/File:Kettle.jpg"],
    ["a user page", "/wiki/User:Example"],
    ["a project page", "/wiki/Wikipedia:About"],
  ])("allows a link to %s (ADR-024, decision 7: every namespace)", (_name, href) => {
    const a = doc.createElement("a");
    a.setAttribute("href", href);
    expect(decidePageAction(a as unknown as Element, page, NS)).toEqual({ allowed: true, kind: "wiki-link" });
  });

  it.each([
    ["a media link", "/wiki/Media:Kettle.jpg", "media"],
    ["a lowercase encoded media link", "/wiki/media%3AKettle.jpg", "media"],
  ])("blocks %s", (_name, href, reason) => {
    const a = doc.createElement("a");
    a.setAttribute("href", href);
    expect(decidePageAction(a as unknown as Element, page, NS)).toEqual({ allowed: false, reason });
  });

  it.each([
    ["https://de.wikipedia.org/wiki/Wasserkocher", "/wiki/Spezial:Zuf%C3%A4llige_Seite", "special-page"],
    ["https://de.wikipedia.org/wiki/Wasserkocher", "/wiki/Medium:Kessel.jpg", "media"],
    ["https://de.wikipedia.org/wiki/Wasserkocher", "/wiki/Special:Random", "special-page"],
    ["https://he.wikipedia.org/wiki/x", "/wiki/%D7%9E%D7%99%D7%95%D7%97%D7%93:%D7%90%D7%A7%D7%A8%D7%90%D7%99", "special-page"],
    ["https://he.wikipedia.org/wiki/x", "/wiki/%D7%9E%D7%99:x", "special-page"],
    ["https://he.wikipedia.org/wiki/x", "/wiki/%D7%9E%D7%93%D7%99%D7%94:x.jpg", "media"],
    ["https://ja.wikipedia.org/wiki/x", "/wiki/%E7%89%B9%E5%88%A5:%E3%81%8A%E3%81%BE%E3%81%8B%E3%81%9B%E8%A1%A8%E7%A4%BA", "special-page"],
    ["https://ja.wikipedia.org/wiki/x", "/wiki/%E3%83%A1%E3%83%87%E3%82%A3%E3%82%A2:x.jpg", "media"],
    ["https://de.wikipedia.org/wiki/Wasserkocher", "https://en.wikipedia.org/wiki/Kettle", "leaves-wiki"],
  ])("on %s, blocks %s as %s: local names of the special and media namespaces, other editions", (at, href, reason) => {
    const a = anchorOn(at, href);
    expect(decidePageAction(a, new URL(at), NS)).toEqual({ allowed: false, reason });
  });

  it.each([
    ["https://de.wikipedia.org/wiki/Wasserkocher", "/wiki/Kategorie:Haushaltsger%C3%A4t", true],
    ["https://he.wikipedia.org/wiki/x", "/wiki/%D7%A9%D7%99%D7%97%D7%94:x", true],
    ["https://fr.wikipedia.org/wiki/Bouilloire", "/wiki/Th%C3%A9i%C3%A8re", true],
    // An edition whose namespace names aren't known: a colon title might be its special page.
    ["https://fr.wikipedia.org/wiki/Bouilloire", "/wiki/Sp%C3%A9cial:Page_au_hasard", false],
  ])("on %s, follows %s: %s", (at, href, allowed) => {
    const a = anchorOn(at, href);
    expect(decidePageAction(a, new URL(at), NS).allowed).toBe(allowed);
  });

  it.each([
    ["a query", "/wiki/Kettle?oldid=1"],
    ["a bare /wiki/", "/wiki/"],
  ])("denies a link to %s by default", (_name, href) => {
    const a = doc.createElement("a");
    a.setAttribute("href", href);
    expect(decidePageAction(a as unknown as Element, page, NS)).toEqual({ allowed: false, reason: "not-allowlisted" });
  });

  it.each(["collapse-toggle", "button-toggle"])("allows #%s as a show/hide toggle (M2 A1), and anything inside it; the toggle itself is what's pressed", (id) => {
    expect(decidePageAction(byId(id), page, NS)).toEqual({ allowed: true, kind: "local-toggle" });
    const toggle = byId(id).closest(".mw-collapsible-toggle");
    expect(toggleOf(byId(id), page, NS)).toBe(toggle);
    for (const inner of byId(id).querySelectorAll("*")) expect(toggleOf(inner, page, NS)).toBe(toggle);
  });

  it.each([
    ["toggle-orphan", "a toggle with nothing to show or hide"],
    ["toggle-outside-article", "a toggle outside the article (the sidebar, the header)"],
  ])("denies #%s: %s", (id) => {
    expect(toggleOf(byId(id), page, NS)).toBeNull();
    expect(decidePageAction(byId(id), page, NS)).toEqual({ allowed: false, reason: "not-allowlisted" });
  });

  it("denies a toggle that is itself a submit button, from anything inside it", () => {
    const box = doc.createElement("div");
    box.className = "mw-collapsible";
    const button = doc.createElement("button"); // no type: a submit button
    button.className = "mw-collapsible-toggle";
    const text = doc.createElement("span");
    button.appendChild(text);
    box.appendChild(button);
    doc.querySelector(".mw-parser-output")!.appendChild(box);
    expect(toggleOf(text as unknown as Element, page, NS)).toBeNull();
    expect(decidePageAction(text as unknown as Element, page, NS)).toEqual({ allowed: false, reason: "not-allowlisted" });
    box.remove();
  });

  it.each(["audio", "tmh-audio"])("allows #%s as an audio player (M2 A2): the media element is what's played", (id) => {
    expect(decidePageAction(byId(id), page, NS)).toEqual({ allowed: true, kind: "audio" });
    expect(audioOf(byId(id), page, NS)).toBe(byId(id));
  });

  it.each(["audio-in-form", "audio-editable"])("audioOf itself refuses #%s, a player a blocked category covers", (id) => {
    expect(audioOf(byId(id), page, NS)).toBeNull();
  });

  it.each([
    ["tmh-video", "a video: audio players only"],
    ["audio-outside-article", "a player outside the article"],
    ["audio-button", "a button beside a player: the player itself is what's played"],
  ])("denies #%s: %s", (id) => {
    expect(audioOf(byId(id), page, NS)).toBeNull();
    expect(decidePageAction(byId(id), page, NS)).toEqual({ allowed: false, reason: "not-allowlisted" });
  });

  it.each(["footnote", "not-editable", "plain-button"])(
    "leaves #%s to the allowlist, which denies it",
    (id) => {
      expect(blockedReason(byId(id), page, NS)).toBeNull();
      expect(decidePageAction(byId(id), page, NS)).toEqual({ allowed: false, reason: "not-allowlisted" });
    },
  );
});

describe("page-action safety gate: links F never follows (R5, the reviewer's cases; rule 8)", () => {
  const fresh = (html: string, url = page.href) => {
    const d = new new Window({ url }).DOMParser().parseFromString(`<!doctype html><html><head></head><body><div class="mw-parser-output">${html}</div></body></html>`, "text/html");
    return (id: string) => d.getElementById(id) as unknown as Element;
  };

  it("refuses a download link, and anything inside one", () => {
    const get = fresh(`<a id="a" href="/wiki/Kettle" download="kettle.html"><span id="in">Kettle</span></a><a id="b" href="/wiki/Kettle" download>Kettle</a>`);
    for (const id of ["a", "in", "b"]) {
      expect(decidePageAction(get(id), page, NS), id).toEqual({ allowed: false, reason: "download" });
      expect(wikiPath(get(id), page, NS), id).toBeNull();
    }
  });

  it("refuses a link the page's <base> sends elsewhere: the browser's resolution must agree with ours", () => {
    const d = new new Window({ url: page.href }).DOMParser().parseFromString(`<!doctype html><html><head><base href="https://evil.example/"></head><body><a id="a" href="/wiki/Kettle">Kettle</a></body></html>`, "text/html");
    const a = d.getElementById("a") as unknown as HTMLAnchorElement;
    // A browser resolves it to evil.example (happy-dom ignores <base>, so the classifier reads the element itself).
    expect(decidePageAction(a, page, NS)).toEqual({ allowed: false, reason: "leaves-wiki" });
    expect(wikiPath(a, page, NS)).toBeNull();
  });

  it.each([
    ["userinfo", "https://user:secret@en.wikipedia.org/wiki/Kettle"],
    ["a user name only", "https://someone@en.wikipedia.org/wiki/Kettle"],
    ["protocol-relative userinfo", "//someone@en.wikipedia.org/wiki/Kettle"],
    ["a punycode look-alike host", "https://xn--en-wikipedi-j7b.org/wiki/Kettle"],
    ["a homoglyph host (Cyrillic a)", "https://en.wikipedi\u0430.org/wiki/Kettle"],
    ["the edition as a subdomain of another host", "https://en.wikipedia.org.xn--80ak6aa92e.com/wiki/Kettle"],
  ])("refuses %s", (_name, href) => {
    const get = fresh(`<a id="a" href="${JSON.parse(`"${href}"`)}">Kettle</a>`);
    expect(decidePageAction(get("a"), page, NS)).toEqual({ allowed: false, reason: "leaves-wiki" });
    expect(wikiPath(get("a"), page, NS)).toBeNull();
  });

  it("refuses a link with an editable ancestor, from the link or a span inside it", () => {
    const get = fresh(`<div contenteditable="true"><p><a id="a" href="/wiki/Kettle"><span id="in">Kettle</span></a></p></div><div contenteditable="plaintext-only"><a id="b" href="/wiki/Kettle">Kettle</a></div>`);
    for (const id of ["a", "in", "b"]) expect(decidePageAction(get(id), page, NS), id).toEqual({ allowed: false, reason: "editable" });
  });

  it("still follows a plain article link from a nested span (the control case)", () => {
    const get = fresh(`<a id="a" href="/wiki/Kettle"><b><span id="in">Kettle</span></b></a>`);
    expect(decidePageAction(get("in"), page, NS)).toEqual({ allowed: true, kind: "wiki-link" });
    expect(wikiPath(get("in"), page, NS)).toBe("/wiki/Kettle");
  });
});

describe("wikiPath (ADR-023, decision 6; ADR-024, decision 7)", () => {
  const link = (href: string) => {
    const a = doc.createElement("a");
    a.setAttribute("href", href);
    doc.body.appendChild(a);
    return a as unknown as Element;
  };
  it("keeps a page's path, in any namespace, never the full URL, without fragment or query", () => {
    expect(wikiPath(link("/wiki/Talk:Kettle"), page, NS)).toBe("/wiki/Talk:Kettle");
    expect(wikiPath(link("/wiki/Category:Kitchen"), page, NS)).toBe("/wiki/Category:Kitchen");
    expect(wikiPath(link("/wiki/Kettle"), page, NS)).toBe("/wiki/Kettle");
    expect(wikiPath(link("/wiki/Kettle#History"), page, NS)).toBe("/wiki/Kettle");
    expect(wikiPath(link("https://en.wikipedia.org/wiki/Star_Wars:_Episode_IV"), page, NS)).toBe("/wiki/Star_Wars:_Episode_IV");
    expect(wikiPath(link("/wiki/Caf%C3%A9"), page, NS)).toBe("/wiki/Caf%C3%A9");
  });
  it("refuses special and media pages, other sites, edits, queries and fragments alone", () => {
    for (const href of ["/wiki/Media:Toaster.jpg", "/wiki/Special:Random", "/wiki/special:random",
      "https://example.com/wiki/Kettle", "//en.wikipedia.org.evil.example/wiki/Kettle", "/w/index.php?title=Kettle&action=edit", "/wiki/Kettle?action=edit", "#cite_note-1", "/wiki/", "/wiki/%E0%A4%A"]) {
      expect(wikiPath(link(href), page, NS), href).toBeNull();
    }
  });
});
