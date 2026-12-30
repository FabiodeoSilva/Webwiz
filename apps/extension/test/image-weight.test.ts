// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { CLASSIFIER_RULES, DEFAULT_PROP_PHYSICS, DEFAULT_TUNING, IMAGE_MATERIAL } from "@webwiz/content";
import { LocalRoomAuthority, withLatency, type Item } from "@webwiz/protocol";
import { createDocumentLayer } from "@webwiz/render";
import { buildLevel, createWorld } from "@webwiz/sim";
import { createProps } from "../lib/props";
import { THROW } from "@webwiz/content";
import { throwFactor } from "@webwiz/sim";
import { imageLiftable, imageMassKg } from "../lib/image-weight";
import { expectNoHoleRules } from "./support/hole-rules";
const imageThrowFactor = (kg: number) => throwFactor(kg, THROW.fullSpeedKg);

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const f of cleanup.splice(0)) f();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, "elementsFromPoint");
  document.body.replaceChildren();
  document.adoptedStyleSheets = [];
});

const setup = (w: number, h: number, enabled = true) => {
  const root = document.createElement("article");
  const figure = document.createElement("figure");
  const img = document.createElement("img");
  img.src = "https://upload.wikimedia.org/wikipedia/commons/a/ab/Test.jpg";
  figure.append(img);
  const caption = document.createElement("figcaption");
  caption.textContent = "An image";
  figure.append(caption);
  const p = document.createElement("p");
  p.textContent = "Nearby text.";
  root.append(figure, p);
  document.body.append(root);
  vi.spyOn(img, "getBoundingClientRect").mockImplementation(() => new DOMRect(100, 100, w, h));
  vi.spyOn(figure, "getBoundingClientRect").mockImplementation(() => new DOMRect(100, 100, w, h + 20));
  const hit = vi.fn(() => [img]);
  Object.defineProperty(document, "elementsFromPoint", { configurable: true, value: hit });
  const layer = createDocumentLayer(document, "image-weight-test");
  const waits: (() => void)[] = [];
  const authority = new LocalRoomAuthority();
  const raw = authority.as("local");
  const room = withLatency(raw, { latencyMs: 250, delay: () => new Promise<void>((r) => waits.push(r)) });
  const held: (Item | null)[] = [];
  const heavy = vi.fn();
  const observed = { grabbed: vi.fn(), thrown: vi.fn(), settled: vi.fn(), healed: vi.fn(), anchorNear: () => null };
  const props = createProps({
    doc: document, page: null, win: window, root, layer, room, rules: CLASSIFIER_RULES,
    physics: DEFAULT_PROP_PHYSICS, physicalImages: enabled, gravityPx: DEFAULT_TUNING.gravity,
    now: () => 0, healAfterS: () => 2, send: () => {}, refused: () => {}, tooHeavy: heavy,
    held: (i) => held.push(i), rest: async () => ({ ok: true, data: { rev: 1 } }), restRefused: () => {},
    observe: observed,
  });
  const level=buildLevel({ platforms: [{ x0: 0, x1: 1000, y: 500, blockId: 0, charStart: 0, charEnd: 5, kind: "line" }], solids: [], width: 1000, height: 1000, contentEmPx: 16 });
  props.setLevel(level);
  const wizard=createWorld(level,DEFAULT_TUNING,{x:100,y:300}).wizard;
  props.step(wizard);
  const answer = async () => {
    for (let i = 0; i < 6; i++) {
      for (const go of waits.splice(0)) go();
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  cleanup.push(() => { props.dispose(); layer.destroy(); });
  return { authority, raw, props, img, heavy, held, observed, wizard, answer, hit, waits, resize: (width: number, height: number) => { w = width; h = height; } };
};

describe("P4 image weight", () => {
  it("uses visible area and density, not aspect ratio or source resolution, and scales throw energy", () => {
    const density = DEFAULT_PROP_PHYSICS.density.image;
    expect(imageMassKg({ w: 256, h: 192 }, density)).toBe(IMAGE_MATERIAL.carryLimitKg);
    expect(imageMassKg({ w: 384, h: 128 }, density)).toBe(IMAGE_MATERIAL.carryLimitKg);
    expect(imageLiftable(96)).toBe(true);
    expect(imageLiftable(imageMassKg({ w: 257, h: 192 }, density))).toBe(false);
    expect(imageLiftable(imageMassKg({ w: Infinity, h: 1 }, density))).toBe(false);
    expect(imageThrowFactor(16)).toBe(1);
    expect(imageThrowFactor(32)).toBe(1);
    expect(imageThrowFactor(64)).toBeCloseTo(Math.SQRT1_2);
    expect(96 * imageThrowFactor(96) ** 2).toBeCloseTo(32);
  });

  it("refuses an overweight source before a room request, without masking or falling back to another target", () => {
    const { props, heavy, hit, wizard, waits } = setup(400, 300);
    const original = document.body.cloneNode(true);
    props.press(wizard, { kind: "grab", at: { x: 150, y: 150 }, aim: null });
    props.processActions();
    expect(heavy).toHaveBeenCalledOnce();
    expect(hit).toHaveBeenCalledTimes(1);
    expect(waits).toHaveLength(0);
    expect(props.status()).toMatchObject({ props: [], grabs: [], holes: { open: 0 } });
    expect(document.body.isEqualNode(original)).toBe(true);
  });

  it("checks the current measured mass again on delayed authority grant; growing past the limit opens no hole or ghost", async () => {
    const { props, heavy, held, observed, resize, answer } = setup(150, 150);
    expect(props.grabAt(150, 150)).not.toBeNull();
    resize(400, 300);
    await answer();
    expect(heavy).toHaveBeenCalledOnce();
    expect(held).toHaveLength(0);
    expect(observed.grabbed).not.toHaveBeenCalled();
    expect(props.status()).toMatchObject({ props: [], holes: { open: 0 } });
    expect(document.adoptedStyleSheets).toHaveLength(0);
  });

  it("lifts a resized but still carryable thumbnail at its actual extraction dimensions", async () => {
    const { props, heavy, held, observed, resize, answer } = setup(100, 100);
    expect(props.grabAt(150, 150)).not.toBeNull();
    resize(180, 160);
    await answer();
    expect(heavy).not.toHaveBeenCalled();
    expect(props.status().props[0]).toMatchObject({ phase: "carried", size: { w: 180, h: 160 } });
    expect(props.status().holes.open).toBe(1);
    expect(held[0]?.snapshot).toMatchObject({ w: 180 / 16, h: 160 / 16 });
    expect(observed.grabbed).toHaveBeenCalledOnce();
  });

  it("keeps the old behavior with P4 off and permits previously saved heavy images to arrive", async () => {
    const legacy = setup(400, 300, false);
    expect(legacy.props.grabAt(150, 150)).not.toBeNull();
    await legacy.answer();
    expect(legacy.props.holdsProp()).toBe(true);
    legacy.props.dispose();
    const preview = setup(100, 100);
    const saved: Item = { id: "it-0123456789abcdef", snapshot: { kind: "image", imageFile: "Test.jpg", role: "body", w: 25, h: 20 }, held: true, acquiredAt: 1, origin: "local", season: "s0" };
    preview.props.setDrawnCap(0);
    expect(preview.props.canArrive()).toBe(false);
    preview.props.arrive(saved);
    preview.props.processActions();
    expect(preview.waits).toHaveLength(0);
    expect(preview.props.hasPendingAction()).toBe(false);
    preview.props.setDrawnCap(1);
    expect(preview.props.hasPendingAction()).toBe(true);
    preview.props.processActions();
    await preview.answer();
    expect(preview.props.holdsProp()).toBe(true);
    expect(preview.held[0]?.id).toBe(saved.id);
  });
});

describe("S2b delayed grants and restoration",()=>{
  for(const change of ["replace","remove","src"] as const) it(`refuses a delayed grant after image ${change}`,async()=>{
    const {props,img,held,observed,answer,authority}=setup(100,100);
    expect(props.grabAt(150,150)).not.toBeNull();
    if(change==="replace") img.replaceWith(img.cloneNode(true));
    else if(change==="remove") img.remove();
    else img.src="https://upload.wikimedia.org/wikipedia/commons/a/ab/Other.jpg";
    await answer();
    expect(props.status()).toMatchObject({props:[],holes:{open:0}});
    expect(held).toHaveLength(0);
    expect(observed.grabbed).not.toHaveBeenCalled();
    expect(document.adoptedStyleSheets).toHaveLength(0);
    expect(authority.snapshot()).toEqual([]);
    if(change==="src"){
      expect(props.grabAt(150,150)).not.toBeNull();
      await answer();
      expect(props.holdsProp()).toBe(true);
    }
  });

  it("does not resurrect a reconciled-away pending grab",async()=>{
    const {props,answer,observed,authority}=setup(100,100);
    expect(props.grabAt(150,150)).not.toBeNull();
    props.reconcile(null);
    await answer();
    expect(authority.snapshot()).toEqual([]);
    expect(props.status()).toMatchObject({props:[],holes:{open:0}});
    expect(observed.grabbed).not.toHaveBeenCalled();
    expect(props.grabAt(150,150)).not.toBeNull();
    await answer();
    expect(props.holdsProp()).toBe(true);
  });

  it("retries a lost release acknowledgment without releasing another grant", async () => {
    const { raw, props, held, authority, answer } = setup(100, 100);
    props.grabAt(150, 150);
    await answer();
    const release = raw.release;
    const spy = vi.spyOn(raw, "release").mockImplementationOnce(async msg => {
      await release(msg);
      throw new Error("acknowledgment lost");
    });
    expect(props.stowCarried(held[0]!.id)).toBe(true);
    await answer();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(authority.snapshot()).toEqual([]);
    expect(props.status().releaseFailures).toBe(0);
  });

  it("stowing releases the room grant without waiting for a landing", async () => {
    const { props, held, authority, answer } = setup(100,100);
    props.grabAt(150,150);
    await answer();
    expect(props.stowCarried(held[0]!.id)).toBe(true);
    await answer();
    expect(authority.snapshot()).toEqual([]);
    expect(props.status().holes.open).toBe(0);
  });

  it("keeps a prop physical when Jay steps onto it during a delayed heal",async()=>{
    const {props,wizard,answer}=setup(100,100);
    const obj=props.grabAt(150,150);
    if(typeof obj!=="string") throw Error("grab refused");
    await answer();
    props.press(wizard,{kind:"putDown"});
    props.processActions();
    await answer();
    expect(props.placePropAt(obj,500,400)).toBe(true);
    for(let i=0;i<300;i++) props.step(wizard);
    await answer();
    expect(props.status().props[0]?.phase).toBe("resting");
    for(let i=0;i<180;i++) props.step(wizard);
    expect(props.status().props[0]?.phase).toBe("healing");
    const surface=props.surfaces()[0]!;
    wizard.contact={kind:"ground",surface:{kind:"prop",id:surface.id}};
    await answer();
    for(let i=0;i<60;i++) props.step(wizard);
    expect(props.status().props[0]?.at).not.toBeNull();
    expect(props.status().holes.open).toBe(1);
    wizard.contact={kind:"air"};
    for(let i=0;i<60;i++) props.step(wizard);
    expect(props.status()).toMatchObject({props:[],holes:{open:0}});
    expectNoHoleRules();
  });
});
