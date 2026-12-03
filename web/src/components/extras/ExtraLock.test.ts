import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createI18n } from "@/lib/i18n";
import { CATALOGUES } from "@/lib/i18n/messages";
import type { Catalogue, Entitlements, Extra } from "@/lib/extras/api";

const lang = { current: "en" as "en" | "ar" };
vi.mock("@/lib/i18n/client", () => ({ useI18n: () => createI18n(lang.current, "latn", CATALOGUES[lang.current]) }));
vi.mock("next/link", () => ({ default: ({ href, children, className }: { href: string; children: unknown; className?: string }) => createElement("a", { href, className }, children as string) }));

const { LimitCounter, LockedAdd, PlanBanner, TrialNote } = await import("./ExtraLock");

const ex = (code: string, kind: Extra["kind"], price: number, name: string, ar: string): Extra => ({
  code, name_en: name, name_ar: ar, description_en: "", description_ar: "", kind, price_minor: price, currency: "QAR", interval: "year", limit_value: null, limit_unit: "", applies_to: "personal", active: true, sort_order: 0,
});
const pack = ex("products_pack", "limit_pack", 4000, "More products", "مزيد من المنتجات");
const cat: Catalogue = { base: ex("card", "base", 4900, "Card", "البطاقة"), extras: [ex("video", "section", 3000, "Video", "فيديو"), ex("products", "section", 6000, "Products", "المنتجات"), pack] };
const ent = (used: number, withPack = true): Entitlements => ({
  card_id: "c", mode: "purchase", paid: true, live: true, unlimited: false,
  extras: { video: false, products: true, booking: false, gallery: false, event: false, team: false, page_styles: false, analytics: false, no_footer: false, domain: false },
  limits: { products: { limit: 5, used, remaining: Math.max(0, 5 - used), pack: withPack ? pack : null } }, paid_until: null,
});
const text = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replace(/ /g, " ").replace(/[⁦-⁩‎‏]/g, "");

describe("the counter of a limit", () => {
  it("reads 3 of 5 products without a buy button", () => {
    const html = text(createElement(LimitCounter, { unit: "products", ent: ent(3), cat, onBuy: () => undefined }));
    expect(html).toContain("3 of 5 products");
    expect(html).toContain('data-full="false"');
    expect(html).not.toContain("<button");
  });
  it("offers the pack with its price when the card is full", () => {
    const html = text(createElement(LimitCounter, { unit: "products", ent: ent(5), cat, onBuy: () => undefined }));
    expect(html).toContain("5 of 5 products");
    expect(html).toContain("Buy &quot;More products&quot; to add more.");
    expect(html).toContain("Buy for QAR 40");
  });
  it("says so when there is no pack to buy", () => {
    const html = text(createElement(LimitCounter, { unit: "products", ent: ent(5, false), cat, onBuy: () => undefined }));
    expect(html).toContain("That is the most a card can hold.");
    expect(html).not.toContain("<button");
  });
  it("shows nothing for a card with everything included", () => {
    expect(text(createElement(LimitCounter, { unit: "products", ent: { ...ent(5), unlimited: true }, cat, onBuy: () => undefined }))).toBe("");
  });
  it("speaks Arabic", () => {
    lang.current = "ar";
    const html = text(createElement(LimitCounter, { unit: "products", ent: ent(5), cat, onBuy: () => undefined }));
    lang.current = "en";
    expect(html).toContain("5 من 5 منتجات");
    expect(html).toContain("مزيد من المنتجات");
  });
});

describe("a locked section", () => {
  it("names the extra it needs and its price", () => {
    const html = text(createElement(LockedAdd, { kind: "video", cat, ent: ent(0), onBuy: () => undefined }));
    expect(html).toContain('data-locked-section="video"');
    expect(html).toContain("Needs the extra &quot;Video&quot;");
    expect(html).toContain("Add it for QAR 30 per year");
  });
  it("tells a free trial to choose a paid card", () => {
    const html = text(createElement(LockedAdd, { kind: "video", cat, ent: { ...ent(0), mode: "trial", paid: false }, onBuy: () => undefined }));
    expect(html).toContain("Choose a paid card to add extras");
  });
  it("shows the free trial note with its button", () => {
    const html = text(createElement(TrialNote, { onOpen: () => undefined }));
    expect(html).toContain("Extras are locked on this card");
    expect(html).toContain("Choose a paid card");
  });
});

describe("the company banner", () => {
  it("asks for a plan and links to Billing, in both languages", () => {
    const en = text(createElement(PlanBanner));
    expect(en).toContain("Choose a plan to create cards and set up your brand.");
    expect(en).toContain('href="/app/billing"');
    lang.current = "ar";
    const ar = text(createElement(PlanBanner));
    lang.current = "en";
    expect(ar).toContain("اختر خطة لإنشاء البطاقات وإعداد علامتك التجارية.");
    expect(ar).toContain('href="/app/billing"');
  });
});
