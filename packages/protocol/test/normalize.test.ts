import { describe, expect, it } from "vitest";
import { NORM_VERSION, blockRef, hash53, normalize, quoteOf, type NormBlock } from "../src/index.js";
import { contentTree } from "./support/html.js";

const page = (body: string) => `<!doctype html><html><body><div class="mw-parser-output">${body}</div></body></html>`;
const blocks = (body: string) => normalize(contentTree(page(body)));
const texts = (body: string) => blocks(body).map((b) => [b.kind, b.text]);

describe("normVersion", () => {
  it("is normalization v1: version 5, frozen for English (ADR-001, freeze note; changing it needs an amendment)", () => {
    expect(NORM_VERSION).toBe(5);
  });
});

describe("block extraction", () => {
  it("maps content tags to block kinds, in source order", () => {
    expect(
      texts(`
        <p>Lead.</p>
        <h2>History</h2>
        <ul><li>One</li></ul>
        <blockquote>Quoted.</blockquote>
        <table><caption>Cap</caption><tr><th>H</th><td>D</td></tr></table>
        <figure><a href="/wiki/File:A.jpg"><img></a><figcaption>Fig.</figcaption></figure>
        <h3>Sub</h3><h4>Subsub</h4><h5>Five</h5><h6>Six</h6>`),
    ).toEqual([
      ["p", "Lead."],
      ["heading", "History"],
      ["li", "One"],
      ["quote", "Quoted."],
      ["caption", "Cap"],
      ["cell", "H"],
      ["cell", "D"],
      ["figure", ""],
      ["caption", "Fig."],
      ["heading", "Sub"],
      ["heading", "Subsub"],
      ["heading", "Five"],
      ["heading", "Six"],
    ]);
  });

  it("ignores wrapper elements", () => {
    expect(texts(`<section><div><div><p>Deep</p></div></div></section>`)).toEqual([["p", "Deep"]]);
  });

  it("drops text outside any block", () => {
    expect(texts(`Loose text<div>more loose</div><p>Kept</p>`)).toEqual([["p", "Kept"]]);
  });

  it("gives nested blocks their own text only", () => {
    expect(texts(`<ul><li>Outer<ul><li>Inner</li></ul> tail</li></ul>`)).toEqual([
      ["li", "Outer tail"],
      ["li", "Inner"],
    ]);
    expect(texts(`<blockquote><ul><li>First</li></ul>Second</blockquote>`)).toEqual([
      ["quote", "Second"],
      ["li", "First"],
    ]);
    // Except a quote's own paragraphs, which are its text (normVersion 3, spike S5).
  });

  it("drops empty blocks, except figures", () => {
    expect(texts(`<p> </p><p class="mw-empty-elt"></p><h2></h2><figure><img></figure>`)).toEqual([["figure", ""]]);
  });

  it("numbers blocks in source order", () => {
    expect(blocks(`<p>a</p><p>b</p><p>c</p>`).map((b) => b.index)).toEqual([0, 1, 2]);
  });

  it("passes the adapter's element reference through", () => {
    expect(blocks(`<p>a</p><h2>b</h2>`).map((b) => b.el)).toEqual(["p", "h2"]);
  });
});

describe("formulas (week 4 rulings, 4)", () => {
  const math = `<math class="mwe-math-element mwe-math-element-inline" xmlns="http://www.w3.org/1998/Math/MathML"><semantics><mrow><mi>a</mi><mo>+</mo><mi>b</mi></mrow><annotation encoding="application/x-tex">{\\displaystyle a+b}</annotation></semantics></math>`;

  it("make each math element one U+FFFC: its tokens and TeX are not text", () => {
    const [b] = normalize(contentTree(page(`<p>sides of ${math} and ${math}.</p>`)));
    expect(b?.text).toBe("sides of \uFFFC and \uFFFC.");
  });

  it("join the text around them like an inline element, adding no spaces", () => {
    const [b] = normalize(contentTree(page(`<p>(${math})</p>`)));
    expect(b?.text).toBe("(\uFFFC)");
  });

  it("count as one character in a block's quote and offsets", () => {
    const [b] = normalize(contentTree(page(`<p>${math} is the sum</p>`)));
    expect(b?.text).toBe("\uFFFC is the sum");
    expect(quoteOf(b!.text)).toBe("\uFFFC is the sum");
  });

  it("are a block of their own when displayed alone", () => {
    const blocks = normalize(contentTree(page(`<dl><dd>${math}</dd></dl><p>Then</p>`)));
    expect(blocks.map((b) => b.text)).toEqual(["Then"]); // a dd isn't a block: nothing to anchor beyond the formula's box
  });
});

describe("text cleanup", () => {
  it("collapses all whitespace, including no-break spaces, and trims", () => {
    expect(texts(`<p>  10 km \n\t of   road  </p>`)).toEqual([["p", "10 km of road"]]);
  });

  it("applies Unicode NFC", () => {
    expect(blocks(`<p>Café</p>`)[0]?.text).toBe("Café");
  });

  it("joins inline elements without adding spaces", () => {
    expect(texts(`<p>A <b>bold</b>ly <a href="/wiki/X">linked</a>, <i>it</i>alic</p>`)).toEqual([
      ["p", "A boldly linked, italic"],
    ]);
  });

  it("separates block-level children with a space, however the engine spaced them", () => {
    expect(texts(`<p>line one<br>line two</p>`)).toEqual([["p", "line one line two"]]);
    expect(texts(`<blockquote>a<div>b</div>c</blockquote>`)).toEqual([["quote", "a b c"]]);
  });
});

describe("exclusions (markup only, never computed visibility)", () => {
  it("drops citation markers", () => {
    expect(texts(`<p>Fact.<sup class="reference"><a href="#cite_note-1">[1]</a></sup> More.</p>`)).toEqual([
      ["p", "Fact. More."],
    ]);
    expect(texts(`<p>Fact.<sup class="mw-ref reference" typeof="mw:Extension/ref"><a>[1]</a></sup></p>`)).toEqual([
      ["p", "Fact."],
    ]);
  });

  it("drops [edit] links", () => {
    expect(
      texts(`<div class="mw-heading mw-heading2"><h2 id="History">History</h2><span class="mw-editsection">[<a>edit</a>]</span></div>`),
    ).toEqual([["heading", "History"]]);
  });

  it("drops navboxes, maintenance and metadata boxes, and anything collapsed by default", () => {
    expect(
      texts(`
        <p>Keep</p>
        <div class="navbox"><ul><li>Nav</li></ul></div>
        <table class="vertical-navbox"><tr><td>VNav</td></tr></table>
        <table class="box-Refimprove ambox"><tr><td>Fix me</td></tr></table>
        <div class="metadata"><p>Meta</p></div>
        <table class="mw-collapsible mw-collapsed"><tr><td>Hidden</td></tr></table>
        <div class="collapsed"><p>Hidden too</p></div>`),
    ).toEqual([["p", "Keep"]]);
  });

  it("drops the table of contents and content marked for desktop only (S11: the same blocks on every skin)", () => {
    expect(
      texts(`
        <p>Keep</p>
        <div id="toc" class="toc" role="navigation"><h2>Contents</h2><ul><li class="toclevel-1">1 History</li></ul></div>
        <table class="sidebar nomobile"><tr><td>Sidebar</td></tr></table>
        <div class="shortdescription nomobile noexcerpt">Short</div>`),
    ).toEqual([["p", "Keep"]]);
  });

  it("drops scripts, styles and other non-text elements", () => {
    expect(
      texts(`<style>.x{}</style><p>Text<script>var a = 1;</script><noscript>no js</noscript></p><link rel="x"><meta>`),
    ).toEqual([["p", "Text"]]);
  });
});

describe("infobox rows", () => {
  const infobox = `
    <table class="infobox vcard">
      <tr><th colspan="2" class="infobox-above">Toaster</th></tr>
      <tr><th class="infobox-label">Inventor</th><td class="infobox-data">Alan MacMasters</td></tr>
      <tr><th class="infobox-label">Year</th><td class="infobox-data">1893<sup class="reference">[2]</sup></td></tr>
    </table>`;

  it("makes each row one block, keyed by its label", () => {
    expect(blocks(infobox).map((b) => [b.kind, b.text, b.key])).toEqual([
      ["infobox-row", "Toaster", undefined],
      ["infobox-row", "Inventor Alan MacMasters", "infobox:Inventor"],
      ["infobox-row", "Year 1893", "infobox:Year"],
    ]);
  });

  it("keeps the infobox's caption as a caption block", () => {
    expect(
      blocks(`<table class="infobox"><caption class="infobox-title">Clockwork kettle</caption><tr><th class="infobox-label">Inventor</th><td>Odile</td></tr></table>`).map(
        (b) => [b.kind, b.text, b.key],
      ),
    ).toEqual([
      ["caption", "Clockwork kettle", undefined],
      ["infobox-row", "Inventor Odile", "infobox:Inventor"],
    ]);
  });

  it("reads a label with block markup inside it without emitting extra blocks", () => {
    expect(
      blocks(`<table class="infobox"><tr><th class="infobox-label"><span><li>Born</li></span></th><td>1900</td></tr></table><p>After</p>`).map(
        (b) => [b.kind, b.text, b.key, b.index],
      ),
    ).toEqual([
      ["infobox-row", "Born 1900", "infobox:Born", 0],
      ["p", "After", undefined, 1],
    ]);
  });

  it("only treats rows as infobox rows inside a table with the infobox class", () => {
    expect(texts(`<table class="wikitable"><tr><th>A</th><td>B</td></tr></table>`)).toEqual([
      ["cell", "A"],
      ["cell", "B"],
    ]);
  });
});

describe("stable keys", () => {
  it("keys headings by their text", () => {
    expect(blocks(`<h2 id="Early_life">Early life</h2>`)[0]?.key).toBe("heading:Early life");
  });

  it("keys figures by file name, from either engine's link format", () => {
    expect(blocks(`<figure><a href="/wiki/File:Toaster_2.jpg"><img></a></figure>`)[0]?.key).toBe("file:Toaster 2.jpg");
    expect(blocks(`<figure><a href="./File:Toaster_2.jpg"><img></a></figure>`)[0]?.key).toBe("file:Toaster 2.jpg");
    expect(blocks(`<figure><a href="/wiki/File:Caf%C3%A9.png?x=1"><img></a></figure>`)[0]?.key).toBe("file:Café.png");
  });

  it("keys by the stored file the image shows, when the link names a redirect or another case (S5)", () => {
    const thumb = (name: string) => `//upload.wikimedia.org/wikipedia/commons/thumb/e/e9/${name}/250px-${name}`;
    // Captured on Mount Everest: one engine links the stored file, the other the name as written.
    expect(blocks(`<figure><a href="/wiki/File:Avalanche_on_Everest.jpg"><img src="${thumb("Avalanche_on_Everest.jpg")}"></a></figure>`)[0]?.key).toBe(
      "file:Avalanche on Everest.jpg",
    );
    expect(
      blocks(`<figure><a href="./File:Avalanche_on_Everest.JPG"><img resource="./File:Avalanche_on_Everest.JPG" src="${thumb("Avalanche_on_Everest.jpg")}"></a></figure>`)[0]?.key,
    ).toBe("file:Avalanche on Everest.jpg");
    // Not a thumbnail, and percent-encoded.
    expect(blocks(`<figure><a href="/wiki/File:Cafe.png"><img src="//upload.wikimedia.org/wikipedia/commons/a/a1/Caf%C3%A9.png"></a></figure>`)[0]?.key).toBe(
      "file:Café.png",
    );
  });

  it("never takes the file from the caption: an icon there names another file", () => {
    const icon = "//upload.wikimedia.org/wikipedia/commons/7/7e/Speaker_Icon.svg";
    expect(blocks(`<figure><a href="/wiki/File:Toaster.jpg"><img></a><figcaption><img src="${icon}"> A toaster.</figcaption></figure>`)[0]?.key).toBe(
      "file:Toaster.jpg",
    );
    expect(blocks(`<figure><img><figcaption><a href="/wiki/File:Other.ogg">listen</a></figcaption></figure>`)[0]?.key).toBeUndefined();
  });

  it("keys a lazy image (the mobile skin) the same before and after it loads", () => {
    const url = "//upload.wikimedia.org/wikipedia/commons/thumb/e/e9/Toaster.jpg/250px-Toaster.jpg";
    const before = `<figure><a href="/wiki/File:Toaster.JPG"><span class="lazy-image-placeholder" data-src="${url}"></span></a></figure>`;
    const after = `<figure><a href="/wiki/File:Toaster.JPG"><img class="lazy-image-loaded" src="${url}"></a></figure>`;
    expect(blocks(before)[0]?.key).toBe("file:Toaster.jpg");
    expect(blocks(after)[0]?.key).toBe("file:Toaster.jpg");
  });

  it("leaves the key out when there's no stable name", () => {
    expect(blocks(`<p>x</p><figure><img></figure>`).map((b) => b.key)).toEqual([undefined, undefined]);
  });

  it("leaves a key two blocks share off both: it names neither", () => {
    expect(blocks(`<h2>Notes</h2><p>a</p><h2>Notes</h2><h2>Other</h2>`).map((b) => b.key)).toEqual([
      undefined,
      undefined,
      undefined,
      "heading:Other",
    ]);
    const twice = `<figure><a href="/wiki/File:A.jpg"><img></a></figure>`;
    expect(blocks(twice + twice).map((b) => b.key)).toEqual([undefined, undefined]);
  });

  it("survives a malformed percent-encoding", () => {
    expect(blocks(`<figure><a href="/wiki/File:Bad%E0%A4.jpg"><img></a></figure>`)[0]?.key).toBe("file:Bad%E0%A4.jpg");
  });
});

describe("citation lists", () => {
  it("drops a note's links back to its citations, which differ by engine (S5)", () => {
    const legacy = `<ol class="references"><li id="cite_note-a-2"><span class="mw-cite-backlink">^ <a href="#r1"><sup><i><b>a</b></i></sup></a> <a href="#r2"><sup><i><b>b</b></i></sup></a></span> <span class="reference-text">Hoad, p. 252.</span></li></ol>`;
    const parsoid = `<ol class="mw-references references"><li id="cite_note-a-2"><span rel="mw:referencedBy" class="mw-cite-backlink"><a href="#r1"><span class="mw-linkback-text">1</span></a> <a href="#r2"><span class="mw-linkback-text">2</span></a></span> <span class="mw-reference-text reference-text">Hoad, p. 252.</span></li></ol>`;
    expect(texts(legacy)).toEqual([["li", "Hoad, p. 252."]]);
    expect(blocks(parsoid).map(blockRef)).toEqual(blocks(legacy).map(blockRef));
  });
});

describe("engine differences found by spike S5", () => {
  it("drops a bare link's number, text in one engine and CSS in the other", () => {
    const legacy = `<p>Plot 1677, p. <a class="external autonumber" href="https://example.org/">[1]</a></p>`;
    const parsoid = `<p>Plot 1677, p. <a rel="mw:ExtLink nofollow" class="external autonumber" href="https://example.org/"></a></p>`;
    expect(texts(legacy)).toEqual([["p", "Plot 1677, p."]]);
    expect(blocks(parsoid).map(blockRef)).toEqual(blocks(legacy).map(blockRef));
  });

  it("drops maintenance tags, which one engine follows a line break into", () => {
    const tag = `<sup class="noprint Inline-Template Template-Fact">[<i><a href="/wiki/Wikipedia:Citation_needed"><span>citation needed</span></a></i>]</sup>`;
    const legacy = `<p>In Mauritania.${tag} More.</p>`;
    const parsoid = `<p>In Mauritania.\n<link rel="mw:PageProp/Category" href="./Category:X">${tag} More.</p>`;
    expect(texts(legacy)).toEqual([["p", "In Mauritania. More."]]);
    expect(blocks(parsoid).map(blockRef)).toEqual(blocks(legacy).map(blockRef));
  });

  it("makes a quote's paragraphs its text, wrapped in <p> or not", () => {
    const legacy = `<blockquote class="templatequote"><p>Caffeine-induced increases.</p></blockquote>`;
    const parsoid = `<blockquote class="templatequote ">Caffeine-induced increases.</blockquote>`;
    expect(texts(legacy)).toEqual([["quote", "Caffeine-induced increases."]]);
    expect(blocks(parsoid).map(blockRef)).toEqual(blocks(legacy).map(blockRef));
    expect(texts(`<blockquote><p>One.</p><p>Two.</p></blockquote>`)).toEqual([["quote", "One. Two."]]);
  });
});

describe("sections, positions and copies", () => {
  const doc = `
    <p>Lead</p>
    <h2>History</h2><p>Same</p><p>Other</p>
    <h3>Early life</h3><p>Same</p>
    <h2>Design</h2><p>Same</p>`;

  it("tracks the heading path, with each heading in its own section", () => {
    expect(blocks(doc).map((b) => [b.text, b.sectionPath.join(" > "), b.ord])).toEqual([
      ["Lead", "", 0],
      ["History", "History", 0],
      ["Same", "History", 1],
      ["Other", "History", 2],
      ["Early life", "History > Early life", 0],
      ["Same", "History > Early life", 1],
      ["Design", "Design", 0],
      ["Same", "Design", 1],
    ]);
  });

  it("counts copies of identical text across the whole article", () => {
    expect(blocks(doc).filter((b) => b.text === "Same").map((b) => b.occ)).toEqual([0, 1, 2]);
    expect(blocks(doc).find((b) => b.text === "Other")?.occ).toBe(0);
  });

  it("pops deeper and equal headings when a new heading starts", () => {
    const b = blocks(`<h2>A</h2><h3>B</h3><h4>C</h4><h3>D</h3><p>x</p><h2>E</h2><p>y</p>`);
    expect(b.map((x) => x.sectionPath.join(" > "))).toEqual(["A", "A > B", "A > B > C", "A > D", "A > D", "E", "E"]);
  });
});

describe("blockRef", () => {
  const ref = (body: string, i = 0) => {
    const b: NormBlock<unknown> | undefined = blocks(body)[i];
    if (!b) throw new Error("no block");
    return blockRef(b);
  };

  it("builds a BlockRef from the block", () => {
    expect(ref(`<h2>History</h2><p>The toaster is a small electric kitchen appliance.</p>`, 1)).toEqual({
      fp: hash53("The toaster is a small electric kitchen appliance."),
      occ: 0,
      sec: hash53("History"),
      ord: 1,
      quote: "The toaster is a small e",
    });
  });

  it("includes the stable key when there is one", () => {
    expect(ref(`<h2>History</h2>`).key).toBe("heading:History");
  });

  it("hashes the lead section's empty path", () => {
    expect(ref(`<p>Lead</p>`).sec).toBe(hash53(""));
  });
});

describe("quoteOf", () => {
  it("takes the first 24 UTF-16 code units", () => {
    expect(quoteOf("abcdefghijklmnopqrstuvwxyz")).toBe("abcdefghijklmnopqrstuvwx");
    expect(quoteOf("short")).toBe("short");
  });

  it("never splits a surrogate pair", () => {
    const text = "x".repeat(23) + "🧙" + "tail";
    expect(quoteOf(text)).toBe("x".repeat(23));
    expect(quoteOf("x".repeat(22) + "🧙tail")).toBe("x".repeat(22) + "🧙");
  });
});
