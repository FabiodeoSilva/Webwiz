// Jay posed live: the driver picks the lab's motions from the wizard's state, and his rig is
// read from his own SVG and painted each frame on one canvas, with finite geometry.
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { JAY_HEIGHT_PX, JAY_M_PER_PX, JAY_PX_PER_UNIT, createJayDriver, jayBody, createJayLook, jayRest, makeMovement, makeRig, parsePath, pathD, readJayArt, type ClipData, type JayInput } from "../src/jay/index.js";

const clips = JSON.parse(readFileSync(new URL("../../../apps/extension/assets/jay/clips.json", import.meta.url), "utf8")) as ClipData;
const svg = readFileSync(new URL("../../../apps/extension/assets/jay/jay-profile.svg", import.meta.url), "utf8");
const movement = makeMovement(makeRig(clips));
type DomWindow = Parameters<typeof readJayArt>[0];
const speeds = () => ({ walkSpeed: 220, runSpeed: 290, sprintSpeed: 420, jumpSpeed: 720, maxFallSpeed: 1100 });
const still: JayInput = { contact: "ground", side: 0, vx: 0, vy: 0, facing: 1, posture: "stand", locomotion: "walk", carrying: false, airJumpsLeft: 1, dropping: false, climb: null, ledge: null };
const run = (inputs: readonly Partial<JayInput>[], frames = 6) => {
  const d = createJayDriver(movement, speeds);
  let f = d.step(still, 1 / 60);
  for (const i of inputs) for (let k = 0; k < frames; k++) f = d.step({ ...still, ...i }, 1 / 60);
  return f;
};

describe("Jay's driver", () => {
  it.each([
    ["idle", [{}]],
    ["walk", [{ vx: 150 }]],
    ["run", [{ vx: 290 }]],
    ["sprint", [{ vx: 420, locomotion: "sprint" }]],
    ["crouch", [{ posture: "crouch" }]],
    ["crouchwalk", [{ posture: "crouch", vx: 120 }]],
    ["slide", [{ locomotion: "slide", vx: 300 }]],
    ["jump", [{ contact: "air", vy: -500 }]],
    ["double", [{ contact: "air", vy: -500 }, { contact: "air", vy: -600, airJumpsLeft: 0 }]],
    ["walljump", [{ contact: "wall", side: 1 }, { contact: "air", vy: -500 }]],
    ["wallslide", [{ contact: "wall", side: -1, vy: 100 }]],
    ["hang", [{ contact: "ledge", side: 1, ledge: { dx: 8, dy: 46 } }]],
    ["climb", [{ contact: "ledge", side: 1, ledge: { dx: 8, dy: 46 } }, { climb: 0.5, ledge: { dx: 8, dy: 10 } }]],
    ["drop", [{}, { contact: "air", vy: 100, dropping: true }]],
  ] as const)("%s from the wizard's state", (motion, inputs) => {
    expect(run(inputs as readonly Partial<JayInput>[]).motion).toBe(motion);
  });

  it("lands into the jump's last keys, then stands", () => {
    const d = createJayDriver(movement, speeds);
    d.step({ ...still, contact: "air", vy: 400 }, 1 / 60);
    expect(d.step(still, 1 / 60).motion).toBe("jump");
    for (let k = 0; k < 20; k++) d.step(still, 1 / 60);
    expect(d.step(still, 1 / 60).motion).toBe("idle");
  });

  it("faces the wall he slides and the ledge he hangs from", () => {
    expect(run([{ contact: "wall", side: -1, facing: 1 }]).facing).toBe(-1);
    expect(run([{ contact: "ledge", side: 1, facing: -1, ledge: { dx: 8, dy: 46 } }]).facing).toBe(1);
  });

  it("hangs with his hands on the corner: his drawn feet move, the box doesn't", () => {
    const f = run([{ contact: "ledge", side: 1, ledge: { dx: 8, dy: 46 } }]);
    // The lab grips 0.47 m ahead of and 1.57 m above his feet; the corner is 8 px ahead and 46 px up.
    expect(f.offset.x).toBeCloseTo(8 - 0.47 / JAY_M_PER_PX, 6);
    expect(f.offset.y).toBeCloseTo(1.57 / JAY_M_PER_PX - 46, 6);
    const hand = Math.max(f.pose.hand_l[1], f.pose.hand_r[1]);
    expect(Math.abs(hand - 1.57)).toBeLessThan(0.08);
    expect(run([{ contact: "ledge", side: -1, facing: 1, ledge: { dx: 8, dy: 46 } }]).offset.x).toBeCloseTo(-(8 - 0.47 / JAY_M_PER_PX), 6);
    expect(run([{ vx: 200 }]).offset).toEqual({ x: 0, y: 0 });
  });

  it("steps by distance: his feet keep to the page", () => {
    // A planted foot moves back exactly as fast as he moves forward (lab metres at his drawn size),
    // at a walk and at a run: a gait timed by the clock matches one speed at most.
    for (const vx of [120, 300]) {
      const d = createJayDriver(movement, speeds);
      const zs = Array.from({ length: 60 }, () => d.step({ ...still, vx }, 1 / 60).pose.ball_l[2]);
      const slides = zs.slice(1).map((z, k) => (zs[k]! - z) / (1 / 60));
      const planted = slides.filter((v) => Math.abs(v - vx * JAY_M_PER_PX) < 0.15 * vx * JAY_M_PER_PX);
      expect(planted.length, `${vx} px/s`).toBeGreaterThan(8);
    }
  });

  it("has a drawn body 220 px tall on the box's feet", () => {
    expect(jayBody({ x: 10, y: 100, w: 54, h: 44 })).toEqual({ x: 10, y: 144 - JAY_HEIGHT_PX, w: 54, h: JAY_HEIGHT_PX });
  });

  it("gives finite poses at any frame time", () => {
    const d = createJayDriver(movement, speeds);
    for (const dt of [0, 1 / 240, 1 / 60, 0.1, 5, -1]) {
      const f = d.step({ ...still, vx: 220 }, dt);
      for (const v of Object.values(f.pose)) expect(v.every(Number.isFinite)).toBe(true);
    }
  });
});

describe("Jay's paths", () => {
  it("hold any absolute M/L/Q/C/Z path as cubics", () => {
    expect(pathD(parsePath("M0 0 L30 0 Q30 30 0 30Z"))).toBe("M0 0 C10 0 20 0 30 0 C30 20 20 30 0 30 Z");
  });

  it("read relative commands and repeated coordinates", () => {
    expect(pathD(parsePath("M3 3 l3 0 3 3 q0 3 -3 3z"))).toBe("M3 3 C4 3 5 3 6 3 C7 4 8 5 9 6 C9 8 8 9 6 9 Z");
  });

  it("refuse commands his art never uses", () => {
    expect(() => parsePath("M0 0 a5 5 0 0 1 10 0")).toThrow();
    expect(() => parsePath("M0 0 L5")).toThrow();
  });
});

describe("Jay's look", () => {
  type Call = { name: string; args: unknown[] };
  let win: Window;
  let doc: Document;
  let box: HTMLElement;
  let calls: Call[];
  /** A recording 2D context: happy-dom paints nothing, so the test reads what was asked of it. */
  const fakeContext = () => {
    const gradient = () => ({ addColorStop: (...args: unknown[]) => calls.push({ name: "addColorStop", args }) });
    return new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => (k in t ? t[k] : k === "createLinearGradient" || k === "createRadialGradient" ? (...args: unknown[]) => (calls.push({ name: k, args }), gradient()) : (...args: unknown[]) => void calls.push({ name: k, args })),
      set: (t, k: string, v) => {
        t[k] = v;
        calls.push({ name: `=${k}`, args: [v] });
        return true;
      },
    });
  };
  beforeEach(() => {
    win = new Window({ url: "https://en.wikipedia.org/wiki/X" });
    doc = win.document as unknown as Document;
    box = doc.body.appendChild(doc.createElement("div"));
    calls = [];
    (win.HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = fakeContext;
  });
  const art = () => readJayArt((win as unknown as DomWindow), svg);
  const named = (name: string) => calls.filter((c) => c.name === name);
  const frame = () => {
    const i = calls.map((c) => c.name).lastIndexOf("clearRect");
    return calls.slice(i);
  };

  it("reads his art once: groups, gradients and clips", () => {
    const a = art();
    expect(a.art.tag).toBe("g");
    expect(a.grads.size).toBe(19);
    expect([...a.clips.keys()]).toEqual(["back-coat-clip", "sleeve-clip", "hatband-clip"]);
    expect(() => readJayArt((win as unknown as DomWindow), "<html></html>")).toThrow();
  });

  it("is one canvas in the box, hidden from screen readers", () => {
    const look = createJayLook(box, art(), jayRest(movement));
    expect(box.children.length).toBe(1);
    expect(box.firstElementChild).toBe(look.el);
    expect(look.el.localName).toBe("canvas");
    expect(look.el.getAttribute("aria-hidden")).toBe("true");
  });

  it("paints every motion with finite geometry, balanced, and moves his legs as he walks", () => {
    const look = createJayLook(box, art(), jayRest(movement));
    const d = createJayDriver(movement, speeds);
    look.draw(d.step(still, 1 / 60).pose, 1, "idle", 1 / 60);
    const curves = (f: Call[]) => f.filter((c) => c.name === "bezierCurveTo").map((c) => c.args);
    const standing = curves(frame());
    expect(standing.length).toBeGreaterThan(200);
    for (const i of [{ vx: 200 }, { vx: 420 }, { contact: "air", vy: -600 }, { contact: "ledge", side: 1, ledge: { dx: 8, dy: 46 } }, { posture: "crouch" }, { locomotion: "slide" }] as Partial<JayInput>[]) {
      for (let k = 0; k < 10; k++) {
        const f = d.step({ ...still, ...i }, 1 / 60);
        look.draw(f.pose, f.facing, f.motion, 1 / 60);
      }
      const f = frame();
      for (const c of f) for (const a of c.args) if (typeof a === "number") expect(Number.isFinite(a), `${c.name} ${JSON.stringify(i)}`).toBe(true);
      expect(f.filter((c) => c.name === "save").length).toBe(f.filter((c) => c.name === "restore").length);
      expect(f.filter((c) => c.name === "fill").length).toBeGreaterThan(60);
    }
    expect(curves(frame())).not.toEqual(standing);
  });

  it("mirrors for facing left and leaves the star pin off there", () => {
    const look = createJayLook(box, art(), jayRest(movement));
    const pose = jayRest(movement);
    look.draw(pose, 1, "idle", 0);
    const right = frame().filter((c) => c.name === "fill").length;
    look.draw(pose, -1, "idle", 0);
    expect(look.el.style.transform).toBe("scaleX(-1)");
    expect(frame().filter((c) => c.name === "fill").length).toBeLessThan(right);
    look.draw(pose, 1, "idle", 0);
    expect(look.el.style.transform).toBe("");
  });

  it("sizes its pixels to the screen's density", () => {
    const look = createJayLook(box, art(), jayRest(movement));
    (win as unknown as { devicePixelRatio: number }).devicePixelRatio = 2;
    look.draw(jayRest(movement), 1, "idle", 0);
    expect(look.el.width).toBe(Math.ceil(1240 * JAY_PX_PER_UNIT * 2));
    expect(look.el.height).toBe(Math.ceil(1440 * JAY_PX_PER_UNIT * 2));
    expect(named("=width")).toEqual([]); // sizing is on the element, not the context
  });

  it("stands 220 px tall, hat tip to slippers", () => {
    expect(JAY_HEIGHT_PX).toBe(220);
    expect((1170 - 27) * JAY_PX_PER_UNIT).toBeCloseTo(220, 6);
  });

  it("puts his feet on the middle of the box's bottom", () => {
    const look = createJayLook(box, art(), jayRest(movement));
    look.place(18, 44);
    const left = parseFloat(look.el.style.left);
    const top = parseFloat(look.el.style.top);
    const w = parseFloat(look.el.style.width);
    const h = parseFloat(look.el.style.height);
    // The anchor (290, 1170) in a 1240 × 1440 window starting at (-330, -180).
    expect(left + (w * 620) / 1240).toBeCloseTo(9, 0);
    expect(top + (h * 1350) / 1440).toBeCloseTo(44, 0);
  });

  it("goes away entirely", () => {
    createJayLook(box, art(), jayRest(movement)).destroy();
    expect(box.children.length).toBe(0);
  });
});
