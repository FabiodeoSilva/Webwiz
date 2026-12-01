// CI gate "page-action safety" (extension doc, Sections 5.13 and 11.1): only
// allowlisted actions can fire, and the blocked categories hold on every control.
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { blockedReason, decidePageAction } from "../src/index.js";

const page = new URL("https://en.wikipedia.org/wiki/Clockwork_kettle");
const html = readFileSync(new URL("./pages/controls.html", import.meta.url), "utf8");
const doc = new new Window({ url: page.href }).DOMParser().parseFromString(html, "text/html");
const all = [...doc.querySelectorAll("*")] as unknown as Element[];
const byId = (id: string) => {
  const el = doc.getElementById(id);
  if (!el) throw new Error(`no #${id} in the controls page`);
  return el as unknown as Element;
};

describe("page-action safety gate", () => {
  it("covers a page with every kind of control", () => {
    expect(all.length).toBeGreaterThan(50);
  });

  it("allows nothing outside the allowlist, on every element", () => {
    const allowed = all.filter((el) => decidePageAction(el, page).allowed);
    expect(allowed.map((el) => `${el.tagName.toLowerCase()}#${el.id}`)).toEqual([]);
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

  it.each(["article-link", "collapse-toggle", "audio-button", "footnote", "file-link", "not-editable", "plain-button"])(
    "leaves #%s to the allowlist, which denies it until M2",
    (id) => {
      expect(blockedReason(byId(id), page)).toBeNull();
      expect(decidePageAction(byId(id), page)).toEqual({ allowed: false, reason: "not-allowlisted" });
    },
  );
});
