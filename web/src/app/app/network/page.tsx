import { Suspense } from "react";
import { NetworkView } from "@/components/network/NetworkView";

export default function NetworkPage() {
  return (
    <Suspense fallback={null}>
      <NetworkView />
    </Suspense>
  );
}
