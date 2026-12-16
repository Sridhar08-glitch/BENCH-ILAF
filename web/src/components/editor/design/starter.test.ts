import { describe, expect, it } from "vitest";
import { STARTER_PARTS, starterAssetUrl, type StarterKit, type StarterKitSummary } from "@/lib/starter/api";
import { addedParts, availableParts, buildRequest, counts, leftOut, needsPlan, normaliseParts, skipText, togglePart } from "./starter";
import { en } from "@/lib/i18n/messages";
import { CATALOGUES } from "@/lib/i18n/messages";

const summary: StarterKitSummary = { top: 338, name: "Mateo Reyes", title: "Guitar teacher", has: { cover: true, photo: false, links: 5, products: 0, gallery: 2 } };
const kit: StarterKit = {
  top: 338, name: "Mateo Reyes", title: "Guitar teacher", company: "Reyes Guitar School", address: "Madrid", bio: "Lessons for all levels.",
  cover_url: "/api/v1/public/starter/acoustic-guitar-2.jpg", photo_url: null,
  links: [{ kind: "WhatsApp", value: "+34 600 000 000" }, { kind: "Email", value: "mateo@example.com" }],
  products: [{ title: "Free first lesson", description: "30 minutes", price: 0, currency: "USD", image_url: null }],
  gallery_urls: [],
};

describe("what a kit holds", () => {
  it("counts the links, products and gallery photos of a list line and of a preview", () => {
    expect(counts(summary)).toEqual({ links: 5, products: 0, gallery: 2 });
    expect(counts(kit)).toEqual({ links: 2, products: 1, gallery: 0 });
  });
  it("offers only the parts that exist, in the fixed order, and always the text", () => {
    expect(availableParts(summary)).toEqual(["cover", "text", "links", "gallery"]);
    expect(availableParts(kit)).toEqual(["cover", "text", "links", "products"]);
  });
});

describe("the choice of parts", () => {
  const avail = availableParts(kit);
  it("drops parts the kit does not hold and keeps the order", () => {
    expect(normaliseParts(["products", "photo", "cover", "cover"], avail)).toEqual(["cover", "products"]);
  });
  it("switches a part off and on again", () => {
    const off = togglePart(avail, "links", avail);
    expect(off).toEqual(["cover", "text", "products"]);
    expect(togglePart(off, "links", avail)).toEqual(["cover", "text", "links", "products"]);
    expect(togglePart(off, "gallery", avail)).toEqual(off);
  });
});

describe("the request", () => {
  const avail = availableParts(kit);
  it("sends the chosen parts with the style number", () => {
    expect(buildRequest(338, ["products", "cover"], avail)).toEqual({ top: 338, parts: ["cover", "products"] });
  });
  it("sends nothing when no part is chosen", () => {
    expect(buildRequest(338, [], avail)).toBeNull();
    expect(buildRequest(338, ["photo"], avail)).toBeNull();
  });
});

describe("the answer", () => {
  it("lists what was added with counts and leaves out zero and false", () => {
    expect(addedParts({ applied: { cover: true, photo: false, text: true, links: 6, products: 0, gallery: 3 } })).toEqual([
      { part: "cover", n: null }, { part: "text", n: null }, { part: "links", n: 6 }, { part: "gallery", n: 3 },
    ]);
    expect(addedParts({ applied: {} })).toEqual([]);
  });
  it("lists what was left out with the reason, in order", () => {
    expect(leftOut({ skipped: { products: "extra_required", links: "limit" } })).toEqual([{ part: "links", reason: "limit" }, { part: "products", reason: "extra_required" }]);
    expect(leftOut({ skipped: {} })).toEqual([]);
  });
  it("has a sentence for every reason, and a plain one for a reason it does not know", () => {
    expect(skipText("extra_required")).toBe("editor.starterSkipExtra");
    expect(skipText("limit")).toBe("editor.starterSkipLimit");
    expect(skipText("locked")).toBe("editor.starterSkipLocked");
    expect(skipText("something_new")).toBe("editor.starterSkipOther");
    expect(needsPlan("extra_required")).toBe(true);
    expect(needsPlan("limit")).toBe(false);
  });
});

describe("sample photo addresses", () => {
  it("keeps absolute addresses and puts paths below the API root", () => {
    expect(starterAssetUrl(null)).toBeNull();
    expect(starterAssetUrl("https://cdn.test/a.jpg")).toBe("https://cdn.test/a.jpg");
    expect(starterAssetUrl("/api/v1/public/starter/i4.jpg")).toBe("http://localhost:8100/api/v1/public/starter/i4.jpg");
    expect(starterAssetUrl("public/starter/i4.jpg")).toBe("http://localhost:8100/api/v1/public/starter/i4.jpg");
  });
});

describe("the texts", () => {
  it("every part has a label and a noun in English and Arabic", () => {
    for (const lang of ["en", "ar"] as const) {
      for (const p of STARTER_PARTS) {
        expect(CATALOGUES[lang][`editor.starterPart${p[0].toUpperCase()}${p.slice(1)}` as keyof typeof en], `${lang} label ${p}`).toBeTruthy();
        expect(CATALOGUES[lang][`editor.starterNoun${p[0].toUpperCase()}${p.slice(1)}` as keyof typeof en], `${lang} noun ${p}`).toBeTruthy();
      }
    }
  });
});
