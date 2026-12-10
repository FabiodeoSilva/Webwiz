// A test stand-in for MediaWiki's own collapsible script (jquery.makeCollapsible),
// which the fixtures don't have: capture keeps only MediaWiki's inline config script
// (CLAUDE.md, testing notes). Installed in the page's own world before the summon, it
// does what that script does for the game's purposes: a toggle at the start of each
// collapsible box in the article, a click handler that shows or hides the box's
// content and flips `mw-collapsed`, and autocollapse boxes starting collapsed. The
// game only finds the toggle and presses it (click()); what the toggle does is the
// page's business, which is what this stands in for. The toggle's markup follows
// makeCollapsible's default toggle: a button of type "button", class
// mw-collapsible-toggle, its label in a span.mw-collapsible-text.
import type { Page } from "@playwright/test";

export const installCollapsible = (page: Page): Promise<number> =>
  page.evaluate(() => {
    let made = 0;
    for (const box of document.querySelectorAll<HTMLElement>(".mw-parser-output .mw-collapsible")) {
      const table = box.localName === "table";
      const host = table ? box.querySelector<HTMLElement>(":scope > tbody > tr:first-child > :is(th, td), :scope > caption") : box;
      if (!host) continue;
      const parts = table
        ? [...box.querySelectorAll<HTMLElement>(":scope > tbody > tr")].slice(box.querySelector(":scope > caption") ? 0 : 1)
        : [...box.querySelectorAll<HTMLElement>(":scope > .mw-collapsible-content")];
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "mw-collapsible-toggle mw-collapsible-toggle-default";
      const label = document.createElement("span");
      label.className = "mw-collapsible-text";
      toggle.append(label);
      const set = (collapsed: boolean) => {
        box.classList.toggle("mw-collapsed", collapsed);
        for (const part of parts) part.style.display = collapsed ? "none" : "";
        label.textContent = collapsed ? "show" : "hide";
        toggle.setAttribute("aria-expanded", String(!collapsed));
      };
      toggle.addEventListener("click", () => set(!box.classList.contains("mw-collapsed")));
      host.prepend(toggle);
      set(box.classList.contains("mw-collapsed") || box.classList.contains("autocollapse"));
      made++;
    }
    return made;
  });
