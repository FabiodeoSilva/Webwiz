// @vitest-environment happy-dom
// ADR-019 amendment 3: the viewport probe. Its sentinel sits in our closed shadow root
// under `contain: strict`, is toggled only from the frame callback, and runs the
// read-and-scroll callback once per request.
import { describe, expect, it } from "vitest";
import { createViewportProbe, PROBE_BOX_PX } from "../lib/viewport-probe";

/** A ResizeObserver the test drives: `deliver()` is the browser's observation after layout. */
const fakeObserver = () => {
  const live: { cb: ResizeObserverCallback; targets: Element[] }[] = [];
  class Fake {
    targets: Element[] = [];
    constructor(readonly cb: ResizeObserverCallback) {
      live.push(this);
    }
    observe(el: Element) {
      this.targets.push(el);
    }
    unobserve() {}
    disconnect() {
      live.splice(live.indexOf(this), 1);
    }
  }
  return {
    ResizeObserver: Fake as unknown as typeof ResizeObserver,
    deliver: () => {
      for (const o of [...live]) o.cb([], o as unknown as ResizeObserver);
    },
    count: () => live.length,
    captureDelivery: () => {
      const batch = [...live];
      return () => { for (const o of batch) o.cb([], o as unknown as ResizeObserver); };
    },
  };
};

const setup = (onLaidOut: () => void = () => {}) => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = host.attachShadow({ mode: "closed" });
  const fake = fakeObserver();
  const probe = createViewportProbe({ root, doc: document, ResizeObserver: fake.ResizeObserver, onLaidOut });
  return { root, fake, probe, host };
};

describe("the viewport probe (ADR-019, amendment 3)", () => {
  it("keeps its sentinel in our shadow root, inside a box under contain: strict", () => {
    const { root } = setup();
    const box = root.firstElementChild as HTMLElement;
    expect(box.style.contain).toBe("strict");
    expect(box.style.width).toBe(`${PROBE_BOX_PX}px`);
    expect(box.style.height).toBe(`${PROBE_BOX_PX}px`);
    expect(box.getAttribute("aria-hidden")).toBe("true");
    expect(box.children).toHaveLength(1);
  });

  it("runs the callback once per request, and not for the first, unasked observation", () => {
    let runs = 0;
    const { fake, probe, root } = setup(() => runs++);
    fake.deliver(); // the observation that comes with observe()
    expect(runs).toBe(0);
    const sentinel = (root.firstElementChild as HTMLElement).firstElementChild as HTMLElement;
    const before = sentinel.style.width;
    probe.request();
    probe.request(); // twice in a frame: one toggle, one run
    expect(sentinel.style.width).not.toBe(before);
    fake.deliver();
    fake.deliver();
    expect(runs).toBe(1);
    probe.request();
    expect(sentinel.style.width).toBe(before); // toggled back: a size change every request
    fake.deliver();
    expect(runs).toBe(2);
  });

  it("refuses a toggle from inside the observer's callback (that would loop the observer)", () => {
    let error: unknown = null;
    const holder: { probe?: ReturnType<typeof createViewportProbe> } = {};
    const { fake, probe } = setup(() => {
      try {
        holder.probe!.request();
      } catch (e) {
        error = e;
      }
    });
    holder.probe = probe;
    probe.request();
    fake.deliver();
    expect(String(error)).toContain("inside the observer's callback");
  });

  it("a queued delivery after teardown cannot execute gameplay or rearm the sentinel", () => {
    let runs = 0;
    const { fake, probe, root } = setup(() => runs++);
    probe.request();
    const late = fake.captureDelivery();
    probe.destroy();
    late();
    probe.request();
    probe.destroy();
    expect(runs).toBe(0);
    expect(fake.count()).toBe(0);
    expect(root.children).toHaveLength(0);
  });

  it("destroy disconnects the observer and removes the box", () => {
    const { fake, probe, root } = setup();
    probe.destroy();
    expect(fake.count()).toBe(0);
    expect(root.children).toHaveLength(0);
  });
});
