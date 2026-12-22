import { BoothKit } from "@/components/events/BoothKit";

export default async function EventBoothPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BoothKit id={id} />;
}
