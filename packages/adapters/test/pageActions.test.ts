// CI gate "page-action safety" (extension doc, Sections 5.13 and 11.1): only
// allowlisted actions can fire, and the blocked categories hold on every control.
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { blockedReason, decidePageAction, mainNamespacePath } from "../src/index.js";

const page = new URL("https://en.wikipedia.org/wiki/Clockwork_kettle");
const html = readFileSync(new URL("./pages/controls.html", import.meta.url), "utf8");
const doc = new new Window({ url: page.href }).DOMParser().parseFromString(html, "text/html");
const all = [...doc.querySelectorAll("*")] as unknown as Element[];
/**
 * Every element of the controls page the allowlist lets through: the "Read" tab
 * (the article itself, harmless; the game only touches links in the content) and
 * the article link.
 */
const ALLOWED_ON_CONTROLS_PAGE = ["li#ca-view > a", "a#article-link"];
const byId = (id: string) => {
  const el = doc.getElementById(id);
  if (!el) throw new Error(`no #${id} in the controls page`);
  return el as unknown as Element;
};

describe("page-action safety gate", () => {
  it("covers a page with every kind of control", () => {
    expect(all.length).toBeGreaterThan(50);
  });

  it("allows nothing outside the allowlist, on every element: in M1, links to main-namespace articles only", () => {
    const allowed = all.filter((el) => decidePageAction(el, page).allowed);
    for (const el of allowed) {
      expect(decidePageAction(el, page), el.localName).toEqual({ allowed: true, kind: "article-link" });
      expect(mainNamespacePath(el, page), el.localName).not.toBeNull();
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
  ])("blocks #%s as %s", (id, reason) => {
    expect(blockedReason(byId(id), page)).toBe(reason);
    expect(decidePageAction(byId(id), page)).toEqual({ allowed: false, reason });
  });

  it("checks the element's enclosing link, not just the element itself", () => {
    const inner = doc.createElement("span");
    byId("external-link").appendChild(inner as never);
    expect(blockedReason(inner as unknown as Element, page)).toBe("leaves-wiki");
  });

  it.each([
    ["a visual-editor edit link", "/wiki/Clockwork_kettle?veaction=edit", "account-or-edit"],
    ["a source-editor link", "/wiki/Clockwork_kettle?veaction=editsource", "account-or-edit"],
    ["an encoded special page", "/wiki/Special%3AUserLogout", "special-page"],
    ["a special-page alias", "/wiki/Special:Login", "special-page"],
    ["a lowercase special page", "/wiki/special:userlogin", "special-page"],
    ["a special page via index.php", "/w/index.php?title=Special:UserLogout", "account-or-edit"],
  ])("blocks %s", (_name, href, reason) => {
    const a = doc.createElement("a");
    a.setAttribute("href", href);
    expect(blockedReason(a as unknown as Element, page)).toBe(reason);
  });

  it("allows a link to a main-namespace article, and anything inside it", () => {
    expect(decidePageAction(byId("article-link"), page)).toEqual({ allowed: true, kind: "article-link" });
    const inner = doc.createElement("b");
    byId("article-link").appendChild(inner as never);
    expect(decidePageAction(inner as unknown as Element, page)).toEqual({ allowed: true, kind: "article-link" });
  });

  it.each([
    ["another namespace", "/wiki/Talk:Clockwork_kettle"],
    ["a category", "/wiki/Category:Kettles"],
    ["a file page", "/wiki/File:Kettle.jpg"],
    ["a query", "/wiki/Kettle?oldid=1"],
    ["a bare /wiki/", "/wiki/"],
  ])("denies a link to %s by default", (_name, href) => {
    const a = doc.createElement("a");
    a.setAttribute("href", href);
    expect(decidePageAction(a as unknown as Element, page)).toEqual({ allowed: false, reason: "not-allowlisted" });
  });

  it.each(["collapse-toggle", "audio-button", "footnote", "file-link", "not-editable", "plain-button"])(
    "leaves #%s to the allowlist, which denies it until M2",
    (id) => {
      expect(blockedReason(byId(id), page)).toBeNull();
      expect(decidePageAction(byId(id), page)).toEqual({ allowed: false, reason: "not-allowlisted" });
    },
  );
});

describe("mainNamespacePath (ADR-023, decision 6)", () => {
  const link = (href: string) => {
    const a = doc.createElement("a");
    a.setAttribute("href", href);
    doc.body.appendChild(a);
    return a as unknown as Element;
  };
  it("keeps a main-namespace article's path, never the full URL, without fragment or query", () => {
    expect(mainNamespacePath(link("/wiki/Kettle"), page)).toBe("/wiki/Kettle");
    expect(mainNamespacePath(link("/wiki/Kettle#History"), page)).toBe("/wiki/Kettle");
    expect(mainNamespacePath(link("https://en.wikipedia.org/wiki/Star_Wars:_Episode_IV"), page)).toBe("/wiki/Star_Wars:_Episode_IV");
    expect(mainNamespacePath(link("/wiki/Caf%C3%A9"), page)).toBe("/wiki/Caf%C3%A9");
  });
  it("refuses other namespaces, other sites, edits, queries and fragments alone", () => {
    for (const href of ["/wiki/File:Toaster.jpg", "/wiki/Help:Contents", "/wiki/Category:Kitchen", "/wiki/Talk:Kettle", "/wiki/Special:Random", "/wiki/special:random", "/wiki/Wikipedia:About", "/wiki/Template_talk:Infobox",
      "https://example.com/wiki/Kettle", "//en.wikipedia.org.evil.example/wiki/Kettle", "/w/index.php?title=Kettle&action=edit", "/wiki/Kettle?action=edit", "#cite_note-1", "/wiki/", "/wiki/%E0%A4%A"]) {
      expect(mainNamespacePath(link(href), page), href).toBeNull();
    }
  });
});
