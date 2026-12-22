// @vitest-environment happy-dom
// Room answers that come back after the prop they were for has left the page
// (a Store rejection or a back/forward restore reconciled it away): they must
// change nothing — no physics call on a removed body, no hand sent to the Store,
// no view or body left behind.
import { describe, expect, it } from "vitest";
import { CLASSIFIER_RULES, DEFAULT_PROP_PHYSICS, DEFAULT_TUNING } from "@webwiz/content";
import { LocalRoomAuthority, withLatency, type Item } from "@webwiz/protocol";
import { createDocumentLayer } from "@webwiz/render";
import { buildLevel } from "@webwiz/sim";
import { createProps } from "../lib/props";

const item: Item = {
  id: "it-0123456789abcdef",
  snapshot: { kind: "word", text: "word", role: "body", w: 3, h: 1.2 },
  held: true,
  acquiredAt: 1,
  origin: "local",
  season: "s0",
};

const setup = () => {
  document.body.replaceChildren();
  const root = document.createElement("div");
  const p = document.createElement("p");
  p.textContent = "Some text to stand on.";
  root.append(p);
  document.body.append(root);
  const answers: (() => void)[] = [];
  const authority = new LocalRoomAuthority();
  const room = withLatency(authority.as("local"), {
    latencyMs: 100,
    delay: () => new Promise<void>((resolve) => answers.push(resolve)),
  });
  const held: (Item | null)[] = [];
  const errors: unknown[] = [];
  const grabbed: string[] = [];
  const props = createProps({
    doc: document,
    page: null,
    win: window,
    root,
    layer: createDocumentLayer(document, "webwiz-test"),
    room,
    rules: CLASSIFIER_RULES,
    physics: DEFAULT_PROP_PHYSICS,
    gravityPx: DEFAULT_TUNING.gravity,
    now: () => 0,
    healAfterS: () => 2,
    send: () => {},
    refused: () => {},
    held: (i) => held.push(i),
    rest: async () => ({ ok: true, data: { rev: 1 } }),
    restRefused: () => {},
    observe: { grabbed: (_t, g) => grabbed.push(g.obj), thrown: () => {}, settled: () => {}, healed: () => {}, anchorNear: () => null },
  });
  props.setLevel(buildLevel({ platforms: [{ x0: 0, x1: 1000, y: 500, blockId: 0, charStart: 0, charEnd: 5, kind: "line" }], solids: [], width: 1000, height: 1000, contentEmPx: 16 }));
  const onError = (e: unknown) => errors.push(e);
  process.on("unhandledRejection", onError);
  /** Lets every answer due now arrive (each round trip waits twice: out and back). */
  const answer = async () => {
    for (let i = 0; i < 6; i++) {
      for (const go of answers.splice(0)) go();
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  const wizard = { x: 100, y: 400, w: 20, h: 40, facing: 1 } as Parameters<typeof props.step>[0];
  const done = () => process.off("unhandledRejection", onError);
  return { props, held, errors, grabbed, answer, wizard, done, authority };
};

describe("room answers after the prop left", () => {
  it("a throw confirmed after the prop was reconciled away does nothing", async () => {
    const { props, held, errors, answer, wizard, done } = setup();
    props.arrive(item);
    props.step(wizard);
    props.processActions();
    await answer();
    expect(props.holdsProp()).toBe(true);
    held.length = 0;
    props.press(wizard, { kind: "grab", at: null, aim: null }); // in hand: E throws
    props.processActions();
    props.reconcile(null); // the Store holds nothing: the prop leaves the hands and the page
    expect(props.status().props).toHaveLength(0);
    await answer();
    props.step(wizard);
    done();
    expect(errors).toEqual([]);
    expect(held).toEqual([]); // the Store's hand isn't cleared on its behalf
    expect(props.status().props).toHaveLength(0);
  });

  it("a grab granted after the prop was reconciled away leaves nothing behind", async () => {
    const { props, held, errors, grabbed, answer, wizard, done, authority } = setup();
    props.arrive(item);
    props.step(wizard);
    props.processActions(); // grab.request sent for the arrival
    props.reconcile(null);
    await answer();
    props.step(wizard);
    done();
    expect(errors).toEqual([]);
    expect(held).toEqual([]);
    expect(props.status().props).toHaveLength(0);
    expect(grabbed).toEqual([]); // no grab recorded for a ghost run: nothing was lifted
    expect(props.handsBusy()).toBe(false);
    for (let i = 0; i < 4 && authority.snapshot().length > 0; i++) await answer(); // the release's round trip
    expect(authority.snapshot()).toEqual([]); // neither a ghost nor an authority-held zombie
  });
});

describe("input interruption before the after-frame dispatch", () => {
  it("cancels a queued put-down without canceling the already-held item", async () => {
    const { props, held, errors, answer, wizard, done } = setup();
    try {
      props.arrive(item);
      props.step(wizard);
      props.processActions();
      await answer();
      expect(props.holdsProp()).toBe(true);
      held.length = 0;
      props.press(wizard, { kind: "putDown" });
      expect(props.hasPendingAction()).toBe(true);
      props.cancelPress();
      props.processActions();
      await answer();
      expect(props.status().props[0]?.phase).toBe("carried");
      expect(held).toEqual([]);
      expect(errors).toEqual([]);
    } finally { done(); }
  });
});
