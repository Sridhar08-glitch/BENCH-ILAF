"use client";

import { BenchError, useDevLog } from "@/components/brand/BenchError";

export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useDevLog(error);
  return <BenchError kind="error" variant="screen" digest={error.digest} onRetry={reset} />;
}
