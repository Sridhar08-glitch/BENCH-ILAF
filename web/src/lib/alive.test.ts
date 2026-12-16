import { describe, expect, it } from "vitest";
import { aliveState, createAliveWatcher } from "./alive";

type Cb = (entries: { target: Element; isIntersecting: boolean }[]) => void;

function fakeEl() {
  const attrs = new Map<string, string>();
  return {
    attrs,
    setAttribute: (k: string, v: string) => void attrs.set(k, v),
    removeAttribute: (k: string) => void attrs.delete(k),
  } as unknown as Element & { attrs: Map<string, string> };
}

function fakeIO() {
  const observed = new Set<Element>();
  let cb: Cb = () => {};
  class IO {
    constructor(c: Cb) {
      cb = c;
    }
    observe(e: Element) {
      observed.add(e);
    }
    unobserve(e: Element) {
      observed.delete(e);
    }
    disconnect() {
      observed.clear();
    }
  }
  return { IO, observed, report: (target: Element, isIntersecting: boolean) => cb([{ target, isIntersecting }]) };
}

describe("aliveState", () => {
  it("runs only when visible, the tab is shown and motion is allowed", () => {
    expect(aliveState(true, false, false)).toBe("on");
    expect(aliveState(false, false, false)).toBe("off");
    expect(aliveState(true, true, false)).toBe("off");
    expect(aliveState(true, false, true)).toBe("off");
  });
});

describe("createAliveWatcher", () => {
  it("starts on, pauses when the element leaves the screen and runs again when it returns", () => {
    const f = fakeIO();
    const w = createAliveWatcher(f.IO);
    const el = fakeEl();
    w.observe(el);
    expect(el.attrs.get("data-alive")).toBe("on");
    f.report(el, false);
    expect(el.attrs.get("data-alive")).toBe("off");
    f.report(el, true);
    expect(el.attrs.get("data-alive")).toBe("on");
  });

  it("stops watching and cleans up", () => {
    const f = fakeIO();
    const w = createAliveWatcher(f.IO);
    const el = fakeEl();
    const stop = w.observe(el);
    expect(f.observed.size).toBe(1);
    expect(w.count()).toBe(1);
    stop();
    expect(f.observed.size).toBe(0);
    expect(w.count()).toBe(0);
    expect(el.attrs.has("data-alive")).toBe(false);
  });

  it("without IntersectionObserver the loops simply stay on", () => {
    const w = createAliveWatcher(undefined);
    const el = fakeEl();
    w.observe(el);
    expect(el.attrs.get("data-alive")).toBe("on");
  });
});
