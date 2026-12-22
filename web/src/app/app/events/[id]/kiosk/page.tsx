import { Kiosk } from "@/components/events/Kiosk";

export default async function EventKioskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Kiosk id={id} />;
}
