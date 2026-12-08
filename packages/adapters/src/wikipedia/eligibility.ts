// Eligibility (extension doc, Section 5.2): a main-namespace article in normal view.
// MediaWiki marks the namespace and the action on <body>. The selectors are
// verified on captured pages in spike S4.
import { langFromHost } from "./identity.js";

export const isEligibleArticle = (doc: Document): boolean => {
  const classes = doc.body?.classList;
  return !!classes && classes.contains("mediawiki") && classes.contains("ns-0") && classes.contains("action-view");
};

/**
 * Season 0 plays on the English edition only (week 4 ruling 1; ADR doc, ADR-014).
 * The required host permission still covers every edition: other editions get a
 * toast and the game exits. Right-to-left editions are a Season 1 item.
 */
export const SEASON_EDITIONS: readonly string[] = ["en"];

export const isSupportedEdition = (host: string): boolean => {
  const lang = langFromHost(host);
  return lang !== null && SEASON_EDITIONS.includes(lang);
};
