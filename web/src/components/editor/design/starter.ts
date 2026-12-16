// Pure helpers of the "start from this design's sample content" panel: which parts a kit holds, the owner's choice of parts, the request,
// and the sentences for what was added and what was left out. No React here so every rule can be tested on its own.
import { tk, type MessageKey } from "@/lib/i18n";
import { STARTER_PARTS, type StarterKit, type StarterKitSummary, type StarterPart, type StarterResult, type StarterSkipReason } from "@/lib/starter/api";

/** The label of a part in the checkbox list (the three listed parts show how many they hold). */
export const PART_LABEL: Record<StarterPart, MessageKey> = {
  cover: tk("editor.starterPartCover"),
  photo: tk("editor.starterPartPhoto"),
  text: tk("editor.starterPartText"),
  links: tk("editor.starterPartLinks"),
  products: tk("editor.starterPartProducts"),
  gallery: tk("editor.starterPartGallery"),
};

/** The same part as a noun inside a sentence. */
export const PART_NOUN: Record<StarterPart, MessageKey> = {
  cover: tk("editor.starterNounCover"),
  photo: tk("editor.starterNounPhoto"),
  text: tk("editor.starterNounText"),
  links: tk("editor.starterNounLinks"),
  products: tk("editor.starterNounProducts"),
  gallery: tk("editor.starterNounGallery"),
};

const SKIP_TEXT: Record<string, MessageKey> = {
  extra_required: tk("editor.starterSkipExtra"),
  limit: tk("editor.starterSkipLimit"),
  locked: tk("editor.starterSkipLocked"),
};

/** The sentence for a part that was left out; a reason this app does not know still gets a plain sentence. */
export const skipText = (reason: StarterSkipReason): MessageKey => SKIP_TEXT[reason] ?? tk("editor.starterSkipOther");

/** True when the part is left out because the card needs an extra (the sentence then links to the plans). */
export const needsPlan = (reason: StarterSkipReason) => reason === "extra_required";

/** How many of each countable part a kit holds, from the list line or from the full preview. */
export function counts(kit: StarterKit | StarterKitSummary): { links: number; products: number; gallery: number } {
  if ("has" in kit) return { links: kit.has.links, products: kit.has.products, gallery: kit.has.gallery };
  return { links: kit.links.length, products: kit.products.length, gallery: kit.gallery_urls.length };
}

/** The parts a kit really holds (the text is always there), in the fixed order of the list. */
export function availableParts(kit: StarterKit | StarterKitSummary): StarterPart[] {
  const n = counts(kit);
  const hasCover = "has" in kit ? kit.has.cover : !!kit.cover_url;
  const hasPhoto = "has" in kit ? kit.has.photo : !!kit.photo_url;
  return STARTER_PARTS.filter((p) => (p === "cover" ? hasCover : p === "photo" ? hasPhoto : p === "text" ? true : n[p] > 0));
}

/** The parts in the fixed order, without repeats and without any the kit does not hold. */
export function normaliseParts(parts: readonly StarterPart[], available: readonly StarterPart[]): StarterPart[] {
  return STARTER_PARTS.filter((p) => parts.includes(p) && available.includes(p));
}

/** Switch one part on or off. */
export function togglePart(selected: readonly StarterPart[], part: StarterPart, available: readonly StarterPart[]): StarterPart[] {
  return normaliseParts(selected.includes(part) ? selected.filter((p) => p !== part) : [...selected, part], available);
}

/** What the request holds, or null when nothing is chosen (the button stays off). */
export function buildRequest(top: number, selected: readonly StarterPart[], available: readonly StarterPart[]): { top: number; parts: StarterPart[] } | null {
  const parts = normaliseParts(selected, available);
  return parts.length ? { top, parts } : null;
}

/** The parts that were added, in list order, with the count where there is one. */
export function addedParts(result: Pick<StarterResult, "applied">): { part: StarterPart; n: number | null }[] {
  const a = result.applied;
  const out: { part: StarterPart; n: number | null }[] = [];
  for (const p of STARTER_PARTS) {
    const v = a[p];
    if (p === "links" || p === "products" || p === "gallery") {
      if (typeof v === "number" && v > 0) out.push({ part: p, n: v });
    } else if (v) out.push({ part: p, n: null });
  }
  return out;
}

/** The parts that were left out, with why. */
export function leftOut(result: Pick<StarterResult, "skipped">): { part: StarterPart; reason: StarterSkipReason }[] {
  return STARTER_PARTS.flatMap((p) => (result.skipped?.[p] ? [{ part: p, reason: result.skipped[p] as StarterSkipReason }] : []));
}
