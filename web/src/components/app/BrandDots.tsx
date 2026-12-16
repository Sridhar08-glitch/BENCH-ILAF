"use client";

/**
 * The three BENCH dots (orange, blue, green) used as a recurring brand motif: a section marker, a loader and a celebration.
 *  - size "s" is a heading marker, "m" a loader, "l" a hero accent.
 *  - hop makes them bounce one after the other (switched off for people who prefer reduced motion, see globals.css).
 * Decorative: hidden from screen readers. Give the surrounding control or text its own label.
 */
export function BrandDots({ size = "s", hop = false, className = "" }: { size?: "s" | "m" | "l"; hop?: boolean; className?: string }) {
  return (
    <span className={`brand-dots bd-${size}${hop ? " bd-hop" : ""}${className ? ` ${className}` : ""}`} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

/** A loading line: the dots hop and a short text is announced politely. */
export function DotsLoader({ label }: { label: string }) {
  return (
    <div className="dots-loader" role="status" aria-live="polite">
      <BrandDots size="m" hop />
      <span>{label}</span>
    </div>
  );
}
