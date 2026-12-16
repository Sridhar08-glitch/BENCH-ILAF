import { describe, expect, it } from "vitest";
import { renderCardPage } from "@/lib/library/render";
import {
  ACCENT_CHOICES, DEMO_LOOKS, DEMO_TOPS, EMPTY_FORM, EMPTY_TYPED, accentPalette, carryOf, cleanAccent, cleanLine, contactItem, demoCardData, formProblems,
  isBlank, isDemoTop, readCarry, registerHref, requestBody, sampleOf, type DemoKit,
} from "./demo";
import { cr } from "@/lib/library/company/colour";

const kit: DemoKit = {
  top: 404, name: "Dr. Amal Rahman", title: "Family doctor", company: "Rahman Family Clinic", address: "Doha, Qatar", bio: "Care for the whole family.",
  cover_url: null, photo_url: "https://api.example/public/starter/doc.jpg",
  links: [
    { kind: "Mobile", value: "+974 5555 0100", label: "" }, { kind: "Email", value: "clinic@example.com", label: "" },
    { kind: "WhatsApp", value: "+974 5555 0100", label: "Book" }, { kind: "Mobile", value: "+974 4444 0000", label: "" },
  ],
};

describe("the curated looks", () => {
  it("are about a dozen Brand page styles, each once, each with its own job", () => {
    expect(DEMO_LOOKS).toHaveLength(12);
    expect(new Set(DEMO_TOPS).size).toBe(12);
    expect(new Set(DEMO_LOOKS.map((l) => l.job)).size).toBe(12);
    for (const t of DEMO_TOPS) expect(isDemoTop(t)).toBe(true);
  });
  it("only accept the page style range of the API", () => {
    expect([337, 338, 447, 448, 1.5, "340", null].map(isDemoTop)).toEqual([false, true, true, false, false, false, false]);
  });
});

describe("typed text", () => {
  it("is cleaned of brackets, control characters and extra spaces, and cut", () => {
    expect(cleanLine("  Ann <b>Lee</b>\n\tBoss ", 40)).toBe("Ann b Lee /b Boss");
    expect(cleanLine("x".repeat(100), 10)).toHaveLength(10);
    expect(cleanLine(null, 5)).toBe("");
  });
  it("tells a phone from an e-mail address, and nothing else", () => {
    expect(contactItem("ann@firm.com")).toEqual({ kind: "Email", value: "ann@firm.com" });
    expect(contactItem("+974 5555 1234")).toEqual({ kind: "Mobile", value: "+974 5555 1234" });
    expect(contactItem("(020) 7946-0000")?.kind).toBe("Mobile");
    for (const bad of ["", "hello", "12", "javascript:alert(1)", "a@b", "<script>"]) expect(contactItem(bad)).toBeNull();
  });
  it("is blank only when every field is empty", () => {
    expect(isBlank(EMPTY_TYPED)).toBe(true);
    expect(isBlank({ ...EMPTY_TYPED, name: " " })).toBe(true);
    expect(isBlank({ ...EMPTY_TYPED, title: "CEO" })).toBe(false);
    expect(sampleOf(kit)).toEqual({ name: kit.name, title: kit.title, company: kit.company, contact: "+974 5555 0100" });
  });
});

describe("the colour", () => {
  it("makes a readable palette from any accent, and none for the look's own colours", () => {
    expect(accentPalette(null)).toBeNull();
    expect(accentPalette("nope")).toBeNull();
    for (const c of ACCENT_CHOICES) {
      const p = accentPalette(c)!;
      expect(cr(p.fg, p.bg)).toBeGreaterThanOrEqual(4.5);
      expect(cr(p.on, p.acc)).toBeGreaterThanOrEqual(3);
    }
  });
  it("accepts only a six digit hex from a picker", () => {
    expect(cleanAccent("#ff6b35")).toBe("#FF6B35");
    expect([cleanAccent("red"), cleanAccent("#fff"), cleanAccent(5), cleanAccent("#12345g")]).toEqual([null, null, null, null]);
  });
});

describe("the card of a look", () => {
  it("shows the sample text and buttons while nothing is typed", () => {
    const d = demoCardData(kit, EMPTY_TYPED);
    expect([d.name, d.title, d.company]).toEqual([kit.name, kit.title, kit.company]);
    expect(d.items).toHaveLength(4);
    expect(d.photoUrl).toBe(kit.photo_url);
    expect(d.design.top).toBe(404);
    expect(d.design.colour).toBe(0);
    expect(d.brand).toBeNull();
  });
  it("shows what the visitor typed and puts their contact first in place of the sample one", () => {
    const d = demoCardData(kit, { name: "Ann <i>Lee</i>", title: "", company: "Lee Dental", contact: "ann@lee.example" });
    expect(d.name).toBe("Ann i Lee /i");
    expect(d.title).toBe(kit.title);
    expect(d.company).toBe("Lee Dental");
    expect(d.items[0]).toMatchObject({ kind: "Email", value: "ann@lee.example" });
    expect(d.items.filter((i) => i.kind === "Email")).toHaveLength(1);
    expect(d.items.filter((i) => i.kind === "Mobile")).toHaveLength(2);
  });
  it("uses the company colours only when an accent is chosen", () => {
    const d = demoCardData(kit, EMPTY_TYPED, { accent: "#3B82F6" });
    expect(d.design.colour).toBe(4);
    expect(d.brand?.palette?.acc).toBeTruthy();
    expect(d.brand?.logoUrl).toBeNull();
  });
  it("is drawn by the library engine for every look, with the typed name in it", () => {
    for (const { top } of DEMO_LOOKS) {
      const d = demoCardData({ ...kit, top }, { ...EMPTY_TYPED, name: "Zed Example" }, { accent: "#10B981" });
      const out = renderCardPage(d, "thumb");
      expect(out.html.replace(/<[^>]*>/g, " "), String(top)).toMatch(/Zed\s+Example/);
      expect(out.html).not.toMatch(/<script/i);
    }
  });
});

describe("the request to the team", () => {
  const ok = { ...EMPTY_FORM, name: "Dana", email: "dana@firm.com", company: "Firm", country: "qa", consent: true };
  it("needs a name, a work e-mail, a company, a country and the consent", () => {
    expect(formProblems(ok)).toEqual([]);
    expect(formProblems(EMPTY_FORM)).toEqual(["name", "email", "company", "country", "consent"]);
    expect(formProblems({ ...ok, email: "dana@" })).toEqual(["email"]);
    expect(formProblems({ ...ok, size: "9000" })).toEqual(["size"]);
    expect(formProblems({ ...ok, country: "ZZ" })).toEqual(["country"]);
  });
  it("sends the look and colour, never the card the visitor typed", () => {
    const body = requestBody({ ...ok, message: "<b>Hi</b>" }, { top: 404, accent: "#3B82F6" }, "ar");
    expect(body).toMatchObject({ name: "Dana", company: "Firm", country: "QA", top: 404, accent: "#3B82F6", consent: true, language: "ar", message: "b Hi /b" });
    expect(Object.keys(body).sort()).toEqual(["accent", "company", "consent", "country", "email", "language", "message", "name", "size", "top"]);
    expect(requestBody(ok, { top: 5, accent: null }, "en")).toMatchObject({ top: null, accent: "" });
  });
});

describe("going on to sign-up", () => {
  const NOW = 1_800_000_000_000;
  it("carries the look and the name, never a phone or e-mail", () => {
    const c = carryOf(404, { name: "Ann Lee", title: "x", company: "y", contact: "ann@lee.example" }, "#3b82f6", NOW);
    expect(c).toEqual({ top: 404, name: "Ann Lee", accent: "#3B82F6", at: NOW });
    expect(JSON.stringify(c)).not.toContain("ann@lee");
  });
  it("builds the sign-up address", () => {
    expect(registerHref(404)).toBe("/register?demo=404");
    expect(registerHref(5)).toBe("/register");
    expect(registerHref(null)).toBe("/register");
  });
  it("reads it back only while it is fresh and well formed", () => {
    const raw = JSON.stringify(carryOf(404, { ...EMPTY_TYPED, name: "Ann" }, null, NOW));
    expect(readCarry(raw, NOW + 1000)).toMatchObject({ top: 404, name: "Ann" });
    expect(readCarry(raw, NOW + 7 * 3600_000)).toBeNull();
    expect(readCarry(raw, NOW - 3600_000)).toBeNull();
    expect([readCarry(null), readCarry(""), readCarry("{"), readCarry('{"top":5,"at":1}')]).toEqual([null, null, null, null]);
  });
});
