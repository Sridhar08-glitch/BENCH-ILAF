import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createI18n } from "@/lib/i18n";
import { CATALOGUES } from "@/lib/i18n/messages";
import type { StarterKit, StarterKitSummary, StarterPart, StarterResult } from "@/lib/starter/api";

const lang = { current: "en" as "en" | "ar" };
vi.mock("@/lib/i18n/client", () => ({ useI18n: () => createI18n(lang.current, "latn", CATALOGUES[lang.current]) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: unknown }) => createElement("a", { href }, children as string) }));

const { StarterView } = await import("./StarterPanel");
type Props = Parameters<typeof StarterView>[0];

const summary: StarterKitSummary = { top: 338, name: "Mateo Reyes", title: "Guitar teacher", has: { cover: true, photo: true, links: 5, products: 3, gallery: 0 } };
const kit: StarterKit = {
  top: 338, name: "Mateo Reyes", title: "Guitar teacher", company: "Reyes Guitar School", address: "Madrid", bio: "Lessons.",
  cover_url: "https://cdn.test/c.jpg", photo_url: "https://cdn.test/p.jpg",
  links: Array.from({ length: 5 }, (_, i) => ({ kind: "Email", value: `a${i}@example.com` })),
  products: [1, 2, 3].map((i) => ({ title: `Lesson ${i}`, description: "", price: 10, currency: "USD", image_url: `https://cdn.test/${i}.jpg` })),
  gallery_urls: [],
};
const available: StarterPart[] = ["cover", "photo", "text", "links", "products"];
const noop = () => undefined;
const view = (over: Partial<Props> = {}) =>
  renderToStaticMarkup(createElement(StarterView, {
    summary, kit, available, selected: available, stage: "pick", busy: false, error: null, result: null,
    onToggle: noop, onUse: noop, onConfirm: noop, onBack: noop, onAgain: noop, ...over,
  }));

describe("the sample content panel", () => {
  it("lists one checked box per part the kit holds, with counts and the sample's name", () => {
    const html = view();
    expect(html).toContain("Start from this design&#x27;s sample content");
    expect((html.match(/type="checkbox"/g) ?? []).length).toBe(5);
    expect(html).toContain("Link buttons (5)");
    expect(html).toContain("Products (3)");
    expect(html).not.toContain("Gallery photos");
    expect(html).toContain("Mateo Reyes, Guitar teacher");
    expect(html).toContain('src="https://cdn.test/c.jpg"');
    expect(html).toContain("Use sample content");
    expect(html).not.toContain("Replace and apply");
  });

  it("switches the button off and says why when no part is chosen", () => {
    const html = view({ selected: [] });
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Use sample content/);
    expect(html).toContain("Choose at least one part.");
  });

  it("asks for the replacement on the page itself, naming only the chosen parts", () => {
    const html = view({ stage: "confirm", selected: ["cover", "links"] });
    expect(html).toContain("This replaces your current cover photo and link buttons with the sample.");
    expect(html).toContain("Replace and apply");
    expect(html).toContain("Not now");
    expect(html).not.toContain("Use sample content");
    expect(html).toContain("<fieldset");
    expect(html).toMatch(/<fieldset[^>]*disabled=""/);
  });

  it("shows a problem sentence from the API above the choices", () => {
    expect(view({ error: "Could not apply the sample content." })).toContain('role="alert">Could not apply the sample content.');
  });

  it("tells what was added and what was left out, with the plans link for a missing extra", () => {
    const result: StarterResult = {
      applied: { cover: true, text: true, links: 4, products: 0 },
      skipped: { products: "extra_required", links: "limit" },
      card: {} as StarterResult["card"],
    };
    const html = view({ stage: "done", result });
    expect(html).toContain("Sample content added");
    expect(html).toContain("Added: cover photo, name, title, company and bio, and link buttons.");
    expect(html).toContain("Link buttons: you reached the limit for this card.");
    expect(html).toContain("Products: your card needs the matching extra.");
    expect(html).toContain('<a href="/app/billing">See plans</a>');
    expect((html.match(/See plans/g) ?? []).length).toBe(1);
    expect(html).toContain("Choose again");
  });

  it("speaks Arabic and keeps the counts", () => {
    lang.current = "ar";
    const html = view();
    lang.current = "en";
    expect(html).toContain("ابدأ من المحتوى التجريبي لهذا التصميم");
    expect(html).toContain("أزرار الروابط (5)");
    expect(html).toContain("استخدام المحتوى التجريبي");
  });
});
