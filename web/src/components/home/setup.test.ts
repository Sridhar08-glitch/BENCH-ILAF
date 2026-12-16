import { describe, expect, it } from "vitest";
import { GUIDES } from "@/lib/guide/guides";
import type { StepView } from "@/lib/guide/types";
import { groupOf, ringArcs, setupSegments } from "./setup";

const view = (ids: string[], done: string[] = [], optional: string[] = []): { steps: StepView[] } => ({
  steps: ids.map((id) => ({
    step: { id, title: "guide.open", text: "guide.open", route: "/app", optional: optional.includes(id) || undefined },
    status: done.includes(id) ? ("done" as const) : ("todo" as const),
    auto: false,
    href: "/app",
  })),
});

describe("setup ring groups", () => {
  it("puts every real guide step in a known group", () => {
    for (const guide of Object.values(GUIDES)) for (const s of guide.steps) expect(["brand", "people", "launch"], s.id).toContain(groupOf(s.id));
  });

  it("sends an unknown step to launch", () => {
    expect(groupOf("something-new")).toBe("launch");
  });

  it("groups the owner checklist into brand, people and launch in ring order", () => {
    const owner = GUIDES.company_owner.steps.map((s) => s.id);
    const segs = setupSegments(view(owner, ["brand", "invite"], ["directory"]));
    expect(segs.map((s) => s.id)).toEqual(["brand", "people", "launch"]);
    expect(segs[0].steps.map((s) => s.step.id)).toEqual(["brand", "card-style", "lock"]);
    expect(segs[0].fraction).toBeCloseTo(1 / 3);
    expect(segs[1].fraction).toBeCloseTo(1 / 2);
    // the optional directory step is listed but does not count
    expect(segs[2].counted).toBe(1);
    expect(segs[2].steps).toHaveLength(2);
    expect(segs[2].fraction).toBe(0);
  });

  it("leaves out a group with no steps (a personal checklist has no people segment)", () => {
    const segs = setupSegments(view(GUIDES.personal.steps.map((s) => s.id), ["profile", "buttons"]));
    expect(segs.map((s) => s.id)).toEqual(["brand", "launch"]);
    expect(segs[0].fraction).toBeCloseTo(2 / 3);
    expect(segs[1].fraction).toBe(0);
  });

  it("counts a skipped step as finished", () => {
    const v = view(["invite", "departments"]);
    v.steps[0].status = "skipped";
    expect(setupSegments(v)[0].fraction).toBe(0.5);
  });

  it("fills a segment made only of optional steps by the ones that are done", () => {
    const segs = setupSegments(view(["directory"], ["directory"], ["directory"]));
    expect(segs[0].counted).toBe(0);
    expect(segs[0].fraction).toBe(1);
  });
});

describe("ring arcs", () => {
  it("draws nothing for no segments", () => {
    expect(ringArcs([], 60)).toEqual([]);
  });

  it("makes one full circle without a gap for a single segment", () => {
    const [a] = ringArcs([0.5], 60);
    const circ = Math.round(2 * Math.PI * 60 * 100) / 100;
    expect(a.trackDash.startsWith(`${circ} `)).toBe(true);
    expect(a.fillDash.startsWith(`${Math.round(circ * 0.5 * 100) / 100} `)).toBe(true);
    expect(a.rotate).toBe(-90);
  });

  it("spaces three segments 120 degrees apart and fills them by their fraction", () => {
    const arcs = ringArcs([0, 0.5, 1], 60, 10);
    expect(arcs).toHaveLength(3);
    expect(arcs[1].rotate - arcs[0].rotate).toBeCloseTo(120, 1);
    expect(arcs[2].rotate - arcs[1].rotate).toBeCloseTo(120, 1);
    expect(arcs[0].fillDash.startsWith("0 ")).toBe(true);
    // a full segment fills exactly its track
    expect(arcs[2].fillDash.split(" ")[0]).toBe(arcs[2].trackDash.split(" ")[0]);
  });

  it("clamps fractions outside 0 to 1", () => {
    const [a, b] = ringArcs([-2, 7], 60, 10);
    expect(a.fillDash.startsWith("0 ")).toBe(true);
    expect(b.fillDash.split(" ")[0]).toBe(b.trackDash.split(" ")[0]);
  });

  it("mirrors the ring in a right-to-left language", () => {
    const ltr = ringArcs([1, 1, 1], 60, 10, false);
    const rtl = ringArcs([1, 1, 1], 60, 10, true);
    expect(rtl[0].rotate).not.toBe(ltr[0].rotate);
    expect(rtl[1].rotate).toBeLessThan(rtl[0].rotate);
  });
});
