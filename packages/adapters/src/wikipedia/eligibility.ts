// Eligibility (extension doc, Section 5.2): a main-namespace article in normal view.
// MediaWiki marks the namespace and the action on <body>. The selectors are
// verified on captured pages in spike S4.
export const isEligibleArticle = (doc: Document): boolean => {
  const classes = doc.body?.classList;
  return !!classes && classes.contains("mediawiki") && classes.contains("ns-0") && classes.contains("action-view");
};
