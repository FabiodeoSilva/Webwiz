// @vitest-environment happy-dom
// The grab outline asks props what a grab at a point would take 4 times a second while the
// wizard stands still, and each answer is page hit tests. Props keep the page's answer while
// nothing it reads can have changed: the same point and grain, the same reading, the same
// holes, no layout change. These pin when it asks the page again.
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: { x: number; y: number }[] = [];
vi.mock("@webwiz/adapters", async (importOriginal) => {
  const real = await importOriginal<typeof import("@webwiz/adapters")>();
  return {
    ...real,
    previewAt: (_r: unknown, _c: unknown, _root: unknown, at: { x: number; y: number }) => {
      calls.push(at);
      return { kind: "word", box: { x: at.x - 5, y: at.y - 5, w: 10, h: 10 } };
    },
  };
});

const { CLASSIFIER_RULES, DEFAULT_PROP_PHYSICS, DEFAULT_TUNING } = await import("@webwiz/content");
const { LocalRoomAuthority } = await import("@webwiz/protocol");
const { createDocumentLayer } = await import("@webwiz/render");
const { buildLevel } = await import("@webwiz/sim");
const { createProps } = await import("../lib/props");

const level = () => buildLevel({ platforms: [{ x0: 0, x1: 1000, y: 500, blockId: 0, charStart: 0, charEnd: 5, kind: "line" }], solids: [], width: 1000, height: 1000, contentEmPx: 16 });
const setup = () => {
  document.body.replaceChildren();
  const root = document.createElement("div");
  root.append(Object.assign(document.createElement("p"), { textContent: "Some text to stand on." }));
  document.body.append(root);
  const props = createProps({
    doc: document, page: null, win: window, root,
    layer: createDocumentLayer(document, "webwiz-test"),
    room: new LocalRoomAuthority().as("local"),
    rules: CLASSIFIER_RULES, physics: DEFAULT_PROP_PHYSICS, gravityPx: DEFAULT_TUNING.gravity,
    now: () => 0, healAfterS: () => 2, send: () => {}, refused: () => {}, held: () => {},
    rest: async () => ({ ok: true, data: { rev: 1 } }), restRefused: () => {},
    observe: { grabbed: () => {}, thrown: () => {}, settled: () => {}, healed: () => {}, anchorNear: () => null },
  });
  props.setLevel(level());
  return props;
};

beforeEach(() => { calls.length = 0; });

describe("the grab preview's page answer is kept while nothing it reads changed", () => {
  it("asks the page once for the same point and grain, and again for another", () => {
    const props = setup();
    const a = props.preview(100, 200, "word");
    expect(props.preview(100, 200, "word")).toEqual(a);
    expect(calls).toHaveLength(1);
    props.preview(101, 200, "word");
    props.preview(100, 200, "character");
    expect(calls).toHaveLength(3);
  });

  it("asks again after a layout change, a text change or a new level", () => {
    const props = setup();
    props.preview(100, 200, "word");
    props.geometryChanged();
    props.preview(100, 200, "word");
    expect(calls).toHaveLength(2);
    props.textChanged();
    props.preview(100, 200, "word");
    expect(calls).toHaveLength(3);
    props.setLevel(level());
    props.preview(100, 200, "word");
    expect(calls).toHaveLength(4);
    props.preview(100, 200, "word");
    expect(calls).toHaveLength(4);
  });
});

describe("the outline's grid over a target asks the page once per point (P3 A3)", () => {
  it("keeps the answers of a grid's points, so asking them again costs no hit test", () => {
    const props = setup();
    const grid = Array.from({ length: 16 }, (_, i) => ({ x: 100 + (i % 4) * 24, y: 200 + Math.floor(i / 4) * 14 }));
    for (const p of grid) props.preview(p.x, p.y, "word");
    expect(calls).toHaveLength(16);
    for (let round = 0; round < 3; round++) for (const p of grid) props.preview(p.x, p.y, "word");
    expect(calls).toHaveLength(16);
  });
  it("asks again when the look needs the word's ink", () => {
    const props = setup();
    props.preview(100, 200, "word");
    props.preview(100, 200, "word", true);
    expect(calls).toHaveLength(2);
  });
});
