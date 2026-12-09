// The page-action allowlist (extension doc, Section 5.13; ADR-010 tier 3).
// The only path by which the game makes Wikipedia's own page do something.
// Code, not data: remote config may disable entries, never add them.
// Default deny: an element gets an action only if no blocked category applies
// AND an allowlist entry matches it.

export type PageActionKind = "article-link" | "local-toggle" | "audio";

export type BlockedReason =
  | "form" // inside a <form>
  | "submit" // a submit control
  | "editable" // a text input, select, textarea or contenteditable
  | "account-or-edit" // watch, edit, thank, rollback, undo, log in/out, preferences…
  | "special-page" // any Special: page, which include log in/out, preferences and the watchlist
  | "leaves-wiki"; // a link to another site

export type PageActionDecision =
  | { allowed: true; kind: PageActionKind }
  | { allowed: false; reason: BlockedReason | "not-allowlisted" };

type AllowRule = { kind: PageActionKind; matches: (el: Element, page: URL) => boolean };

/**
 * M1 (PR H): main-namespace article links only, Section 5.13's first row; the game
 * follows them with location.assign(path) after the service worker acknowledges
 * (Section 7.3). Local show/hide toggles and audio players come in M2, with their
 * safety tests.
 */
const ALLOWLIST: readonly AllowRule[] = [
  { kind: "article-link", matches: (el, page) => mainNamespacePath(el, page) !== null },
];

// Wikipedia's account and editing controls, by their stable IDs and classes.
const ACCOUNT_OR_EDIT_SELECTOR = [
  "#p-personal", "#pt-login", "#pt-logout", "#pt-createaccount", "#pt-preferences", "#pt-watchlist",
  "#ca-edit", "#ca-ve-edit", "#ca-viewsource", "#ca-watch", "#ca-unwatch", "#ca-history", "#ca-talk",
  "#ca-move", "#ca-delete", "#ca-protect", ".mw-editsection", ".mw-watchlink", ".mw-thanks-thank-link",
  ".mw-rollback-link", ".mw-history-undo",
].join(", ");

const EDITABLE_TAGS = new Set(["input", "textarea", "select"]);

const linkReason = (el: Element, page: URL): BlockedReason | null => {
  const anchor = el.closest("a[href]");
  const href = anchor?.getAttribute("href");
  if (!href || href.startsWith("#")) return null;
  let url: URL;
  try {
    url = new URL(href, page);
  } catch {
    return "leaves-wiki"; // unparseable: treat as unsafe
  }
  if (url.protocol !== "https:" || url.host !== page.host) return "leaves-wiki";
  // action=, veaction= and any other *action parameter edit or change something.
  if ([...url.searchParams.keys()].some((k) => /action$/i.test(k)) || url.pathname.startsWith("/w/")) {
    return "account-or-edit";
  }
  // The whole special namespace, however it's spelled or encoded. Its canonical
  // name works on every wiki; localized names (Spezial:) come with other languages.
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    return "leaves-wiki"; // malformed encoding: treat as unsafe
  }
  if (/^\/wiki\/special:/i.test(path)) return "special-page";
  return null;
};

/** The blocked categories, checked before every action (Section 5.13). */
export const blockedReason = (el: Element, page: URL): BlockedReason | null => {
  if (el.closest("form")) return "form";
  const tag = el.tagName.toLowerCase();
  const type = el.getAttribute("type")?.toLowerCase();
  if (type === "submit" || (tag === "button" && (type === undefined || type === "submit"))) return "submit";
  if (EDITABLE_TAGS.has(tag)) return "editable";
  const editable = el.closest("[contenteditable]");
  if (editable && editable.getAttribute("contenteditable")?.toLowerCase() !== "false") return "editable";
  if (el.closest(ACCOUNT_OR_EDIT_SELECTOR)) return "account-or-edit";
  return linkReason(el, page);
};

// English Wikipedia's namespaces besides the main one, canonical names and aliases
// (the game is English-only in Season 0; other languages add their localized names).
const OTHER_NAMESPACES = new Set([
  "talk", "user", "user talk", "wikipedia", "wikipedia talk", "wp", "wt", "project", "project talk", "file", "file talk",
  "image", "image talk", "media", "mediawiki", "mediawiki talk", "template", "template talk", "help", "help talk",
  "category", "category talk", "portal", "portal talk", "draft", "draft talk", "timedtext", "timedtext talk",
  "module", "module talk", "special", "event", "event talk", "mos", "h", "cat", "p", "t", "u", "ut", "mos talk",
]);

/** The longest title path kept, characters. */
const PATH_MAX = 512;
/** An encoded article path: /wiki/ and a title, nothing that could leave the path (protocol's snapshot schema checks the same). */
const ARTICLE_PATH = /^\/wiki\/[^\s?#<>"'\\]+$/;

/**
 * A link's main-namespace article path ("/wiki/Kettle"), never a full URL, or null:
 * a link on this wiki that no blocked category applies to, to /wiki/ and a title in
 * the main namespace (ADR-023, decision 6). Fragments and queries are dropped.
 */
export const mainNamespacePath = (el: Element, page: URL): string | null => {
  const anchor = el.closest("a[href]");
  const href = anchor?.getAttribute("href");
  if (!anchor || !href || href.startsWith("#") || blockedReason(anchor, page)) return null;
  const url = new URL(href, page); // parseable: blockedReason checked it
  if (url.search !== "" || !url.pathname.startsWith("/wiki/")) return null;
  let title: string;
  try {
    title = decodeURIComponent(url.pathname.slice("/wiki/".length));
  } catch {
    return null;
  }
  if (title === "") return null;
  const colon = title.indexOf(":");
  if (colon > 0 && OTHER_NAMESPACES.has(title.slice(0, colon).replace(/_/g, " ").trim().toLowerCase())) return null;
  return url.pathname.length <= PATH_MAX && ARTICLE_PATH.test(url.pathname) ? url.pathname : null;
};

/** What the game may do with `el` when the player presses interact. Deny unless allowlisted. */
export const decidePageAction = (el: Element, page: URL): PageActionDecision => {
  const reason = blockedReason(el, page);
  if (reason) return { allowed: false, reason };
  const rule = ALLOWLIST.find((r) => r.matches(el, page));
  return rule ? { allowed: true, kind: rule.kind } : { allowed: false, reason: "not-allowlisted" };
};
