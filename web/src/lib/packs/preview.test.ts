import { describe, expect, it } from "vitest";
import { packPreviewFor, previewHasFlip } from "./preview";
import type { CardPackInfo, CompanyPack } from "@/lib/types";

const colors = { primary: "#e30613", secondary: "#fff", accent: "#000", ink: "#111" };
const packs = [{ slug: "ooredoo", name: "Ooredoo", name_ar: "أوريدو", sector: "Telecom", logo_url: "/company-packs/ooredoo/logo.svg", colors, can_use: true, reason: "member",
  designs: [{ key: "radar", name: "Radar", name_ar: "", description: "", description_ar: "", mechanic: "", url: "/company-packs/ooredoo/radar.html" }] }] as CompanyPack[];
const info: CardPackInfo = { slug: "ooredoo", key: "radar", name: "Ooredoo", name_ar: "", url: "/company-packs/ooredoo/radar.html", logo_url: "/company-packs/ooredoo/logo.svg", colors };

describe("packPreviewFor", () => {
  it("draws the design the draft names", () => {
    expect(packPreviewFor("ooredoo/radar", packs, null)?.url).toBe("/company-packs/ooredoo/radar.html");
  });
  it("follows a change of design and a return to a normal design", () => {
    expect(packPreviewFor("ooredoo/radar", packs, info)?.key).toBe("radar");
    expect(packPreviewFor(null, packs, info)).toBeNull();
    expect(packPreviewFor(undefined, packs, info)).toBeNull();
  });
  it("uses the card's own pack info while the list loads", () => {
    expect(packPreviewFor("ooredoo/radar", undefined, info)?.name).toBe("Ooredoo");
  });
  it("draws the normal design when the design is unknown or its address is not allowed", () => {
    expect(packPreviewFor("ooredoo/nope", packs, null)).toBeNull();
    expect(packPreviewFor("ooredoo/radar", undefined, { ...info, url: "https://evil.test/a.html" })).toBeNull();
    expect(packPreviewFor("bad", packs, info)).toBeNull();
  });
  it("hides flip and replay for a company design only", () => {
    expect(previewHasFlip(packPreviewFor("ooredoo/radar", packs, null))).toBe(false);
    expect(previewHasFlip(null)).toBe(true);
  });
});
