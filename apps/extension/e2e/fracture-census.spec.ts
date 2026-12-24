// L1/L2 browser proof: every individual hidden source token, or letter of one (B1), has
// exactly one actual text view, read from Chromium's closed document layer. Counters are
// deliberately not the source of truth, and tokens are unique but equal-length.
import type { BrowserContext, Page } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, pageLooks, serialize, test, toggleGame, WIZARD } from "./fixtures";

const URL = articleUrl("Toaster");
const SOURCE_ID = "fracture-census-source";

/** Keep the captured layout/adapter, but replace a paragraph with test-owned
 * identities. Equal text lengths cannot accidentally validate a wrong source. */
const installSource = (page: Page) => page.evaluate((id) => {
  const p = [...document.querySelectorAll<HTMLParagraphElement>(".mw-parser-output p")].find((e) =>
    e.getBoundingClientRect().height > 140 && e.previousElementSibling?.localName === "p");
  if (!p) throw new Error("the Toaster fixture no longer has the expected paragraph");
  p.id = id;
  p.style.fontFamily = "monospace";
  p.style.lineHeight = "24px";
  const words = Array.from({ length: 250 }, (_, i) =>
    "wiz" + String.fromCharCode(97 + Math.floor(i / 676), 97 + Math.floor(i / 26) % 26, 97 + i % 26));
  p.textContent = words.join(" ");
  return words;
}, SOURCE_ID);

/** Use the real CSS Custom Highlight ranges, not gameStatus.holes.textChars. */
const hiddenSource = (page: Page) => page.evaluate((id) => {
  const source = document.getElementById(id)?.firstChild;
  const errors: string[] = [];
  const hidden: { start: number; end: number; text: string }[] = [];
  const seen = new Set<number>();
  for (const range of CSS.highlights.get("ww-hole") ?? []) {
    const { startContainer, endContainer, startOffset, endOffset } = range;
    if (startContainer !== source || endContainer !== source) {
      errors.push("a mask escaped the test source");
      continue;
    }
    // A whole token (one that stays whole: a ligature sequence) or exactly one of its letters (B1).
    const whole = startOffset % 7 === 0 && endOffset === startOffset + 6;
    const letter = startOffset % 7 < 6 && endOffset === startOffset + 1;
    if (!whole && !letter) errors.push(`partial or wrong-token range ${startOffset}:${endOffset}`);
    for (let i = startOffset; i < endOffset; i++) {
      if (seen.has(i)) errors.push(`source code unit ${i} hidden twice`);
      seen.add(i);
    }
    hidden.push({ start: startOffset, end: endOffset, text: range.toString() });
  }
  return { errors, hidden: hidden.sort((a, b) => a.start - b.start) };
}, SOURCE_ID);

type DomNode = {
  nodeType: number;
  nodeValue?: string;
  attributes?: string[];
  children?: DomNode[];
  shadowRoots?: DomNode[];
};

/** Chromium exposes closed roots through CDP. A prop is one direct .prop.text
 * child of the root; don't count toast, help, inventory or normal page text. */
const renderedWords = async (context: BrowserContext, page: Page): Promise<string[]> => {
  const session = await context.newCDPSession(page);
  try {
    const { root } = await session.send("DOM.getDocument", { depth: -1, pierce: true });
    const result: string[] = [];
    const text = (n: DomNode): string => n.nodeType === 3 ? n.nodeValue ?? "" : (n.children ?? []).map(text).join("");
    const walk = (node: DomNode) => {
      for (const shadow of node.shadowRoots ?? []) {
        for (const n of shadow.children ?? []) {
          const a = n.attributes ?? [];
          let classes: string[] = [];
          for (let i = 0; i + 1 < a.length; i += 2) if (a[i] === "class") classes = a[i + 1]!.split(/\s+/);
          if (classes.includes("prop") && classes.includes("text")) result.push(text(n));
        }
      }
      for (const child of node.children ?? []) walk(child);
    };
    walk(root as DomNode);
    return result.sort();
  } finally {
    await session.detach();
  }
};

test("a kick conserves each uniquely identified source token and its actual rendered view", async ({ context, serviceWorker: sw }, info) => {
  test.setTimeout(90_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(URL);
  const words = await installSource(page);
  const before = { dom: await serialize(page), looks: await pageLooks(page) };

  await toggleGame(sw, URL);
  await expect.poll(async () => (await gameStatus(sw, URL))?.wizard.ground, { timeout: 20_000 }).toBe("platform");
  const r = await page.evaluate((id) => {
    const el = document.getElementById(id)!;
    el.scrollIntoView({ block: "center", behavior: "instant" });
    const rect = el.getBoundingClientRect();
    return { left: rect.left + scrollX, top: rect.top + scrollY };
  }, SOURCE_ID);
  await gameCall(sw, URL, "placeWizard", { x: r.left + 30, y: r.top + 90 - WIZARD.h });
  await expect.poll(async () => (await gameStatus(sw, URL))?.wizard.ground).not.toBeNull();
  await expect.poll(async () => (await gameStatus(sw, URL))?.props.pieces.live).toBeGreaterThan(10);

  for (let tries = 0; tries < 12 && (await hiddenSource(page)).hidden.length === 0; tries++) {
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(tries === 0 ? 30 : 60);
    await page.keyboard.up("ArrowRight");
    await page.waitForTimeout(150);
    await page.keyboard.press("KeyX");
    await page.waitForTimeout(400);
  }
  await expect.poll(async () => (await hiddenSource(page)).hidden.length).toBeGreaterThan(0);
  await expect.poll(async () => {
    const props = (await gameStatus(sw, URL))!.props.props.filter((p) => p.atoms > 0);
    return props.length > 0 && props.every((p) => p.phase === "resting");
  }, { timeout: 15_000 }).toBe(true);

  // Read the two surfaces around the CDP inspection. A frame may intervene;
  // retry only for a changing snapshot, never until a wrong census looks right.
  let masks = await hiddenSource(page);
  let views = await renderedWords(context, page);
  let stable = false;
  for (let tries = 0; tries < 3; tries++) {
    const after = await hiddenSource(page);
    if (JSON.stringify(after) === JSON.stringify(masks)) { stable = true; break; }
    masks = after;
    views = await renderedWords(context, page);
  }
  expect(stable, "source must stop changing for a cross-surface census").toBe(true);
  await info.attach("fracture-census.json", { body: JSON.stringify({ masks, views }), contentType: "application/json" });
  expect(masks.errors).toEqual([]);
  expect(masks.hidden.length).toBeGreaterThan(0);
  // Each hidden range is its own token's text, or its own letter of it.
  for (const r of masks.hidden) expect(r.text).toBe(words[Math.floor(r.start / 7)]!.slice(r.start % 7, r.start % 7 + (r.end - r.start)));
  // Exactly one rendered view per hidden range: letters repeat, so as a multiset, not a set.
  expect(views).toEqual(masks.hidden.map((r) => r.text).sort());

  await toggleGame(sw, URL);
  await expect.poll(() => gameStatus(sw, URL)).toBeNull();
  expect(await hiddenSource(page)).toEqual({ errors: [], hidden: [] });
  expect(await renderedWords(context, page)).toEqual([]);
  expect(await serialize(page)).toBe(before.dom);
  expect(await pageLooks(page)).toBe(before.looks);
});
