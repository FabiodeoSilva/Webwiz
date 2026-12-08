// Season 0 is English only (week 4 rulings, 1): on another edition the summon shows a
// toast from the locale file, starts no game, and leaves the page byte-identical.
// The required permissions are unchanged (the permissions gate): the host
// permission still covers every edition, and the game turns the page away itself.
import { readFileSync } from "node:fs";
import { expect, gameStatus, serialize, test, toggleGame, workerState } from "./fixtures";
import { TOAST_MS } from "../lib/game";

const MESSAGE = JSON.parse(readFileSync(new URL("../public/_locales/en/messages.json", import.meta.url), "utf8")).toastOtherEdition.message as string;

for (const host of ["de.wikipedia.org", "he.wikipedia.org"]) {
  test(`summoning on ${host} shows a toast and starts nothing`, async ({ context, serviceWorker }) => {
    const url = `https://${host}/wiki/Clockwork_kettle`; // a captured page, served on that host: no network
    const page = await context.newPage();
    await page.goto(url);
    const before = await serialize(page);

    await toggleGame(serviceWorker, url);
    // The toast's text, read through the closed shadow root with DevTools (pierce).
    const cdp = await context.newCDPSession(page);
    const texts = async () => {
      const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
      const all: string[] = [];
      const walk = (n: { nodeValue?: string; nodeType: number; children?: unknown[]; shadowRoots?: unknown[] }) => {
        if (n.nodeType === 3 && n.nodeValue) all.push(n.nodeValue);
        for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) walk(c as typeof n);
      };
      walk(root as never);
      return all;
    };
    await expect.poll(texts).toContain(MESSAGE);
    expect(await gameStatus(serviceWorker, url)).toBeNull();
    expect((await workerState(serviceWorker)).activeGame).toBeFalsy();

    // Gone after its time, and the page is as it was.
    await page.waitForTimeout(TOAST_MS + 300);
    expect(await texts()).not.toContain(MESSAGE);
    expect(await serialize(page)).toBe(before);
  });
}
