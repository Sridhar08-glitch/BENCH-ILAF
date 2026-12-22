import type { Metadata } from "next";
import { People } from "./People";

// The attendee directory of an event: only for people who hold a check-in code of that event. Nothing is rendered on the server.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function PeoplePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <People id={id} />;
}
