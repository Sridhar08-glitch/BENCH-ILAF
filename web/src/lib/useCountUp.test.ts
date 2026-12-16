import { describe, expect, it } from "vitest";
import { countUpValue, runCountUp, type CountUpHost } from "./useCountUp";

/** A clock the test drives by hand: tick(t) runs the frame callbacks that were asked for. */
function fakeHost() {
  let next = 1;
  const pending = new Map<number, (t: number) => void>();
  const host: CountUpHost = {
    raf: (cb) => {
      pending.set(next, cb);
      return next++;
    },
    cancel: (id) => void pending.delete(id),
  };
  return {
    host,
    tick(t: number) {
      const run = [...pending.entries()];
      pending.clear();
      for (const [, cb] of run) cb(t);
    },
    count: () => pending.size,
  };
}

describe("countUpValue", () => {
  it("starts at the start, ends at the target and never goes past it", () => {
    expect(countUpValue(0, 100, 0)).toBe(0);
    expect(countUpValue(0, 100, 1)).toBe(100);
    expect(countUpValue(0, 100, 2)).toBe(100);
    expect(countUpValue(0, 100, -1)).toBe(0);
    expect(countUpValue(50, 100, 0.5)).toBeGreaterThan(75);
  });
  it("counts down as well", () => {
    expect(countUpValue(100, 40, 1)).toBe(40);
    expect(countUpValue(100, 40, 0.5)).toBeLessThan(100);
  });
});

describe("runCountUp", () => {
  it("ends exactly on the target", () => {
    const f = fakeHost();
    const seen: number[] = [];
    runCountUp(0, 1234, 1000, (v) => seen.push(v), f.host);
    f.tick(10);
    f.tick(500);
    f.tick(1010);
    expect(seen[seen.length - 1]).toBe(1234);
    expect(f.count()).toBe(0);
  });

  it("a target that changes in the middle starts from what is shown and ends on the new target", () => {
    const f = fakeHost();
    let shown = 0;
    const stop = runCountUp(0, 1000, 1000, (v) => (shown = v), f.host);
    f.tick(0);
    f.tick(400);
    const partial = shown;
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(1000);
    stop();
    f.tick(450); // the stopped count must not move the number any more
    expect(shown).toBe(partial);
    runCountUp(shown, 300, 1000, (v) => (shown = v), f.host);
    f.tick(500);
    f.tick(900);
    expect(shown).toBeLessThan(partial);
    f.tick(1600);
    expect(shown).toBe(300);
  });

  it("a stopped count leaves nothing scheduled (the strict mode double run)", () => {
    const f = fakeHost();
    const stop = runCountUp(0, 10, 500, () => {}, f.host);
    expect(f.count()).toBe(1);
    stop();
    expect(f.count()).toBe(0);
  });

  it("a count of no length jumps to the target at once", () => {
    const f = fakeHost();
    let shown = -1;
    runCountUp(0, 77, 0, (v) => (shown = v), f.host);
    f.tick(5);
    expect(shown).toBe(77);
  });

  it("after a long pause (a hidden tab) the next frame finishes the count", () => {
    const f = fakeHost();
    let shown = 0;
    runCountUp(0, 500, 1000, (v) => (shown = v), f.host);
    f.tick(0);
    f.tick(60_000);
    expect(shown).toBe(500);
  });
});
