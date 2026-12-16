import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/messages";
import { ENTERPRISE_FEATURES } from "@/lib/plan";
import { LOCKED_FEATURES } from "./lockedFeatures";

describe("locked feature content", () => {
  it("describes every Enterprise feature with a name, a sentence, three benefits and an icon", () => {
    for (const f of ENTERPRISE_FEATURES) {
      const info = LOCKED_FEATURES[f];
      expect(info, f).toBeDefined();
      expect(info.icon, f).toBeTruthy();
      expect(info.benefits, f).toHaveLength(3);
    }
  });
  it("has an English text behind every key it names (Arabic is checked by the i18n parity test)", () => {
    const keys = new Set(Object.keys(en));
    for (const f of ENTERPRISE_FEATURES) {
      const info = LOCKED_FEATURES[f];
      for (const k of [info.name, info.text, ...info.benefits]) expect(keys.has(k), `${f}: ${k}`).toBe(true);
    }
  });
});
