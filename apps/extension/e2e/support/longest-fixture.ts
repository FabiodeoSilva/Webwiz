import { manifest, pageHtml } from "@webwiz/test-fixtures";

// Sorting with pageHtml in the comparator decompresses the same captured pages
// repeatedly, including during Playwright discovery. Measure each exactly once;
// keep manifest order on ties, as the old stable sort did. Cache only the name.
let longest: string | undefined;
export const longestLegacyFixture = (): string => {
  if (longest !== undefined) return longest;
  let length = -1;
  for (const page of manifest().pages) {
    if (page.engine !== "legacy") continue;
    const size = pageHtml(page).length;
    if (size > length) { longest = page.pageName; length = size; }
  }
  if (longest === undefined) throw new Error("no legacy fixture for the budget gate");
  return longest;
};
