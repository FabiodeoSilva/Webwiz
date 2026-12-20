// DOM serialization cannot observe the CSSOM, highlight ranges or live form
// values. Exercise a host edit while the game is active and verify the game's
// cleanup does not undo it (nor replace host-owned objects).
import { articleUrl, expect, gameCall, gameStatus, htmlChildren, test, toggleGame, workerState } from "./fixtures";
import { headingPoint } from "./support/grab";

test("dismiss preserves host-owned CSS rules, highlight ranges and live form state", async ({ context, serviceWorker: sw }) => {
  test.setTimeout(60_000);
  const url = articleUrl("Toaster");
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  await page.evaluate(() => {
    const section = document.createElement("div");
    section.id = "host-owned-test";
    const text = document.createElement("span");
    text.textContent = "Host-owned text";
    const input = document.createElement("input");
    input.value = "initial";
    section.append(text, input);
    document.body.append(section);
    const sheet = new CSSStyleSheet();
    sheet.replaceSync("#host-owned-test { color: rgb(1, 2, 3); } #host-owned-test span { opacity: 0.5; }");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    const range = new Range();
    range.selectNodeContents(text.firstChild!);
    const highlight = new Highlight(range);
    CSS.highlights.set("host-owned-highlight", highlight);
    (globalThis as unknown as { hostProbe: unknown }).hostProbe = { section, sheet, range, highlight, input };
  });

  await toggleGame(sw, url);
  await expect.poll(async () => (await gameStatus(sw, url))?.playing).toBe(true);
  expect(await htmlChildren(page)).toBe(4);
  await expect.poll(async () => (await gameStatus(sw, url))?.wizard.ground).toBe("platform");
  expect(await gameCall(sw, url, "grabAt", await headingPoint(page))).not.toBeNull();
  await expect.poll(async () => (await gameStatus(sw, url))?.props.props[0]?.phase).toBe("carried");
  await expect.poll(() => page.evaluate(() => [...CSS.highlights.keys()].some((name) => name.startsWith("ww-")))).toBe(true);

  const expected = await page.evaluate(() => {
    const { section, sheet, range, highlight, input } = (globalThis as unknown as { hostProbe: {
      section: HTMLDivElement; sheet: CSSStyleSheet; range: Range; highlight: Highlight; input: HTMLInputElement;
    } }).hostProbe;
    // Site CSSOM and form changes are deliberately not reflected in serialization.
    sheet.deleteRule(1);
    sheet.insertRule("#host-owned-test span { opacity: 0.8; }", 1);
    input.value = "edited while playing";
    section.dataset["updated"] = "yes";
    range.setEnd(section.querySelector("span")!.firstChild!, 4);
    highlight.priority = 2;
    return { rules: [...sheet.cssRules].map((r) => r.cssText), value: input.value, updated: section.dataset["updated"], selected: range.toString(), priority: highlight.priority };
  });

  expect(expected.selected).toBe("Host");
  await toggleGame(sw, url);
  await expect.poll(() => gameStatus(sw, url)).toBeNull();
  await expect.poll(() => workerState(sw)).toMatchObject({ registered: [], activeGame: null });
  expect(await htmlChildren(page)).toBe(2);
  const after = await page.evaluate(() => {
    const { section, sheet, range, highlight, input } = (globalThis as unknown as { hostProbe: {
      section: HTMLDivElement; sheet: CSSStyleSheet; range: Range; highlight: Highlight; input: HTMLInputElement;
    } }).hostProbe;
    return {
      rules: [...sheet.cssRules].map((r) => r.cssText),
      value: input.value, updated: section.dataset["updated"], selected: range.toString(), priority: highlight.priority,
      sheetKept: document.adoptedStyleSheets.includes(sheet),
      highlightKept: CSS.highlights.get("host-owned-highlight") === highlight && highlight.has(range),
      nodeKept: document.getElementById("host-owned-test") === section && section.contains(input),
      gameHighlights: [...CSS.highlights.keys()].filter((name) => name.startsWith("ww-")),
      opacity: getComputedStyle(section.querySelector("span")!).opacity,
    };
  });
  expect(after).toEqual({ ...expected, sheetKept: true, highlightKept: true, nodeKept: true, gameHighlights: [], opacity: "0.8" });
});
