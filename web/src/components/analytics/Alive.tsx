"use client";

// A plain wrapper whose "alive" loops (see app/alive.css) pause while it is off screen. For places that cannot call the hook themselves.
import { useAlive } from "@/lib/alive";

export function AliveScope({ children, style, className }: { children: React.ReactNode; style?: React.CSSProperties; className?: string }) {
  const ref = useAlive<HTMLDivElement>();
  return <div ref={ref} className={className} style={style}>{children}</div>;
}
