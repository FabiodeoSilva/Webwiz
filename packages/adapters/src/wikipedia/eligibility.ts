// Eligibility (extension doc, Section 5.2; ADR-024, decision 7): any page of any
// Wikipedia edition in normal view, every namespace, both skins. MediaWiki marks the
// namespace and the action on <body>. Not the editor, history or diff views.
//
// Special pages (namespace -1) aren't eligible yet: they have no page ID (0), and the
// page identity every game records requires one (`PageRef`); playing them needs a
// format change, which decision 7 rules out. Pending a ruling.

export const isEligiblePage = (doc: Document): boolean => {
  const classes = doc.body?.classList;
  return !!classes && classes.contains("mediawiki") && classes.contains("action-view") && !classes.contains("ns-special");
};
