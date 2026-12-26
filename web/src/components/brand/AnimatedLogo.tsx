// The one logo of the product on public pages: the word "bench." with the three brand dots rising over it (the same picture as the home page
// top bar). `tone="white"` is for dark backgrounds. The dots stand still for people who ask for less movement. No hooks, so server pages use it too.
import Link from "next/link";
import { APP_NAME } from "@/lib/config";
import s from "./animated-logo.module.css";

export function AnimatedLogo({ tone = "ink", height = 44, href = "/", label, className }: { /** "adaptive" takes the text colour of its place (the app frame flips it with the dark theme). */ tone?: "ink" | "white" | "adaptive"; height?: number; /** Where it links; null draws the picture alone. */ href?: string | null; label?: string; /** Extra classes on the link (the app frame uses "logo" and "logo compact"). */ className?: string }) {
  const svg = (
    <svg className={s.logo} style={{ blockSize: height }} viewBox="0 0 215 62" fill="none" aria-hidden="true" focusable="false">
      <circle className={s.d} cx="62" cy="10" r="5.5" fill="#FF6B35" />
      <circle className={`${s.d} ${s.d2}`} cx="77" cy="10" r="5.5" fill="#3B82F6" />
      <circle className={`${s.d} ${s.d3}`} cx="92" cy="10" r="5.5" fill="#10B981" />
      <text x="0" y="52" fill={tone === "white" ? "#fff" : tone === "adaptive" ? "currentColor" : "#0A0A0A"} fontWeight="800" fontSize="48" letterSpacing="-1.5" style={{ fontFamily: "var(--font-poppins), Poppins, sans-serif" }}>bench.</text>
    </svg>
  );
  if (href === null) return svg;
  return <Link href={href} className={`${s.link}${className ? ` ${className}` : ""}`} aria-label={label ?? APP_NAME}>{svg}</Link>;
}
