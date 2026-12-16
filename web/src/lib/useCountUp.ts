"use client";

import { useEffect, useRef, useState } from "react";

/** True when the person asked their system for less motion. Safe on the server (false). */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The shown number at progress p (0..1) of a count from `start` to `target`, eased out. Pure. */
export function countUpValue(start: number, target: number, p: number): number {
  const q = Math.min(1, Math.max(0, p));
  return Math.round(start + (target - start) * (1 - Math.pow(1 - q, 3)));
}

export interface CountUpHost {
  /** the same as requestAnimationFrame / cancelAnimationFrame (injected so a test can drive time) */
  raf: (cb: (t: number) => void) => number;
  cancel: (id: number) => void;
}

/**
 * Runs one count from `start` to `target` and calls `onValue` with each step; the last call is always exactly `target`
 * (rounded). Returns a stop function: a count that is stopped leaves the last shown value where it is, and the next count
 * starts from there, so a change of target in the middle of a count never jumps or sticks on a partial number.
 */
export function runCountUp(start: number, target: number, ms: number, onValue: (v: number) => void, host: CountUpHost): () => void {
  let id = 0;
  let t0 = -1;
  let stopped = false;
  const step = (t: number) => {
    if (stopped) return;
    if (t0 < 0) t0 = t;
    const p = ms <= 0 ? 1 : Math.min(1, (t - t0) / ms);
    onValue(p >= 1 ? Math.round(target) : countUpValue(start, target, p));
    if (p < 1) id = host.raf(step);
  };
  id = host.raf(step);
  return () => {
    stopped = true;
    host.cancel(id);
  };
}

/**
 * A number that counts up from 0 on the first show and glides from what is on screen to every new `target` (a new date range,
 * fresh data). With reduced motion, or on the server, it shows `target` at once.
 * Returns an integer; format it with the i18n number formatter at the call site.
 */
export function useCountUp(target: number, ms = 1100): number {
  const [value, setValue] = useState(target);
  const shown = useRef(0);
  const first = useRef(true);
  useEffect(() => {
    if (prefersReducedMotion() || !Number.isFinite(target) || typeof requestAnimationFrame !== "function") {
      first.current = false;
      shown.current = target;
      setValue(target);
      return;
    }
    // The first count starts at 0. A repeated effect run (React strict mode in development) keeps what is shown.
    const start = first.current ? 0 : shown.current;
    first.current = false;
    return runCountUp(start, target, ms, (v) => {
      shown.current = v;
      setValue(v);
    }, { raf: (cb) => requestAnimationFrame(cb), cancel: (id) => cancelAnimationFrame(id) });
  }, [target, ms]);
  return value;
}
