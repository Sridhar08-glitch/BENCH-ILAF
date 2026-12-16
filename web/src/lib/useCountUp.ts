"use client";

import { useEffect, useRef, useState } from "react";

/** True when the person asked their system for less motion. Safe on the server (false). */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * A number that counts up from 0 (or from its last value) to `target`. With reduced motion, or on the server, it shows `target` at once.
 * Returns an integer; format it with the i18n number formatter at the call site.
 */
export function useCountUp(target: number, ms = 1100): number {
  const [value, setValue] = useState(target);
  const from = useRef(0);
  const first = useRef(true);
  useEffect(() => {
    if (prefersReducedMotion() || !Number.isFinite(target)) {
      setValue(target);
      from.current = target;
      return;
    }
    const start = first.current ? 0 : from.current;
    first.current = false;
    let raf = 0;
    let t0 = 0;
    const step = (t: number) => {
      if (!t0) t0 = t;
      const p = Math.min(1, (t - t0) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      const v = Math.round(start + (target - start) * eased);
      from.current = v;
      setValue(v);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}
