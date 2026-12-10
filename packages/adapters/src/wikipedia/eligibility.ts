// Eligibility (extension doc, Section 5.2; ADR-024, decision 7 and amendment 1): any
// page of any Wikipedia edition in normal view, every namespace, both skins.
// MediaWiki marks the namespace and the action on <body>. Not the editor, history
// or diff views.
//
// Special pages (namespace -1) play too, with no page identity: they have no page
// ID (0), so nothing is saved, recorded or anchored there. The game turns away the
// ones whose content is an account or settings form (`content`'s closed list, by
// `specialPageOf`).

export const isEligiblePage = (doc: Document): boolean => {
  const classes = doc.body?.classList;
  return !!classes && classes.contains("mediawiki") && classes.contains("action-view");
};

/** Is this a special page (namespace -1)? */
export const isSpecialPage = (doc: Document): boolean => !!doc.body?.classList.contains("ns-special");
