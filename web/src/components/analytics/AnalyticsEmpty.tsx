"use client";

// The empty state of an analytics panel: the brand dots, what is missing, what to do about it and, when there is one, the button for it.
// One look for every panel, so "no data" always says why and what to do next.
import type { ReactNode } from "react";
import { BrandDots } from "@/components/app/BrandDots";
import s from "./geomap.module.css";

export function AnalyticsEmpty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={s.statePanel} role="status">
      <BrandDots size="m" />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action && <div className={s.stateActions}>{action}</div>}
    </div>
  );
}
