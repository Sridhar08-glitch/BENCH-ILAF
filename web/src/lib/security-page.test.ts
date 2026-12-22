import { describe, expect, it } from "vitest";
import { legal as ar } from "@/lib/i18n/ar/legal";
import { legal as en } from "@/lib/i18n/en/legal";

// The public security page must never claim a certificate we do not have. The two names may only appear in the
// "what we do not have yet" text, and that text must say we do not have them.
const CLAIM = /SOC\s?2|ISO\s?\/?\s?(IEC\s)?27001/i;

describe("security page texts", () => {
  for (const [name, texts, denial] of [["en", en, /do not (have|hold)/i], ["ar", ar, /ليس لدينا|لا نملك/]] as const) {
    it(`${name}: certificates are named only in the sentence that says we do not have them`, () => {
      for (const [key, text] of Object.entries(texts)) {
        if (!key.startsWith("legal.sec") || !CLAIM.test(text)) continue;
        expect(key).toBe("legal.secNoText");
        expect(text).toMatch(denial);
      }
    });
  }

  it("the other texts of the page, in both languages, have the same keys", () => {
    const keys = (o: object) => Object.keys(o).filter((k) => k.startsWith("legal.sec")).sort();
    expect(keys(ar)).toEqual(keys(en));
  });
});
