"use client";

// The lists of "Everything inside" open by themselves (a link to #more-<area> and the CSS :target rule). This adds what a script can: focus moves
// into the list, Tab stays inside, Escape closes it, and focus goes back to the tile that opened it.
import { useEffect } from "react";

const FOCUSABLE = "a[href], button:not([disabled])";

export function DrawerEnhance() {
  useEffect(() => {
    let from: HTMLElement | null = null;
    const current = () => {
      const id = window.location.hash.slice(1);
      return id.startsWith("more-") ? document.getElementById(id) : null;
    };
    const onHash = () => {
      const open = current();
      if (open) {
        const close = open.querySelector<HTMLElement>("[aria-label][href='#more']");
        close?.focus();
      } else if (from) {
        from.focus();
        from = null;
      }
    };
    const onClick = (e: MouseEvent) => {
      const tile = (e.target as HTMLElement).closest<HTMLElement>("[data-drawer]");
      if (tile) from = tile;
    };
    const onKey = (e: KeyboardEvent) => {
      const open = current();
      if (!open) return;
      if (e.key === "Escape") {
        e.preventDefault();
        window.location.hash = "#more";
        return;
      }
      if (e.key !== "Tab") return;
      const items = Array.from(open.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.tabIndex >= 0 && el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !open.contains(active))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (active === last || !open.contains(active))) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("hashchange", onHash);
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    onHash();
    return () => {
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  return null;
}
