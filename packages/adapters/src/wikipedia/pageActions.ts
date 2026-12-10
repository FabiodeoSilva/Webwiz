// The page-action allowlist (extension doc, Section 5.13; ADR-010 tier 3).
// The only path by which the game makes Wikipedia's own page do something.
// Code, not data: remote config may disable entries, never add them.
// Default deny: an element gets an action only if no blocked category applies
// AND an allowlist entry matches it.
import { langFromHost } from "./identity.js";

export type PageActionKind = "wiki-link" | "local-toggle" | "audio";

export type BlockedReason =
  | "form" // inside a <form>
  | "submit" // a submit control
  | "editable" // a text input, select, textarea or contenteditable
  | "account-or-edit" // watch, edit, thank, rollback, undo, log in/out, preferences…
  | "special-page" // any Special: page, which include log in/out, preferences and the watchlist
  | "media" // a Media: link, straight to a file
  | "leaves-wiki"; // a link to another site

export type PageActionDecision =
  | { allowed: true; kind: PageActionKind }
  | { allowed: false; reason: BlockedReason | "not-allowlisted" };

/** One edition's local names and aliases of the special and media namespaces, lowercased, spaces for underscores. */
export type NamespaceNames = { readonly special: readonly string[]; readonly media: readonly string[] };
/**
 * Every edition's names, by edition code ("de"): `content/namespaces.json`, which
 * tools/namespaces generates (ADR-024, amendment 1). The canonical "special" and
 * "media" work on every edition and aren't listed. An edition not in the table
 * can't tell a namespace from a title with a colon, so its colon titles aren't
 * followed (default deny).
 */
export type EditionNamespaces = Readonly<Record<string, NamespaceNames>>;

type AllowRule = { kind: PageActionKind; matches: (el: Element, page: URL, names: EditionNamespaces) => boolean };

/**
 * Links to pages of the same edition, Section 5.13's first row (ADR-024, decision 7:
 * any namespace but Special: and Media:); the game follows them with
 * location.assign(path) after the service worker acknowledges (Section 7.3). Local
 * show/hide toggles and audio players come in M2, with their safety tests.
 */
const ALLOWLIST: readonly AllowRule[] = [
  { kind: "wiki-link", matches: (el, page, names) => wikiPath(el, page, names) !== null },
];

// Wikipedia's account and editing controls, by their stable IDs and classes. (The
// talk tab is a page view like any other: ADR-024, decision 7.)
const ACCOUNT_OR_EDIT_SELECTOR = [
  "#p-personal", "#pt-login", "#pt-logout", "#pt-createaccount", "#pt-preferences", "#pt-watchlist",
  "#ca-edit", "#ca-ve-edit", "#ca-viewsource", "#ca-watch", "#ca-unwatch", "#ca-history",
  "#ca-move", "#ca-delete", "#ca-protect", ".mw-editsection", ".mw-watchlink", ".mw-thanks-thank-link",
  ".mw-rollback-link", ".mw-history-undo",
].join(", ");

const EDITABLE_TAGS = new Set(["input", "textarea", "select"]);

const linkReason = (el: Element, page: URL, editions: EditionNamespaces): BlockedReason | null => {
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
  // The special and media namespaces, however they're spelled or encoded: their
  // canonical names work on every wiki, their local names on their own edition.
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    return "leaves-wiki"; // malformed encoding: treat as unsafe
  }
  if (!path.startsWith("/wiki/")) return null;
  const prefix = namespaceOf(path.slice("/wiki/".length));
  if (prefix === null) return null;
  const names = namesOf(editions, page);
  if (prefix === "special" || names?.special.includes(prefix)) return "special-page";
  if (prefix === "media" || names?.media.includes(prefix)) return "media";
  return null;
};

/** A title's namespace-like prefix, lowercased with spaces ("user talk"), or null when it has none. */
const namespaceOf = (title: string): string | null => {
  const colon = title.indexOf(":");
  return colon > 0 ? title.slice(0, colon).replace(/_/g, " ").trim().toLowerCase() : null;
};

/** This edition's names, or undefined for an edition not in the table. */
const namesOf = (editions: EditionNamespaces, page: URL): NamespaceNames | undefined => {
  const lang = langFromHost(page.host);
  return lang !== null && Object.hasOwn(editions, lang) ? editions[lang] : undefined;
};

/** The blocked categories, checked before every action (Section 5.13). */
export const blockedReason = (el: Element, page: URL, names: EditionNamespaces): BlockedReason | null => {
  if (el.closest("form")) return "form";
  const tag = el.tagName.toLowerCase();
  const type = el.getAttribute("type")?.toLowerCase();
  if (type === "submit" || (tag === "button" && (type === undefined || type === "submit"))) return "submit";
  if (EDITABLE_TAGS.has(tag)) return "editable";
  const editable = el.closest("[contenteditable]");
  if (editable && editable.getAttribute("contenteditable")?.toLowerCase() !== "false") return "editable";
  if (el.closest(ACCOUNT_OR_EDIT_SELECTOR)) return "account-or-edit";
  return linkReason(el, page, names);
};

/** The longest title path kept, characters. */
const PATH_MAX = 512;
/** An encoded page path: /wiki/ and a title, nothing that could leave the path (protocol's snapshot schema checks the same). */
const ARTICLE_PATH = /^\/wiki\/[^\s?#<>"'\\]+$/;

/**
 * A link's page path ("/wiki/Kettle", "/wiki/Talk:Kettle"), never a full URL, or
 * null: a link on this edition that no blocked category applies to, to /wiki/ and a
 * title in any namespace but Special: and Media: (ADR-024, decision 7), with no
 * query. Fragments are dropped.
 */
export const wikiPath = (el: Element, page: URL, names: EditionNamespaces): string | null => {
  const anchor = el.closest("a[href]");
  const href = anchor?.getAttribute("href");
  if (!anchor || !href || href.startsWith("#") || blockedReason(anchor, page, names)) return null;
  const url = new URL(href, page); // parseable: blockedReason checked it
  if (url.search !== "" || !url.pathname.startsWith("/wiki/")) return null;
  let title: string;
  try {
    title = decodeURIComponent(url.pathname.slice("/wiki/".length));
  } catch {
    return null;
  }
  if (title === "") return null;
  // An edition whose namespace names we don't know: a colon title might be a special page.
  if (namespaceOf(title) !== null && !namesOf(names, page)) return null;
  return url.pathname.length <= PATH_MAX && ARTICLE_PATH.test(url.pathname) ? url.pathname : null;
};

/** What the game may do with `el` when the player presses interact. Deny unless allowlisted. */
export const decidePageAction = (el: Element, page: URL, names: EditionNamespaces): PageActionDecision => {
  const reason = blockedReason(el, page, names);
  if (reason) return { allowed: false, reason };
  const rule = ALLOWLIST.find((r) => r.matches(el, page, names));
  return rule ? { allowed: true, kind: rule.kind } : { allowed: false, reason: "not-allowlisted" };
};
