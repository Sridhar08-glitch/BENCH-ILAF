// The setup checklist of a home business owner on Home. Pure rules, so what counts as "done" is tested without a screen.
import type { CardItem } from "@/lib/types";

export type StoreStepId = "product" | "whatsapp" | "instagram" | "share";

/** A button counts when it is switched on and has something typed in it. */
const hasButton = (items: readonly Pick<CardItem, "kind" | "value" | "on">[] | undefined, kind: CardItem["kind"]): boolean =>
  (items ?? []).some((i) => i.kind === kind && i.on && i.value.trim() !== "");

/** Which steps are done. The Instagram step also counts when the card shows Instagram posts. Sharing has nothing on the server to read, so it is never marked done: it stays a link. */
export function storeStepsDone(input: { productCount: number; items: readonly Pick<CardItem, "kind" | "value" | "on">[] | undefined; instagramPosts?: number }): Record<StoreStepId, boolean> {
  return {
    product: input.productCount >= 1,
    whatsapp: hasButton(input.items, "WhatsApp"),
    instagram: hasButton(input.items, "Instagram") || (input.instagramPosts ?? 0) > 0,
    share: false,
  };
}
