"use client";

// The legal page helpers that need the browser: a table of contents that highlights the section being read, and a reading-progress
// bar made of the three BENCH dots. The text itself is server rendered, so the page reads fine without any of this.
import { useEffect, useState } from "react";
import { prefersReducedMotion } from "@/lib/useCountUp";
import styles from "./legal.module.css";

export interface TocItem {
  id: string;
  label: string;
}

const DOTS = 28;

export function ReadingProgress({ label }: { label: string }) {
  const [pct, setPct] = useState(0);
  useEffect(() => {
    const on = () => {
      const h = document.documentElement;
      const max = h.scrollHeight - h.clientHeight;
      setPct(max > 0 ? Math.min(100, Math.max(0, Math.round((h.scrollTop / max) * 100))) : 0);
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
    };
  }, []);
  const lit = Math.round((pct / 100) * DOTS);
  return (
    <div className={styles.progress} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <span className={styles.dotsRow} aria-hidden="true">
        {Array.from({ length: DOTS }, (_, i) => (
          <i key={i} data-on={i < lit} data-c={i % 3} />
        ))}
      </span>
      <b>{pct}%</b>
    </div>
  );
}

export function Toc({ items, title }: { items: TocItem[]; title: string }) {
  const [active, setActive] = useState(items[0]?.id ?? "");
  useEffect(() => {
    const els = items.map((i) => document.getElementById(i.id)).filter((e): e is HTMLElement => !!e);
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    const seen = new Map<string, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting ? e.boundingClientRect.top : Number.POSITIVE_INFINITY);
        const visible = [...seen.entries()].filter(([, top]) => Number.isFinite(top)).sort((a, b) => a[1] - b[1]);
        if (visible.length) setActive(visible[0][0]);
      },
      { rootMargin: "-90px 0px -60% 0px", threshold: 0 },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [items]);
  return (
    <nav className={styles.toc} aria-label={title}>
      <span className={styles.tocTitle}>{title}</span>
      <ol>
        {items.map((it, n) => (
          <li key={it.id}>
            <a
              href={`#${it.id}`}
              aria-current={active === it.id ? "location" : undefined}
              onClick={(e) => {
                const el = document.getElementById(it.id);
                if (!el) return;
                e.preventDefault();
                el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
                history.replaceState(null, "", `#${it.id}`);
                setActive(it.id);
              }}
            >
              <span>{n + 1}</span>
              {it.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
