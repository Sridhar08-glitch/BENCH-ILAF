import { BenchLoading } from "@/components/brand/BenchLoading";

// Inside the app frame: the sidebar stays and the main area shows the dots while the page loads.
export default function Loading() {
  return <BenchLoading variant="panel" />;
}
