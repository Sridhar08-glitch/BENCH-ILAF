import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventPublic } from "./EventPublic";
import { fetchPublicAgenda, fetchPublicEvent } from "@/lib/events/api";
import { getI18n } from "@/lib/i18n/server";

// The public page of an event: server rendered from the public API, no sign-in. A private, unknown or finished event is a 404.
type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ card?: string | string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const { t } = await getI18n();
  const event = await fetchPublicEvent(id).catch(() => null);
  if (!event) return { title: t("network.evpNotFound"), robots: { index: false, follow: false } };
  return { title: event.title, description: event.description.slice(0, 200) || undefined, robots: { index: false, follow: false } };
}

export default async function EventPage({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  const [event, agenda] = await Promise.all([fetchPublicEvent(id), fetchPublicAgenda(id)]);
  if (!event) notFound();
  const card = Array.isArray(sp.card) ? sp.card[0] : sp.card;
  return <EventPublic event={event} sessions={agenda?.results ?? []} card={typeof card === "string" && /^[a-z0-9-]{2,40}$/i.test(card) ? card : undefined} />;
}
