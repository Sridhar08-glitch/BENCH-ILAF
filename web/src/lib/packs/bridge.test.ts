import { describe, expect, it } from "vitest";
import {
  CTA_ID, MAX_CONTACTS, SAVE_ID, absoluteUrl, buildBench, buildCardData, cleanColors, contactKind, isPackUrl, packToDraw, parseChildMessage, resolveAction,
  type BenchLinks, type BenchSource,
} from "./bridge";

const COLORS = { primary: "#003366", secondary: "#eef2f6", accent: "#c8102e", ink: "#0b1b2b" };
const links: BenchLinks = {
  origin: "https://bench.test", vcardUrl: "https://api.test/public/cards/abc/vcard", saveLabel: "Save contact", labelOf: (k) => `L:${k}`, logoUrl: "/company-packs/qnb/logo.svg", colors: COLORS,
};
const card: BenchSource = {
  name: "Layla Al Thani", title: "Manager", company: "QNB", photoUrl: "/media/p.png",
  items: [
    { kind: "Mobile", value: "+974 5555 0100", label: "" },
    { kind: "WhatsApp", value: "+974 5555 0100", label: "Chat" },
    { kind: "Email", value: "layla@qnb.example" },
    { kind: "Website", value: "qnb.example" },
    { kind: "Meeting", value: "form" },
    { kind: "Instagram", value: "layla" },
  ],
};

describe("buildCardData", () => {
  it("builds the data from the real buttons, in order, with the card's own links", () => {
    const d = buildCardData(card, "en", links);
    expect(d.v).toBe(1);
    expect(d.contacts.map((c) => c.kind)).toEqual(["call", "whatsapp", "email", "website", "other", "instagram"]);
    expect(d.contacts[0]).toMatchObject({ id: "c0", href: "tel:+9745555 0100".replace(" ", ""), label: "L:Mobile" });
    expect(d.contacts[1].href).toBe("https://wa.me/97455550100");
    expect(d.contacts[1].label).toBe("Chat");
    expect(d.contacts[2].href).toBe("mailto:layla@qnb.example");
    expect(d.contacts[3].href).toBe("https://qnb.example");
    expect(d.contacts[5].href).toBe("https://instagram.com/layla");
  });

  it("makes picture addresses absolute and keeps the colours twice", () => {
    const d = buildCardData(card, "en", links);
    expect(d.photoUrl).toBe("https://bench.test/media/p.png");
    expect(d.logoUrl).toBe("https://bench.test/company-packs/qnb/logo.svg");
    expect(d.colors).toEqual(COLORS);
    expect(d.brand).toEqual(COLORS);
    expect(d.save).toEqual({ label: "Save contact", href: "https://api.test/public/cards/abc/vcard" });
    expect(d.nameAr).toBe("");
  });

  it("sets language and direction", () => {
    expect(buildCardData(card, "ar", links)).toMatchObject({ locale: "ar", dir: "rtl" });
    expect(buildCardData(card, "en", links)).toMatchObject({ locale: "en", dir: "ltr" });
  });

  it("skips switched off, empty and unsafe buttons", () => {
    const d = buildCardData(
      { ...card, items: [{ kind: "Custom", value: "javascript:alert(1)" }, { kind: "Mobile", value: "" }, { kind: "Email", value: "a@b.co", on: false }, { kind: "Email", value: "x@y.co" }] },
      "en", links,
    );
    expect(d.contacts).toHaveLength(1);
    expect(d.contacts[0].href).toBe("mailto:x@y.co");
  });

  it("keeps at most 10 contacts", () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ kind: "Email", value: `p${i}@x.co` }));
    const d = buildCardData({ ...card, items: many }, "en", links);
    expect(d.contacts).toHaveLength(MAX_CONTACTS);
    expect(d.contacts[9].value).toBe("p9@x.co");
  });

  it("uses a booking button as the main button, else the website, else none", () => {
    expect(buildCardData(card, "en", links).primaryCta).toEqual({ label: "L:Meeting", href: "#meeting-request" });
    expect(buildCardData({ ...card, items: card.items.filter((i) => i.kind !== "Meeting") }, "en", links).primaryCta).toEqual({ label: "L:Website", href: "https://qnb.example" });
    expect(buildCardData({ ...card, items: [{ kind: "Mobile", value: "+9741" }] }, "en", links).primaryCta).toBeNull();
  });

  it("works with no buttons and with missing fields", () => {
    const d = buildCardData({ name: "", title: "", company: "", photoUrl: null, items: [] }, "en", { ...links, logoUrl: null });
    expect(d.contacts).toEqual([]);
    expect(d.photoUrl).toBe("");
    expect(d.logoUrl).toBe("");
  });

  it("lets only plain hex colours through", () => {
    expect(cleanColors({ primary: "red; background:url(x)", secondary: "#FFF", accent: "#12345678", ink: undefined })).toEqual({ primary: "#1f2937", secondary: "#FFF", accent: "#12345678", ink: "#111827" });
  });
});

describe("kind mapping", () => {
  it("maps card buttons to the design's kinds", () => {
    expect(contactKind("Mobile")).toBe("call");
    expect(contactKind("Landline")).toBe("call");
    expect(contactKind("Location")).toBe("maps");
    expect(contactKind("X")).toBe("x");
    expect(contactKind("Snapchat")).toBe("other");
    expect(contactKind("Custom")).toBe("other");
  });
});

describe("absoluteUrl", () => {
  it("accepts web addresses and site paths only", () => {
    expect(absoluteUrl("https://a.test/x.png", "https://b.test")).toBe("https://a.test/x.png");
    expect(absoluteUrl("/x.png", "https://b.test/")).toBe("https://b.test/x.png");
    expect(absoluteUrl("//evil.test/x", "https://b.test")).toBe("");
    expect(absoluteUrl("javascript:alert(1)", "https://b.test")).toBe("");
    expect(absoluteUrl("data:image/png;base64,AA", "https://b.test")).toBe("");
    expect(absoluteUrl(null, "https://b.test")).toBe("");
  });
});

describe("what the design may ask for", () => {
  const { actions } = buildBench(card, "en", links);
  it("understands the three messages and nothing else", () => {
    expect(parseChildMessage({ type: "bench:ready" })).toEqual({ type: "ready" });
    expect(parseChildMessage({ type: "bench:save" })).toEqual({ type: "save" });
    expect(parseChildMessage({ type: "bench:open", id: "c1" })).toEqual({ type: "open", id: "c1" });
    expect(parseChildMessage({ type: "bench:open", id: 5 })).toBeNull();
    expect(parseChildMessage({ type: "bench:open", id: "../x" })).toBeNull();
    expect(parseChildMessage({ type: "bench:open", id: "a".repeat(41) })).toBeNull();
    expect(parseChildMessage({ type: "bench:navigate", href: "https://evil.test" })).toBeNull();
    expect(parseChildMessage("bench:ready")).toBeNull();
    expect(parseChildMessage(null)).toBeNull();
    expect(parseChildMessage([])).toBeNull();
  });

  it("follows only links the page gave the design", () => {
    expect(resolveAction(actions, { type: "open", id: "c0" })).toEqual({ href: "tel:+97455550100", kind: "Mobile" });
    expect(resolveAction(actions, { type: "open", id: CTA_ID })?.href).toBe("#meeting-request");
    expect(resolveAction(actions, { type: "save" })).toEqual({ href: "https://api.test/public/cards/abc/vcard", kind: "save" });
    expect(resolveAction(actions, { type: "open", id: "c99" })).toBeNull();
    expect(resolveAction(actions, { type: "open", id: "__proto__" })).toBeNull();
    expect(resolveAction(actions, { type: "open", id: "constructor" })).toBeNull();
    expect(resolveAction(actions, { type: "open", id: SAVE_ID })?.kind).toBe("save");
    expect(resolveAction(actions, { type: "ready" })).toBeNull();
  });

  it("never follows an unsafe link even when it is in the list", () => {
    expect(resolveAction({ c0: { href: "javascript:alert(1)", kind: "Custom" } }, { type: "open", id: "c0" })).toBeNull();
    expect(resolveAction({ save: { href: "data:text/html,x", kind: "save" } }, { type: "save" })).toBeNull();
  });
});

describe("which design file may be framed", () => {
  it("accepts only /company-packs/<slug>/<key>.html", () => {
    expect(isPackUrl("/company-packs/qnb/classic.html")).toBe(true);
    expect(isPackUrl("/company-packs/qnb/classic.html?x=1")).toBe(false);
    expect(isPackUrl("https://evil.test/company-packs/qnb/classic.html")).toBe(false);
    expect(isPackUrl("//evil.test/company-packs/qnb/a.html")).toBe(false);
    expect(isPackUrl("/company-packs/../x/a.html")).toBe(false);
    expect(isPackUrl("/company-packs/qnb/a.js")).toBe(false);
    expect(isPackUrl(null)).toBe(false);
  });
});

describe("pack or normal design", () => {
  it("draws the pack only when the card carries a safe one", () => {
    expect(packToDraw({ url: "/company-packs/qnb/classic.html" })).toBe("pack");
    expect(packToDraw(null)).toBe("normal");
    expect(packToDraw(undefined)).toBe("normal");
    expect(packToDraw({ url: "https://evil.test/a.html" })).toBe("normal");
  });
});

describe("size and escape messages", () => {
  it("accepts a sane height, caps it and refuses the rest", () => {
    expect(parseChildMessage({ type: "bench:size", height: 910 })).toEqual({ type: "size", height: 910 });
    expect(parseChildMessage({ type: "bench:size", height: 99999 })).toEqual({ type: "size", height: 1600 });
    expect(parseChildMessage({ type: "bench:size", height: -5 })).toBeNull();
    expect(parseChildMessage({ type: "bench:size", height: "900" })).toBeNull();
    expect(parseChildMessage({ type: "bench:size", height: Number.NaN })).toBeNull();
  });
  it("knows escape and never turns either into an action", () => {
    expect(parseChildMessage({ type: "bench:escape" })).toEqual({ type: "escape" });
    expect(resolveAction({}, { type: "size", height: 800 })).toBeNull();
    expect(resolveAction({}, { type: "escape" })).toBeNull();
  });
});
