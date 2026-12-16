import { redirect } from "next/navigation";
import { legacyFieldsHref } from "@/lib/brand/center";

// The field rules and approvals moved into the Brand center (Rules tab). ?tab=approvals from the waiting-changes e-mail is kept.
export default async function FieldsPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab } = await searchParams;
  redirect(legacyFieldsHref(Array.isArray(tab) ? tab[0] : tab));
}