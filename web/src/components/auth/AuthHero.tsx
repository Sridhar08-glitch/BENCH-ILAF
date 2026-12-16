"use client";

// The brand panel of the sign-in pages: a drifting field of the three BENCH dots on a canvas (they join with thin lines when near),
// three illustrated cards that float and tilt, and the steps lighting up one after the other. Decorative: hidden from screen readers.
// With reduced motion the canvas draws once and the cards and steps stand still.
import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/lib/useCountUp";
import styles from "./AuthHero.module.css";

const COLOURS = ["#FF6B35", "#3B82F6", "#10B981"];

interface Dot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  c: string;
}

function DotField() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const still = prefersReducedMotion();
    let w = 0;
    let h = 0;
    let dots: Dot[] = [];
    let raf = 0;
    const size = () => {
      const box = canvas.getBoundingClientRect();
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      w = Math.max(1, Math.round(box.width));
      h = Math.max(1, Math.round(box.height));
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const n = Math.max(18, Math.min(46, Math.round((w * h) / 16000)));
      dots = Array.from({ length: n }, (_, i) => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.35,
        vy: (Math.random() - 0.5) * 0.35,
        r: 1.8 + Math.random() * 2.6,
        c: COLOURS[i % 3],
      }));
    };
    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < dots.length; i++) {
        const a = dots[i];
        for (let j = i + 1; j < dots.length; j++) {
          const b = dots[j];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 120) {
            ctx.strokeStyle = `rgba(255,255,255,${0.16 * (1 - d / 120)})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }
      for (const d of dots) {
        ctx.fillStyle = d.c;
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    };
    const step = () => {
      for (const d of dots) {
        d.x += d.vx;
        d.y += d.vy;
        if (d.x < 0 || d.x > w) d.vx *= -1;
        if (d.y < 0 || d.y > h) d.vy *= -1;
      }
      draw();
      raf = requestAnimationFrame(step);
    };
    size();
    draw();
    if (!still) raf = requestAnimationFrame(step);
    const onResize = () => {
      size();
      draw();
    };
    window.addEventListener("resize", onResize);
    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden && !still) raf = requestAnimationFrame(step);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  return <canvas ref={ref} className={styles.field} aria-hidden="true" />;
}

/** One drawn card: a gradient cover, a round photo, a name line and two buttons. No person is shown. */
function MiniCard({ tone, className }: { tone: "orange" | "blue" | "green"; className: string }) {
  return (
    <div className={`${styles.card} ${styles[tone]} ${className}`} aria-hidden="true">
      <div className={styles.cover} />
      <div className={styles.photo}>
        <svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="9" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7z" /></svg>
      </div>
      <i className={styles.line} />
      <i className={`${styles.btn} ${styles.b1}`} />
      <i className={`${styles.btn} ${styles.b2}`} />
    </div>
  );
}

export function AuthHero({ steps }: { steps: string[] }) {
  const [on, setOn] = useState(0);
  useEffect(() => {
    if (prefersReducedMotion() || steps.length < 2) return;
    const id = window.setInterval(() => setOn((i) => (i + 1) % steps.length), 2600);
    return () => window.clearInterval(id);
  }, [steps.length]);
  return (
    <div className={styles.hero} aria-hidden="true">
      <span className={`${styles.blob} ${styles.o}`} />
      <span className={`${styles.blob} ${styles.b}`} />
      <span className={`${styles.blob} ${styles.g}`} />
      <DotField />
      <div className={styles.cards}>
        <MiniCard tone="green" className={styles.c1} />
        <MiniCard tone="orange" className={styles.c2} />
        <MiniCard tone="blue" className={styles.c3} />
        <span className={`${styles.ping} ${styles.p1}`} />
        <span className={`${styles.ping} ${styles.p2}`} />
      </div>
      <div className={styles.steps}>
        {steps.map((s, i) => (
          <span key={s} data-on={i === on}>{s}</span>
        ))}
      </div>
    </div>
  );
}
