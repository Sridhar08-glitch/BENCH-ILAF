import { describe, expect, it } from "vitest";
import {
  DEFAULT_OPTIONS, DIMENSIONS, badgeUrl, cardLink, cleanAccent, cleanLabel, emailSnippet, iframeSnippet, inkOn, labelFor, linkChoices, normaliseOptions, qrImageUrl,
  saveUrl, scriptSnippet, scriptUrl, type EmbedCardInfo, type EmbedOptions,
} from "./snippets";

const API = "https://api.example.com/api/v1/";
const card: EmbedCardInfo = { code: "abc123xyz0", name: 'Ann "Lee" <Boss>', title: "CEO", photoUrl: "https://api.example.com/media/p.jpg", publicUrl: "https://cards.firm.com/ann" };
const o = (p: Partial<EmbedOptions> = {}): EmbedOptions => ({ ...DEFAULT_OPTIONS, ...p });

describe("the options", () => {
  it("keep only allowed values", () => {
    expect(normaliseOptions({ kind: "x" as never, size: "xl" as never, accent: "red", theme: "pink" as never, shape: "oval" as never, lang: "fr" as never, item: "Fax" })).toEqual(DEFAULT_OPTIONS);
    expect(normaliseOptions({ kind: "link", item: "WhatsApp", accent: "#abcdef", label: "  Hi <b>  there " })).toMatchObject({ kind: "link", item: "WhatsApp", accent: "#ABCDEF", label: "Hi b there" });
  });
  it("clean the colour and the label", () => {
    expect([cleanAccent("1a2b3c"), cleanAccent("#fff"), cleanAccent(null)]).toEqual(["#1A2B3C", "#FF6B35", "#FF6B35"]);
    expect(cleanLabel("a".repeat(80))).toHaveLength(40);
    expect(cleanLabel("<script>x</script>")).not.toMatch(/[<>]/);
  });
  it("pick white or black text for the colour", () => {
    expect(inkOn("#111827")).toBe("#ffffff");
    expect(inkOn("#FDE68A")).toBe("#111111");
  });
  it("use the words of the badge language unless a label is typed", () => {
    expect(labelFor(o())).toBe("Save my contact");
    expect(labelFor(o({ lang: "ar" }))).toBe("احفظ جهة اتصالي");
    expect(labelFor(o({ kind: "link", item: "WhatsApp" }))).toBe("Chat on WhatsApp");
    expect(labelFor(o({ kind: "link", item: "Facebook" }))).toBe("Open link");
    expect(labelFor(o({ label: "Call me" }))).toBe("Call me");
  });
});

describe("the addresses", () => {
  it("point at the public embed routes of the API (no double slash)", () => {
    expect(badgeUrl(API, card.code, o())).toBe("https://api.example.com/api/v1/public/embed/abc123xyz0/badge?kind=save&size=m&accent=FF6B35");
    expect(badgeUrl(API, card.code, o({ kind: "link", item: "WhatsApp", theme: "dark", shape: "square", lang: "ar", label: "Hi there", accent: "#112233", size: "l" })))
      .toBe("https://api.example.com/api/v1/public/embed/abc123xyz0/badge?kind=link&size=l&accent=112233&theme=dark&shape=square&label=Hi%20there&lang=ar&item=WhatsApp");
    expect(qrImageUrl(API, card.code)).toBe("https://api.example.com/api/v1/public/embed/abc123xyz0/qr.png?size=300");
    expect(qrImageUrl(API, card.code, "svg", 512)).toBe("https://api.example.com/api/v1/public/embed/abc123xyz0/qr.svg?size=512");
    expect(saveUrl(API, card.code)).toBe("https://api.example.com/api/v1/public/embed/abc123xyz0/vcard");
    expect(scriptUrl(API)).toBe("https://api.example.com/api/v1/public/embed.js?v=1");
  });
  it("send visits from the badge to the card with the embed source", () => {
    expect(cardLink("https://cards.firm.com/ann")).toBe("https://cards.firm.com/ann?s=embed");
    expect(cardLink("https://x.test/c/a?b=1")).toBe("https://x.test/c/a?b=1&s=embed");
  });
  it("encode a code that is not a plain word", () => {
    expect(badgeUrl(API, "a/b c", o())).toContain("/embed/a%2Fb%20c/badge");
  });
});

describe("the iframe snippet", () => {
  it("is sandboxed, lazy, the size of the badge and escaped", () => {
    const html = iframeSnippet(API, card, o({ kind: "mini", size: "l" }));
    expect(html).toContain('width="400" height="128"');
    expect(html).toContain('sandbox="allow-popups allow-popups-to-escape-sandbox"');
    expect(html).not.toContain("allow-scripts");
    expect(html).toContain('loading="lazy"');
    expect(html).toContain("&quot;Lee&quot; &lt;Boss&gt;");
    expect(html).not.toContain("<Boss>");
  });
  it("has a size for every kind and size", () => {
    for (const kind of ["save", "qr", "mini", "link"] as const) for (const size of ["s", "m", "l"] as const) {
      const [w, h] = DIMENSIONS[kind][size];
      expect(iframeSnippet(API, card, o({ kind, size }))).toContain(`width="${w}" height="${h}"`);
    }
  });
  it("matches the sizes the server uses", () => {
    expect(DIMENSIONS.save.m).toEqual([200, 44]);
    expect(DIMENSIONS.qr.m).toEqual([180, 230]);
    expect(DIMENSIONS.mini.m).toEqual([320, 104]);
    expect(DIMENSIONS.link.m).toEqual([230, 44]);
  });
});

describe("the e-mail snippet", () => {
  it("is a QR picture inside a link to the card, with the PNG address and the name as alt text", () => {
    const html = emailSnippet(API, card, o({ kind: "qr" }));
    expect(html).toContain('<a href="https://cards.firm.com/ann?s=embed"');
    expect(html).toContain("/public/embed/abc123xyz0/qr.png?size=288");
    expect(html).toContain('width="144" height="144"');
    expect(html).toContain('alt="Ann &quot;Lee&quot; &lt;Boss&gt;"');
    expect(html).not.toMatch(/<script|<iframe|<style/i);
  });
  it("is a styled link for the save button, with the accent and a readable text colour", () => {
    const html = emailSnippet(API, card, o({ accent: "#111827", shape: "square" }));
    expect(html).toContain('href="https://api.example.com/api/v1/public/embed/abc123xyz0/vcard"');
    expect(html).toContain("background:#111827;color:#ffffff;border-radius:6px");
    expect(html).toContain("Save my contact");
  });
  it("is a small table with photo, name, title and button for the mini card, right to left in Arabic", () => {
    const html = emailSnippet(API, card, o({ kind: "mini", lang: "ar" }));
    expect(html).toContain('dir="rtl"');
    expect(html).toContain("<table");
    expect(html).toContain("https://api.example.com/media/p.jpg");
    expect(html).toContain("عرض بطاقتي");
    expect(emailSnippet(API, { ...card, photoUrl: null }, o({ kind: "mini" }))).not.toContain("<img");
  });
  it("points a link button at the card's own button address", () => {
    const html = emailSnippet(API, card, o({ kind: "link", item: "WhatsApp" }), "https://wa.me/97455551234");
    expect(html).toContain('href="https://wa.me/97455551234"');
    expect(html).toContain("Chat on WhatsApp");
  });
});

describe("the script snippet", () => {
  it("is one async tag with data attributes and only the changed options", () => {
    expect(scriptSnippet(API, card, o())).toBe('<script async src="https://api.example.com/api/v1/public/embed.js?v=1" data-card="abc123xyz0" data-kind="save" data-size="m" data-accent="FF6B35"></script>');
    const html = scriptSnippet(API, card, o({ kind: "link", item: "WhatsApp", theme: "light", shape: "square", lang: "ar", label: 'Say "hi"' }));
    expect(html).toContain('data-theme="light"');
    expect(html).toContain('data-shape="square"');
    expect(html).toContain('data-lang="ar"');
    expect(html).toContain('data-item="WhatsApp"');
    expect(html).toContain('data-label="Say &quot;hi&quot;"');
  });
});

describe("the card buttons a link badge may use", () => {
  it("are the web kinds that are on, with a value, once each, in the card's order", () => {
    expect(linkChoices([
      { kind: "Mobile", value: "+1 555 0100", on: true }, { kind: "WhatsApp", value: "+1 555 0100", on: true }, { kind: "WhatsApp", value: "+1 555 0199", on: true },
      { kind: "LinkedIn", value: "ann", on: false }, { kind: "Website", value: " ", on: true }, { kind: "Instagram", value: "ann" },
    ])).toEqual(["WhatsApp", "Instagram"]);
  });
});
