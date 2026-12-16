"use client";

import { Suspense } from "react";
import { BrandCenter } from "@/components/brand/BrandCenter";
import { SkeletonBlocks } from "@/components/app/ui";

// The Brand center (tabs: look, domain, rules, templates). The old fields and design request pages lead here.
export default function BrandPage() {
  return (
    <Suspense fallback={<div className="view"><SkeletonBlocks rows={3} /></div>}>
      <BrandCenter />
    </Suspense>
  );
}