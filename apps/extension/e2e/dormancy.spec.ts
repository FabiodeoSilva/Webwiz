// ADR-030 in the browser (B5b), on the player build (e2e project) and the preview build: loose words that settle outside the
// live zone give up their bodies but stay drawn, wake when the wizard comes back, and a
// dismiss with dormant matter restores the page byte for byte (D8).
import type { BrowserContext, Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, pageLooks, serialize, test, toggleGame, WIZARD } from "./fixtures";
import type { TxRecord } from "../lib/props/transactions";

const URL = articleUrl("Toaster");
const SOURCE_ID = "dormancy-source";

/** A paragraph of unique, test-owned words, as fracture-census installs. */
const installSource = (page: Page) => page.evaluate((id) => {
  const p = [...document.querySelectorAll<HTMLParagraphElement>(".mw-parser-output p")].find((e) =>
    e.getBoundingClientRect().height > 140 && e.previousElementSibling?.localName === "p");
  if (!p) throw new Error("the Toaster fixture no longer has the expected paragraph");
  p.id = id;
  p.style.fontFamily = "monospace";
  p.style.lineHeight = "24px";
  p.textContent = Array.from({ length: 250 }, (_, i) =>
    "wiz" + String.fromCharCode(97 + Math.floor(i / 676), 97 + Math.floor(i / 26) % 26, 97 + i % 26)).join(" ");
}, SOURCE_ID);

/** The source's hidden ranges, read from the real highlight, as text. */
const hidden = (page: Page) => page.evaluate(() => [...(CSS.highlights.get("ww-hole") ?? [])].map((r) => r.toString()).sort());

type DomNode = { nodeType: number; nodeValue?: string; attributes?: string[]; children?: DomNode[]; shadowRoots?: DomNode[] };
/** The text props our closed layers draw (CDP pierces them). */
const drawnWords = async (context: BrowserContext, page: Page): Promise<string[]> => {
  const session = await context.newCDPSession(page);
  try {
    const { root } = await session.send("DOM.getDocument", { depth: -1, pierce: true });
    const out: string[] = [];
    const text = (n: DomNode): string => n.nodeType === 3 ? n.nodeValue ?? "" : (n.children ?? []).map(text).join("");
    const walk = (node: DomNode) => {
      for (const shadow of node.shadowRoots ?? []) for (const n of shadow.children ?? []) {
        const a = n.attributes ?? [];
        for (let i = 0; i + 1 < a.length; i += 2) if (a[i] === "class" && a[i + 1]!.split(/\s+/).includes("prop") && a[i + 1]!.split(/\s+/).includes("text")) out.push(text(n));
      }
      for (const child of node.children ?? []) walk(child);
    };
    walk(root as DomNode);
    return out.sort();
  } finally {
    await session.detach();
  }
};

/** The page with test-owned words, the game on, words kicked loose: what a test starts from. */
const broken = async (context: BrowserContext, sw: Worker, before?: (page: Page) => Promise<void>) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(URL);
  await installSource(page);
  const pristine = { dom: await serialize(page), looks: await pageLooks(page) };
  await toggleGame(sw, URL);
  await expect.poll(async () => (await gameStatus(sw, URL))?.wizard.ground, { timeout: 20_000 }).toBe("platform");
  if (before) await before(page);
  const r = await page.evaluate((id) => {
    const el = document.getElementById(id)!;
    el.scrollIntoView({ block: "center", behavior: "instant" });
    const rect = el.getBoundingClientRect();
    return { left: rect.left + scrollX, top: rect.top + scrollY, bottom: rect.bottom + scrollY };
  }, SOURCE_ID);
  await gameCall(sw, URL, "placeWizard", { x: r.left + 30, y: r.top + 90 - WIZARD.h });
  await expect.poll(async () => (await gameStatus(sw, URL))?.props.pieces.live).toBeGreaterThan(10);
  for (let tries = 0; tries < 12 && (await hidden(page)).length === 0; tries++) {
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(tries === 0 ? 30 : 60);
    await page.keyboard.up("ArrowRight");
    await page.waitForTimeout(150);
    await page.keyboard.press("KeyX");
    await page.waitForTimeout(400);
  }
  await expect.poll(async () => (await hidden(page)).length).toBeGreaterThan(0);
  /** Far below the paragraph: out of the live zone (260 × 120 half-sizes) and its margin. */
  const away = { x: r.left + 30, y: r.bottom + 700 };
  return { page, pristine, away, loose: (await gameStatus(sw, URL))!.props.props.filter((p) => p.atoms > 0).length };
};

test("B5b: loose words outside the live zone go dormant, stay drawn, wake when he returns, and a dismiss restores the page", async ({ context, serviceWorker: sw }) => {
  test.setTimeout(120_000);
  const { page, pristine: before, away, loose } = await broken(context, sw);

  // Away. A piece still hanging from the page by a hinge (B2) keeps its body: that's resting on nothing of its own.
  await gameCall(sw, URL, "placeWizard", away);
  await expect.poll(async () => (await gameStatus(sw, URL))!.props.dormancy.dormant, { timeout: 15_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(1500); // whatever can rest has
  const asleep = (await gameStatus(sw, URL))!.props;
  const dormant = asleep.dormancy.dormant;
  expect(asleep.dormancy.dormantAtoms).toBeGreaterThanOrEqual(dormant);
  expect(asleep.dormancy.bodies + dormant).toBe(loose);
  const pieces = asleep.props.filter((p) => p.atoms > 0);
  expect(pieces.filter((p) => p.dormant)).toHaveLength(dormant);
  expect(pieces.every((p) => p.at !== null)).toBe(true); // a dormant piece still has its pose
  // Still drawn, one view per hidden range, while they have no bodies.
  expect(await drawnWords(context, page)).toEqual(await hidden(page));

  // Back, onto one: its island wakes when he comes within the wake margin (24 px), and nothing was lost or doubled.
  const target = pieces.find((p) => p.dormant)!.at!;
  await gameCall(sw, URL, "placeWizard", { x: target.x - WIZARD.w / 2, y: target.y - WIZARD.h - 20 });
  await expect.poll(async () => (await gameStatus(sw, URL))!.props.dormancy.dormant, { timeout: 10_000 }).toBeLessThan(dormant);
  expect(await drawnWords(context, page)).toEqual(await hidden(page));

  // Away again until they sleep, then dismiss: the page is as it was (D8).
  await gameCall(sw, URL, "placeWizard", away);
  await expect.poll(async () => (await gameStatus(sw, URL))!.props.dormancy.dormant, { timeout: 15_000 }).toBeGreaterThan(0);
  await toggleGame(sw, URL);
  await expect.poll(() => gameStatus(sw, URL)).toBeNull();
  expect(await hidden(page)).toEqual([]);
  expect(await drawnWords(context, page)).toEqual([]);
  expect(await serialize(page)).toBe(before.dom);
  expect(await pageLooks(page)).toBe(before.looks);
});

test("B5b: past the dormant-atom cap, the oldest dormant words go home first, and what stays is still drawn", async ({ context, serviceWorker: sw }) => {
  test.setTimeout(120_000);
  const { page, pristine, away } = await broken(context, sw, async () => { await gameCall(sw, URL, "setDormantCap", 1); });
  const hiddenBefore = (await hidden(page)).length;
  // A piece still hung from its line by a hinge never goes dormant (it rests on the page,
  // not on anything of its own), and how many come loose depends on the strike. Past the
  // cap means more free words than the cap: one, or none when only one word is free.
  const free = (await gameStatus(sw, URL))!.props.props.filter((q) => q.atoms > 0 && !q.hinged).reduce((n, q) => n + q.atoms, 0);
  expect(free, "a free broken word").toBeGreaterThan(0);
  const cap = Math.min(1, free - 1);
  await gameCall(sw, URL, "setDormantCap", cap);
  await gameCall(sw, URL, "placeWizard", away);
  // Wait for the outcome, not the steps to it: falling asleep and going home both take
  // game time, slower on a busy machine, and at a cap of one a word can sleep and go
  // home between two reads (so "some dormant" may never be seen), or the others can
  // still be settling when only one sleeps (under the cap, so nothing goes home yet).
  // The cap sent words home (its own restores), fewer ranges are hidden than were
  // broken, and what's dormant is within the cap.
  const wentHome = async () => (await gameCall<TxRecord[]>(sw, URL, "transactions")).some((r) => r.tx === "restore" && r.via === "cap" && r.outcome === "commit");
  await expect
    .poll(async () => (await wentHome()) && (await hidden(page)).length < hiddenBefore && (await gameStatus(sw, URL))!.props.dormancy.dormantAtoms <= cap, { timeout: 45_000 })
    .toBe(true);
  // One drawn view per range still hidden.
  expect(await drawnWords(context, page)).toEqual(await hidden(page));
  await toggleGame(sw, URL);
  await expect.poll(() => gameStatus(sw, URL)).toBeNull();
  expect(await serialize(page)).toBe(pristine.dom);
  expect(await pageLooks(page)).toBe(pristine.looks);
});

test("B4 preview-bake: dormant islands are painted once into tiles, their words drawn nowhere else, and get their views back when they wake", async ({ context, serviceWorker: sw }, info) => {
  test.skip(info.project.name !== "preview"); // the variant is compiled only into preview builds
  test.setTimeout(120_000);
  const { page, pristine: before, away } = await broken(context, sw, async () => {
    expect(await gameCall(sw, URL, "setPieceRenderer", "bake")).toBe(true);
  });
  type Debris = { bakedAtoms: number; bakedTiles: number; bakedText: string[]; pieceWrites: number };
  const debris = async () => (await gameStatus(sw, URL))!.props.debris as unknown as Debris;
  /** Every hidden word is drawn exactly once: as a view, or in a tile. */
  const drawnOnce = async () => expect([...(await drawnWords(context, page)), ...(await debris()).bakedText].sort()).toEqual(await hidden(page));

  await gameCall(sw, URL, "placeWizard", away);
  await expect.poll(async () => (await debris()).bakedAtoms, { timeout: 15_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(1500); // whatever can rest has
  const d = await debris();
  expect(d.bakedTiles).toBeGreaterThan(0);
  expect(d.bakedAtoms).toBe((await gameStatus(sw, URL))!.props.dormancy.dormantAtoms);
  await drawnOnce();
  // Painted once: nothing to write while the islands sleep.
  const writes = (await debris()).pieceWrites;
  await page.waitForTimeout(1000);
  expect((await debris()).pieceWrites).toBe(writes);

  // Back, onto one: its island wakes, loses its tiles, and its words are views again, none lost or doubled.
  const target = (await gameStatus(sw, URL))!.props.props.find((p) => p.atoms > 0 && p.dormant)!.at!;
  await gameCall(sw, URL, "placeWizard", { x: target.x - WIZARD.w / 2, y: target.y - WIZARD.h - 20 });
  await expect.poll(async () => (await debris()).bakedAtoms, { timeout: 10_000 }).toBeLessThan(d.bakedAtoms);
  await drawnOnce();

  // Away again until they're painted, then dismiss: tiles gone, the page as it was.
  await gameCall(sw, URL, "placeWizard", away);
  await expect.poll(async () => (await debris()).bakedAtoms, { timeout: 15_000 }).toBeGreaterThan(0);
  await toggleGame(sw, URL);
  await expect.poll(() => gameStatus(sw, URL)).toBeNull();
  expect(await hidden(page)).toEqual([]);
  expect(await drawnWords(context, page)).toEqual([]);
  expect(await serialize(page)).toBe(before.dom);
  expect(await pageLooks(page)).toBe(before.looks);
});
