import { describe, expect, it } from "vitest";
import { activeRef, cleanRef, rememberRef, shareText, whatsappShareUrl } from "./referral";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("referral helpers", () => {
  it("cleans a code and drops anything odd", () => {
    expect(cleanRef(" ab12cd34 ")).toBe("AB12CD34");
    expect(cleanRef("<script>")).toBeNull();
    expect(cleanRef("")).toBeNull();
    expect(cleanRef(null)).toBeNull();
  });
  it("keeps a code from the address for the sign-up that comes later", () => {
    const store = memory();
    expect(rememberRef(store, "abcd2345")).toBe("ABCD2345");
    expect(activeRef(store, null)).toBe("ABCD2345");
    expect(activeRef(store, "ZZZZ9999")).toBe("ZZZZ9999");
    expect(activeRef(store, null)).toBe("ZZZZ9999");
  });
  it("works without storage", () => {
    expect(activeRef(null, "abcd2345")).toBe("ABCD2345");
    expect(activeRef(null, null)).toBeNull();
  });
  it("builds the share message and the WhatsApp address", () => {
    const text = shareText("Join me: {link}", "https://x.test/register?ref=ABCD2345");
    expect(text).toBe("Join me: https://x.test/register?ref=ABCD2345");
    expect(whatsappShareUrl(text)).toBe("https://wa.me/?text=" + encodeURIComponent(text));
  });
});
