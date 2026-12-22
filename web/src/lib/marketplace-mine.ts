// What is still missing before a shop can be listed in the marketplace: the checklist the API sends, as the texts to show.
export interface ListingChecklist {
  published_card: boolean;
  three_products: boolean;
  shop_open: boolean;
  plan_store: boolean;
  products: number;
}

export type MissingStep = "checkPublished" | "checkProducts" | "checkOpen" | "checkPlan";

/** The steps that are not done yet, in the order the owner should do them. */
export function missingSteps(c: ListingChecklist): MissingStep[] {
  const out: MissingStep[] = [];
  if (!c.plan_store) out.push("checkPlan");
  if (!c.published_card) out.push("checkPublished");
  if (!c.three_products) out.push("checkProducts");
  if (!c.shop_open) out.push("checkOpen");
  return out;
}
