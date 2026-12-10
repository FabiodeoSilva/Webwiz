// Page identity: language + page ID + revision (extension doc, Section 5.3; ADR-001 layer 1).
// Primary source: the config MediaWiki writes into an inline <script> in the page
// head. The isolated world can read the script's text, not the page's variables.
// The format is undocumented, so parsing fails safely (null). The API fallback is
// spike S4's work.
import { isPageRef, type PageRef } from "@webwiz/protocol";

/** The wiki language from the host: "en.wikipedia.org" and "en.m.wikipedia.org" → "en". */
export const langFromHost = (host: string): string | null => {
  const match = /^([a-z][a-z0-9-]*)\.(?:m\.)?wikipedia\.org$/.exec(host);
  return match?.[1] && match[1] !== "www" ? match[1] : null;
};

const field = (text: string, name: string): number | null => {
  const match = new RegExp(`"${name}"\\s*:\\s*(\\d+)`).exec(text);
  return match?.[1] ? Number(match[1]) : null;
};

/**
 * The revision on screen. wgRevisionId is it, except that since 2026-12-02
 * anonymous views carry 0 there (found by the F0 week 2 live check): then an old
 * revision is the URL's oldid, and otherwise it's the current one, wgCurRevisionId.
 * With `diff` or `direction` beside oldid, the page shows another revision than
 * oldid names, which only the API can tell: then the identity is unreadable (null).
 */
const displayedRevision = (config: string, location: URL): number | null => {
  const shown = field(config, "wgRevisionId");
  if (shown) return shown;
  const params = location.searchParams;
  if (params.has("diff") || params.has("direction")) return null;
  const oldid = params.get("oldid");
  if (oldid && /^\d+$/.test(oldid)) return Number(oldid);
  return field(config, "wgCurRevisionId");
};

export const readPageIdentity = (doc: Document, location: URL): PageRef | null => {
  const lang = langFromHost(location.host);
  if (!lang) return null;
  const config = configText(doc);
  if (!config) return null;
  const candidate = { lang, pageId: field(config, "wgArticleId"), rev: displayedRevision(config, location) };
  return isPageRef(candidate) ? candidate : null;
};

/** MediaWiki's inline config, from the head's inline scripts only; never body text. */
const configText = (doc: Document): string | undefined =>
  [...doc.head.querySelectorAll("script:not([src])")].map((s) => s.textContent ?? "").find((t) => t.includes('"wgArticleId"'));

/**
 * A special page's canonical name ("Search", "Userlogin"), as MediaWiki writes it in
 * `wgCanonicalSpecialPageName` whatever the edition calls the page, or null when the
 * config has none (ADR-024, amendment 1). Letters, digits and a few marks only.
 */
export const specialPageOf = (doc: Document): string | null => {
  const config = configText(doc);
  const match = config ? /"wgCanonicalSpecialPageName"\s*:\s*"([A-Za-z0-9_-]{1,64})"/.exec(config) : null;
  return match?.[1] ?? null;
};

