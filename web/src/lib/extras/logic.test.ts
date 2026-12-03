import { describe, expect, it } from "vitest";
import { createI18n } from "@/lib/i18n";
import { apiErrorText } from "@/lib/i18n/api-error";
import { CATALOGUES } from "@/lib/i18n/messages";
import type { Catalogue, Entitlements, Extra, Purchase } from "./api";
import {
  addable, atLimit, buyExtras, counterOf, extraErrorInfo, extraName, featureLocked, isPaid, isTrial, order, packBlocked, parentCode, sectionLocked, toggleExtra, totals,
} from "./logic";

const ex = (code: string, kind: Extra["kind"], price: number, extra: Partial<Extra> = {}): Extra => ({
  code, name_en: code.toUpperCase(), name_ar: `ar-${code}`, description_en: "", description_ar: "", kind, price_minor: price, currency: "QAR", interval: "year",
  limit_value: null, limit_unit: "", applies_to: "personal", active: true, sort_order: 0, ...extra,
});
const base = ex("card", "base", 4900, { limit_value: 12, limit_unit: "buttons" });
const all = [
  ex("video", "section", 3000, { limit_value: 1, limit_unit: "videos" }), ex("video_pack", "limit_pack", 2000, { limit_value: 4, limit_unit: "videos" }),
  ex("products", "section", 6000, { limit_value: 5, limit_unit: "products" }), ex("products_pack", "limit_pack", 4000, { limit_value: 20, limit_unit: "products" }),
  ex("booking", "section", 4000), ex("analytics", "feature", 3000),
];
const cat: Catalogue = { base, extras: all };

describe("the pay screen", () => {
  it("ticks the section when a pack is ticked and drops the packs when the section is unticked", () => {
    let s = toggleExtra([], "products_pack", all);
    expect(s).toEqual(["products", "products_pack"]);
    s = toggleExtra(s, "products", all);
    expect(s).toEqual([]);
  });
  it("keeps the catalogue order and ignores unknown codes", () => {
    expect(toggleExtra(["booking"], "video", all)).toEqual(["video", "booking"]);
    expect(toggleExtra(["booking"], "nope", all)).toEqual(["booking"]);
    expect(order(["analytics", "video", "x"], all)).toEqual(["video", "analytics"]);
  });
  it("knows the section a pack builds on", () => {
    expect(parentCode(all[3], all)).toBe("products");
    expect(parentCode(all[2], all)).toBeNull();
    expect(packBlocked(all[3], [], [], all)).toBe(true);
    expect(packBlocked(all[3], ["products"], [], all)).toBe(false);
    expect(packBlocked(all[3], [], ["products"], all)).toBe(false);
  });
  it("adds up the base card and the ticked extras", () => {
    expect(totals(base, [], all)).toEqual({ total: 4900, recurring: 4900 });
    expect(totals(base, ["products", "products_pack", "video"], all)).toEqual({ total: 4900 + 6000 + 4000 + 3000, recurring: 17900 });
    expect(totals(base, ["products"], all, false)).toEqual({ total: 6000, recurring: 6000 });
    expect(totals(null, ["ghost"], all)).toEqual({ total: 0, recurring: 0 });
  });
  it("does not count a one-time extra as recurring", () => {
    const once = [ex("setup", "feature", 1000, { interval: "one_time" })];
    expect(totals(base, ["setup"], once)).toEqual({ total: 5900, recurring: 4900 });
  });
  it("sends only the codes", () => {
    expect(buyExtras(["video", "products"])).toEqual([{ code: "video" }, { code: "products" }]);
  });
});

const ent = (over: Partial<Entitlements> = {}): Entitlements => ({
  card_id: "c1", mode: "purchase", paid: true, live: true, unlimited: false,
  extras: { video: false, products: true, booking: false, gallery: false, event: false, team: false, page_styles: false, analytics: false, no_footer: false, domain: false },
  limits: { products: { limit: 5, used: 3, remaining: 2, pack: ex("products_pack", "limit_pack", 4000) }, photos: { limit: 12, used: 12, remaining: 0, pack: null } },
  paid_until: null, ...over,
});

describe("locks and counters", () => {
  it("locks a section whose extra the card lacks", () => {
    expect(sectionLocked("video", ent())).toBe(true);
    expect(sectionLocked("products", ent())).toBe(false);
    expect(sectionLocked("hours", ent())).toBe(false);
    expect(featureLocked("analytics", ent())).toBe(true);
  });
  it("never locks when nothing is known or the card has everything included", () => {
    expect(sectionLocked("video", null)).toBe(false);
    expect(sectionLocked("video", undefined)).toBe(false);
    expect(sectionLocked("video", ent({ unlimited: true, mode: "company" }))).toBe(false);
    expect(counterOf(ent({ unlimited: true }), "products")).toBeNull();
  });
  it("counts 3 of 5 and knows a full counter", () => {
    const row = counterOf(ent(), "products");
    expect(row).toMatchObject({ used: 3, limit: 5 });
    expect(atLimit(row)).toBe(false);
    expect(atLimit(counterOf(ent(), "photos"))).toBe(true);
    expect(counterOf(ent(), "videos")).toBeNull();
  });
  it("tells a free trial from a paid card", () => {
    expect(isTrial(ent({ mode: "trial", paid: false }))).toBe(true);
    expect(isTrial(ent({ mode: "none" }))).toBe(true);
    expect(isTrial(ent())).toBe(false);
    expect(isTrial(null)).toBe(false);
  });
});

const purchase = (extras: Purchase["extras"], status: Purchase["status"] = "active"): Purchase => ({
  id: "p", workspace_id: "w", card_id: "c1", card_name: "Card", status, live: true, started_at: null, paid_until: "2027-01-01T00:00:00Z", grace_ends_at: null, renews_at: null,
  auto_renew: false, cancel_at_period_end: false, payment_failed: false, currency: "QAR", interval: "year", base: { code: "card", name_en: "Card", name_ar: "", price_minor: 4900 },
  extras, total_minor: 4900, next_renewal_total_minor: 4900, price_will_change: false, credit_minor: 0, invoices: [],
});
const owned = (code: string, over: Partial<Purchase["extras"][number]> = {}): Purchase["extras"][number] => ({
  code, name_en: code, name_ar: "", kind: "section", quantity: 1, unit_price_minor: 0, total_minor: 0, currency: "QAR", limit_value: null, limit_unit: "", complimentary: false, started_at: null, ends_at: null, live: true, pending: false, ...over,
});

describe("Manage extras", () => {
  it("offers only what the card does not have, and a pack only with its section", () => {
    expect(addable(cat, purchase([])).map((e) => e.code)).toEqual(["video", "products", "booking", "analytics"]);
    expect(addable(cat, purchase([owned("products")])).map((e) => e.code)).toEqual(["video", "products_pack", "booking", "analytics"]);
  });
  it("does not offer an extra that is off sale", () => {
    expect(addable({ base, extras: [ex("video", "section", 1, { active: false })] }, purchase([])).length).toBe(0);
  });
  it("counts a card as paid when active, or lapsed but still in its grace days", () => {
    expect(isPaid(purchase([]))).toBe(true);
    expect(isPaid(purchase([], "pending"))).toBe(false);
    expect(isPaid(null)).toBe(false);
  });
  it("names an extra in the screen's language", () => {
    expect(extraName({ name_en: "Video", name_ar: "فيديو" }, "ar")).toBe("فيديو");
    expect(extraName({ name_en: "Video", name_ar: " " }, "ar")).toBe("Video");
    expect(extraName({ name_en: "Video", name_ar: "فيديو" }, "en")).toBe("Video");
  });
});

describe("the three extra errors", () => {
  const err = (code: string, data: Record<string, unknown> = {}, status = 402) => Object.assign(new Error("English server text"), { code, status, fields: {}, data });
  it("says which extra to buy", () => {
    expect(extraErrorInfo(err("extra_required", { extra: "products" }))).toEqual({ kind: "extra_required", extra: "products" });
    expect(extraErrorInfo(err("extra_limit", { pack: { code: "products_pack" } }, 403))).toEqual({ kind: "extra_limit", extra: "products_pack" });
    expect(extraErrorInfo(err("extra_limit", { pack: null }, 403))).toEqual({ kind: "extra_limit", extra: null });
    expect(extraErrorInfo(err("subscription_required"))).toEqual({ kind: "subscription_required", extra: null });
    expect(extraErrorInfo(err("validation_error"))).toBeNull();
    expect(extraErrorInfo(null)).toBeNull();
  });
  it("writes the sentence in English from the data the API sent", () => {
    const t = createI18n("en", "latn", CATALOGUES.en).t;
    expect(apiErrorText(err("extra_limit", { unit: "products", limit: 5, used: 5, pack: { name_en: "More products", name_ar: "مزيد" } }, 403), t, undefined, "en"))
      .toBe('Card has 5 of 5 products. Buy "More products" to add more.');
    expect(apiErrorText(err("extra_limit", { unit: "photos", limit: 12, used: 12, pack: null }, 403), t, undefined, "en")).toBe("Card has 12 of 12 photos. That is the most a card can hold.");
    expect(apiErrorText(err("extra_required", { extra: "video", name_en: "Video", name_ar: "فيديو" }), t, undefined, "en")).toBe('This card needs the extra "Video". Add it from Manage extras.');
  });
  it("writes the same sentences in Arabic, never the English server text", () => {
    const t = createI18n("ar", "latn", CATALOGUES.ar).t;
    const limit = apiErrorText(err("extra_limit", { unit: "products", limit: 5, used: 5, pack: { name_en: "More products", name_ar: "مزيد من المنتجات" } }, 403), t, undefined, "ar");
    expect(limit).toContain("مزيد من المنتجات");
    expect(limit).toContain("منتجات");
    expect(limit).not.toContain("English");
    expect(apiErrorText(err("extra_required", { extra: "video", name_en: "Video", name_ar: "فيديو" }), t, undefined, "ar")).toContain("فيديو");
  });
  it("falls back to the plain sentence of the code when the API sent no data", () => {
    const t = createI18n("en", "latn", CATALOGUES.en).t;
    expect(apiErrorText(err("extra_required"), t, undefined, "en")).toBe("This card needs an extra to use this. Add it from Manage extras.");
    expect(apiErrorText(err("extra_limit"), t, undefined, "en")).toBe("This card has reached the limit of its extra. Buy a pack to add more.");
    expect(apiErrorText(err("subscription_required", {}), createI18n("ar", "latn", CATALOGUES.ar).t, undefined, "ar")).toBe("اختر خطة لإنشاء البطاقات وإعداد علامتك التجارية.");
  });
});
