// Pure logic of the setup ring on Home: the checklist steps (lib/guide) grouped into up to three coloured segments
// (orange, blue, green: the BENCH dots), and the arc geometry of the ring. No React here, so every rule can be tested alone.
import type { GuideView, StepView } from "@/lib/guide/types";

export type SetupGroupId = "brand" | "people" | "launch";

/** The segments in ring order, with the BENCH dot colour each one uses. */
export const SETUP_GROUPS: readonly { id: SetupGroupId; color: string }[] = [
  { id: "brand", color: "var(--dot-orange)" },
  { id: "people", color: "var(--dot-blue)" },
  { id: "launch", color: "var(--dot-green)" },
];

/** Which segment a guide step belongs to. A step this table does not know counts as "launch". */
const GROUP_OF: Record<string, SetupGroupId> = {
  profile: "brand",
  buttons: "brand",
  design: "brand",
  brand: "brand",
  "card-style": "brand",
  lock: "brand",
  "fill-details": "brand",
  invite: "people",
  departments: "people",
  "accept-invite": "people",
  publish: "launch",
  share: "launch",
  "publish-cards": "launch",
  directory: "launch",
  "send-approval": "launch",
};

export function groupOf(stepId: string): SetupGroupId {
  return GROUP_OF[stepId] ?? "launch";
}

export interface SetupSegment {
  id: SetupGroupId;
  color: string;
  steps: StepView[];
  /** Steps that count towards "all done" (not optional). */
  counted: number;
  /** Counted steps that are done or skipped. */
  done: number;
  /** 0 to 1: how much of the segment is filled. A segment of optional steps only is filled by the ones that are done. */
  fraction: number;
}

/** The segments that have at least one step, in ring order. */
export function setupSegments(view: Pick<GuideView, "steps">): SetupSegment[] {
  const out: SetupSegment[] = [];
  for (const g of SETUP_GROUPS) {
    const steps = view.steps.filter((s) => groupOf(s.step.id) === g.id);
    if (steps.length === 0) continue;
    const counted = steps.filter((s) => !s.step.optional);
    const done = counted.filter((s) => s.status !== "todo").length;
    const fraction = counted.length > 0 ? done / counted.length : steps.filter((s) => s.status !== "todo").length / steps.length;
    out.push({ id: g.id, color: g.color, steps, counted: counted.length, done, fraction });
  }
  return out;
}

export interface RingArc {
  /** stroke-dasharray of the grey track and of the coloured fill */
  trackDash: string;
  fillDash: string;
  /** SVG rotate() angle that puts the arc in its place, in degrees */
  rotate: number;
}

/**
 * The arcs of a ring with `fractions.length` segments. Segments are separated by a gap (none when there is only one);
 * each starts at the top and runs clockwise. In a right-to-left language the ring is mirrored with `rtl`.
 */
export function ringArcs(fractions: number[], radius: number, gap = 10, rtl = false): RingArc[] {
  const n = fractions.length;
  if (n === 0) return [];
  const circ = 2 * Math.PI * radius;
  const g = n === 1 ? 0 : gap;
  const seg = circ / n - g;
  return fractions.map((f, i) => {
    const clamped = Math.min(1, Math.max(0, f));
    const half = ((g / 2) / circ) * 360;
    const start = -90 + (i * 360) / n + half;
    return {
      trackDash: `${round(seg)} ${round(circ - seg)}`,
      fillDash: `${round(seg * clamped)} ${round(circ - seg * clamped)}`,
      // mirrored across the vertical axis (the top stays the top): an arc [a, a+s] becomes [180-a-s, 180-a]
      rotate: round(rtl ? 180 - start - (seg / circ) * 360 : start),
    };
  });
}

const round = (n: number) => Math.round(n * 100) / 100;
