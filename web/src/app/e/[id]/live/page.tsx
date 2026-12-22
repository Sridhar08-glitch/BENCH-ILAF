import type { Metadata } from "next";
import { Live } from "./Live";

// The live page of an event: polls and questions for people who hold a check-in code. Nothing is rendered on the server.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function LivePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Live id={id} />;
}
