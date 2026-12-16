import { describe, expect, it } from "vitest";
import { createI18n } from "@/lib/i18n";
import { CATALOGUES } from "@/lib/i18n/messages";
import { normalizeDesign } from "@/lib/library";
import { describeEvent } from "./audit";

describe("company design activity sentences", () => {
  for (const locale of ["en", "ar"] as const) {
    it(`has a sentence of its own for every pack action in ${locale}`, () => {
      const i18n = createI18n(locale, "latn", CATALOGUES[locale]);
      for (const action of ["pack.enabled", "pack.disabled", "pack.granted", "pack.revoked", "pack.updated", "pack.design_changed"]) {
        const text = describeEvent({ action, target_label: "Pearl Bank", details: {}, label: "LABEL" }, i18n);
        expect(text, action).not.toBe("LABEL");
        expect(text, action).toContain("Pearl Bank");
        expect(text, action).not.toMatch(/\{|company\./);
      }
    });
  }
});

describe("design.pack", () => {
  it("is kept when it looks like slug/key and dropped otherwise", () => {
    expect(normalizeDesign({ pack: "pearl-bank/executive" }).pack).toBe("pearl-bank/executive");
    expect("pack" in normalizeDesign({})).toBe(false);
    expect("pack" in normalizeDesign({ pack: "../x" })).toBe(false);
    expect("pack" in normalizeDesign({ pack: null })).toBe(false);
    expect("pack" in normalizeDesign({ pack: 5 })).toBe(false);
  });
});
