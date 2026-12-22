import { LiveHost } from "@/components/events/LiveHost";

export default async function EventLivePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LiveHost id={id} />;
}
