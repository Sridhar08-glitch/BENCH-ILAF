"use client";

// The "alive" motion of numbers and graphs: loops (a glint on a line, a shimmer on a bar, a soft pulse) that run only while the
// element can be seen. One shared IntersectionObserver sets data-alive="on" or "off" on every element that asked for it, and one
// listener sets data-alive-hidden on <html> while the tab is hidden. The look is in app/alive.css (it reads these attributes).
import { useCallback, useEffect, useRef } from "react";

/** Whether the loops of an element should run. Pure, so it can be tested. */
export function aliveState(visible: boolean, docHidden: boolean, reduced: boolean): "on" | "off" {
  return visible && !docHidden && !reduced ? "on" : "off";
}

interface Entry {
  target: Element;
  isIntersecting: boolean;
}
type ObserverCtor = new (cb: (entries: Entry[]) => void, init?: { rootMargin?: string }) => { observe(e: Element): void; unobserve(e: Element): void; disconnect(): void };

/**
 * Watches elements and sets their data-alive attribute. `IO` is injected so a test can use a fake. `observe` returns a stop function.
 * An element starts as "on" (so a browser without IntersectionObserver still shows the loops) until the first report arrives.
 */
export function createAliveWatcher(IO: ObserverCtor | undefined) {
  const seen = new Set<Element>();
  const io = IO
    ? new IO((entries) => {
        for (const e of entries) e.target.setAttribute("data-alive", aliveState(e.isIntersecting, false, false));
      }, { rootMargin: "80px" })
    : null;
  return {
    observe(el: Element): () => void {
      seen.add(el);
      el.setAttribute("data-alive", "on");
      io?.observe(el);
      return () => {
        seen.delete(el);
        io?.unobserve(el);
        el.removeAttribute("data-alive");
      };
    },
    count: () => seen.size,
  };
}

let shared: ReturnType<typeof createAliveWatcher> | null = null;
let listening = false;

function watcher() {
  if (!shared) shared = createAliveWatcher(typeof IntersectionObserver !== "undefined" ? (IntersectionObserver as unknown as ObserverCtor) : undefined);
  if (!listening && typeof document !== "undefined") {
    listening = true;
    const sync = () => document.documentElement.toggleAttribute("data-alive-hidden", document.hidden);
    document.addEventListener("visibilitychange", sync);
    sync();
  }
  return shared;
}

/** A ref callback for the root of a chart or number block: its loops pause while it is off screen. */
export function useAlive<T extends Element = HTMLElement>(): (el: T | null) => void {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  return useCallback((el: T | null) => {
    stop.current?.();
    stop.current = el ? watcher().observe(el) : null;
  }, []);
}
