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
  | "download" // <a download>: the browser saves rather than navigates (rule 8, R5)
  | "leaves-wiki"; // a link to another site, or one whose address isn't one plain same-wiki URL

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
 * Section 5.13's rows. Links to pages of the same edition (ADR-024, decision 7: any
 * namespace but Special: and Media:), which the game follows with
 * location.assign(path) after the service worker acknowledges (Section 7.3); and,
 * since M2 A1, the article's show/hide toggles, which it presses with click(). A link
 * inside a toggle is a link: it matches first, or is blocked as one. Since M2 A2,
 * the article's audio players, which it plays or pauses.
 */
const ALLOWLIST: readonly AllowRule[] = [
  { kind: "wiki-link", matches: (el, page, names) => wikiPath(el, page, names) !== null },
  { kind: "local-toggle", matches: (el, page, names) => toggleOf(el, page, names) !== null },
  { kind: "audio", matches: (el, page, names) => audioOf(el, page, names) !== null },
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

/**
 * Every address the link could go to: its href against the page, against the document's
 * <base> if it has one, and the element's own resolution (what the browser follows).
 * They must agree (R5): a <base> elsewhere is a link elsewhere. Null when unparseable.
 */
const resolutions = (anchor: Element, href: string, page: URL): URL[] | null => {
  try {
    const out = [new URL(href, page)];
    const base = anchor.ownerDocument?.querySelector("base[href]")?.getAttribute("href");
    if (base) out.push(new URL(href, new URL(base, page)));
    const own = (anchor as { href?: unknown }).href;
    if (typeof own === "string" && own !== "") out.push(new URL(own));
    return out;
  } catch {
    return null;
  }
};

const linkReason = (el: Element, page: URL, editions: EditionNamespaces): BlockedReason | null => {
  const anchor = el.closest("a[href]");
  const href = anchor?.getAttribute("href");
  if (!anchor || !href || href.startsWith("#")) return null;
  if (anchor.hasAttribute("download")) return "download";
  const all = resolutions(anchor, href, page);
  if (!all) return "leaves-wiki"; // unparseable: treat as unsafe
  const url = all[0]!;
  if (all.some((u) => u.href !== url.href)) return "leaves-wiki";
  // Userinfo never belongs in a link to an article; the host check alone ignores it.
  if (url.protocol !== "https:" || url.host !== page.host || url.username !== "" || url.password !== "") return "leaves-wiki";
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

/**
 * A title's namespace-like prefix, lowercased with spaces ("user talk"), or null when
 * it has none. MediaWiki drops leading colons, spaces and underscores ("/wiki/:Special:X"
 * is Special:X), so they're dropped here too.
 */
const namespaceOf = (title: string): string | null => {
  const bare = title.replace(/^[:\s_]+/, "");
  const colon = bare.indexOf(":");
  return colon > 0 ? bare.slice(0, colon).replace(/_/g, " ").trim().toLowerCase() : null;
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

/** MediaWiki's show/hide control on a collapsible box or section (jquery.makeCollapsible). */
const TOGGLE_SELECTOR = ".mw-collapsible-toggle";

/**
 * The show/hide toggle `el` belongs to, the element to press (Section 5.13's second
 * row, M2 A1), or null. Only a toggle inside the article (`.mw-parser-output`) that
 * has a collapsible to show or hide, never one that would itself be blocked (a
 * submit button, an edit control) or wraps a link or a control, and never through
 * a link: a link inside a toggle is decided as a link.
 */
export const toggleOf = (el: Element, page: URL, names: EditionNamespaces): Element | null => {
  const toggle = el.closest(TOGGLE_SELECTOR);
  if (!toggle || !toggle.closest(".mw-parser-output") || !toggle.parentElement?.closest(".mw-collapsible")) return null;
  const href = el.closest("a[href]")?.getAttribute("href");
  if (href !== undefined && href !== null && !href.startsWith("#")) return null;
  if (blockedReason(toggle, page, names) !== null) return null;
  // A plain toggle holds its label and nothing else: one wrapping a link or a control isn't pressed.
  for (const inner of toggle.querySelectorAll("*")) {
    const link = inner.closest("a[href]")?.getAttribute("href");
    if ((link && !link.startsWith("#")) || blockedReason(inner, page, names) !== null) return null;
  }
  return toggle;
};

/**
 * The audio player `el` is (or is inside), the media element to play or pause
 * (Section 5.13's third row, M2 A2), or null. Only an <audio> inside the article
 * (`.mw-parser-output`), as MediaWiki serves its players (TimedMediaHandler), and
 * never one a blocked category covers (a form, an editable area). Video isn't an
 * audio player. A pronunciation button (Phonos) is, without its page script, a link
 * to the sound file on another host: it's decided as a link, which leaves the wiki.
 */
export const audioOf = (el: Element, page: URL, names: EditionNamespaces): Element | null => {
  const audio = el.closest("audio");
  if (!audio || !audio.closest(".mw-parser-output")) return null;
  return blockedReason(audio, page, names) === null ? audio : null;
};
