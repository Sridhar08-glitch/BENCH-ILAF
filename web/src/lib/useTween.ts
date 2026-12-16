"use client";

import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "./useCountUp";

/** The value of a tween at progress p (0..1), eased out. Pure so it can be tested. */
export function tweenValue(from: number, to: number, p: number): number {
  const q = Math.min(1, Math.max(0, p));
  return Math.round(from + (to - from) * (1 - Math.pow(1 - q, 3)));
}

/**
 * Shows `target` at once the first time, then glides to every new target. For prices that change when a switch or a tick box
 * changes (useCountUp counts up from 0 on the first show, which is wrong for a price). Reduced motion: no gliding.
 */
export function useTween(target: number, ms = 450): number {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (prefersReducedMotion() || !Number.isFinite(target) || from.current === target) {
      from.current = target;
      setValue(target);
      return;
    }
    const start = from.current;
    let raf = 0;
    let t0 = 0;
    const step = (t: number) => {
      if (!t0) t0 = t;
      const p = Math.min(1, (t - t0) / ms);
      const v = tweenValue(start, target, p);
      from.current = v;
      setValue(v);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}
