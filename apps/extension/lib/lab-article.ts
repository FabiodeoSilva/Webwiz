// The lab's real article (playtest preview builds only): a saved test page's article
// content, put into the lab page as the game's content root, so Jay plays on real
// Wikipedia markup. The saved page carries no scripts; any left, and styles, links and
// edit links, are dropped. Images point back at the media host; links don't navigate.
const DROP = "script, style, link, noscript, .mw-editsection";

export const mountArticle = (main: HTMLElement, html: string, credit: string): void => {
  const doc = main.ownerDocument;
  const saved = new DOMParser().parseFromString(html, "text/html");
  const content = saved.querySelector("#mw-content-text .mw-parser-output");
  const heading = saved.querySelector("#firstHeading")?.textContent?.trim() ?? "";
  if (!content) return;
  for (const el of content.querySelectorAll(DROP)) el.remove();
  for (const img of content.querySelectorAll("img")) {
    const src = img.getAttribute("src");
    if (src?.startsWith("//")) img.setAttribute("src", `https:${src}`);
    const set = img.getAttribute("srcset");
    if (set) img.setAttribute("srcset", set.replace(/(^|\s|,)\/\//g, "$1https://"));
    img.referrerPolicy = "no-referrer";
  }
  const title = doc.createElement("h1");
  title.className = "title";
  title.textContent = heading;
  const note = doc.createElement("p");
  note.className = "credit";
  note.textContent = credit;
  main.classList.add("reading");
  main.replaceChildren(title, note, doc.importNode(content, true));
  // Our copy: a click on a link stays in the lab (the game's own link travel is refused here).
  main.addEventListener("click", (e) => { if ((e.target as Element | null)?.closest?.("a")) e.preventDefault(); }, { capture: true });
};
