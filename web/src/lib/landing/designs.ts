// The card designs shown on the public home page, each with the sample person it is drawn with.
// The list (designs.json) and the pictures (public/landing, built by scripts/build-landing-assets.mjs) come from the real design engine.
import raw from "./designs.json";

export type DesignGroup = "business" | "creative" | "health" | "events" | "objects" | "gulf" | "digital" | "editorial" | "unique";

export interface LandingDesign {
  /** The design's number in the engine; it names the picture files. */
  top: number;
  /** The design's own name (a proper name, the same in every language). */
  style: string;
  group: DesignGroup;
  /** The sample person writes in Arabic on this card. */
  ar: boolean;
  name: string;
  role: string;
  company: string;
  city: string;
  /** Portrait number (public/landing/people/<photo>.jpg). */
  photo: number;
  tel: string;
  email: string;
  web: string;
  slug: string;
  /** Size of the full-length picture (cards/t<top>-full.webp). */
  fw: number;
  fh: number;
}

export const DESIGNS: readonly LandingDesign[] = raw as LandingDesign[];

export const DESIGN_GROUPS = ["business", "creative", "health", "events", "objects", "gulf", "digital", "editorial", "unique"] as const satisfies readonly DesignGroup[];

/** The picture of a design: `md` (640 px wide) for phones and the gallery, `sm` (320 px) for the moving rows. */
export const designImage = (top: number, size: "md" | "sm" = "md") => `/landing/cards/t${top}${size === "sm" ? "-sm" : ""}.webp`;
/** The whole card from top to bottom, for the phones that scroll through it. */
export const designFull = (top: number) => `/landing/cards/t${top}-full.webp`;
export const portraitImage = (photo: number) => `/landing/people/${photo}.jpg`;
export const SITE_IMAGE = "/landing/shop/site.jpg";

/** The picture sizes written into the img tags so the page does not jump while pictures load. */
export const IMG_MD = { width: 640, height: 1360 } as const;
export const IMG_SM = { width: 320, height: 680 } as const;

export const designByTop = (top: number): LandingDesign => DESIGNS.find((d) => d.top === top) ?? DESIGNS[0];

/** Sample people with an English name and a portrait of their own: the cast of the sharing scenes. */
export function sceneCast(): LandingDesign[] {
  const seen = new Set<number>();
  const out: LandingDesign[] = [];
  for (const d of DESIGNS) {
    if (!/^[A-Za-z]/.test(d.name) || seen.has(d.photo)) continue;
    seen.add(d.photo);
    out.push(d);
  }
  return out;
}

/** Designs used by the three phones of "Ways to start" (individual, business, home business). */
export const WAY_DESIGNS = [68, 78, 98] as const;

/** The address people see on a card. A sample host: the real host is set in the deployment. */
export const CARD_HOST = "bench.qa";
