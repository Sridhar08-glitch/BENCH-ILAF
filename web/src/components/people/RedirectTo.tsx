"use client";

// Sends the browser to another address as soon as the page shows. Used by the old Team and Departments addresses, which now
// live in People. It runs inside the app frame, so the person is already signed in and the usual role rules apply on the new page.
// The router does the move; if the address has not changed after a moment (a slow or blocked soft navigation) a normal page load finishes it.
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { SkeletonBlocks } from "@/components/app/ui";

export function RedirectTo({ href }: { href: string }) {
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    const here = pathname;
    router.replace(href);
    const fallback = window.setTimeout(() => {
      if (window.location.pathname === here) window.location.replace(href);
    }, 1500);
    return () => window.clearTimeout(fallback);
  }, [router, href, pathname]);
  return <div className="view"><SkeletonBlocks rows={2} /></div>;
}
