import { EventReportView } from "@/components/events/EventReportView";

export default async function EventReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EventReportView id={id} />;
}
