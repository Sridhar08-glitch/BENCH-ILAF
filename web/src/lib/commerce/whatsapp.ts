// The "send my order on WhatsApp" link: the owner's WhatsApp address with the order written out as the message text.
// Only the link is built here; the order itself is already saved on the server, so the message is a courtesy for the seller.
import type { CartLine } from "./cart";

/** One line of the message: "2 x Kunafa box (Large) - 170". */
export function orderLineText(line: Pick<CartLine, "title" | "qty" | "minor" | "options">, money: (minor: number) => string): string {
  const options = line.options && Object.keys(line.options).length > 0 ? ` (${Object.values(line.options).join(", ")})` : "";
  return `${line.qty} x ${line.title}${options} - ${money(line.minor * line.qty)}`;
}

/** The seller's WhatsApp link with `text` added, or null when it is not a WhatsApp link that can carry a message. */
export function whatsappLink(base: string | null | undefined, text: string): string | null {
  if (!base) return null;
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.hostname !== "wa.me" && url.hostname !== "api.whatsapp.com") return null;
  url.searchParams.set("text", text);
  return url.toString();
}
