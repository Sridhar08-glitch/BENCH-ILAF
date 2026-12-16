"use client";

import { BenchError, useDevLog } from "@/components/brand/BenchError";

// Inside the staff frame: the sidebar stays and the main area shows the error.
export default function StaffError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useDevLog(error);
  return <BenchError kind="error" variant="panel" digest={error.digest} onRetry={reset} homeHref="/staff" />;
}
