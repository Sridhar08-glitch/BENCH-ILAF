// Which company design the editor's live preview draws: the one the draft names (design.pack = "slug/key"), found in the pack list
// or, before the list has arrived, in the card's own `pack` info. null means the normal design is drawn.
import { isPackUrl } from "./bridge";
import type { CardPackInfo, CompanyPack, PackColors } from "@/lib/types";

export interface PackLook {
  slug: string;
  key: string;
  url: string;
  name: string;
  name_ar: string;
  logo_url: string;
  colors: PackColors;
}

export function packPreviewFor(ref: string | null | undefined, packs: CompanyPack[] | undefined, cardPack: CardPackInfo | null | undefined): PackLook | null {
  if (!ref || typeof ref !== "string") return null;
  const [slug, key] = ref.split("/");
  if (!slug || !key) return null;
  const pack = packs?.find((p) => p.slug === slug);
  const design = pack?.designs.find((d) => d.key === key);
  if (pack && design && isPackUrl(design.url)) return { slug, key, url: design.url, name: pack.name, name_ar: pack.name_ar, logo_url: pack.logo_url, colors: pack.colors };
  if (cardPack && cardPack.slug === slug && cardPack.key === key && isPackUrl(cardPack.url)) {
    return { slug, key, url: cardPack.url, name: cardPack.name, name_ar: cardPack.name_ar, logo_url: cardPack.logo_url, colors: cardPack.colors };
  }
  return null;
}

/** The flip and "play opening" buttons only apply to a normal card design. */
export const previewHasFlip = (look: PackLook | null): boolean => look === null;
