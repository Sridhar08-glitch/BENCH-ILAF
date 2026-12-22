import { describe, expect, it } from "vitest";
import { storeStepsDone } from "./home-store";

const item = (kind: "WhatsApp" | "Instagram" | "Email", value: string, on = true) => ({ kind, value, on });

describe("home business setup steps", () => {
  it("starts with nothing done", () => {
    expect(storeStepsDone({ productCount: 0, items: [] })).toEqual({ product: false, whatsapp: false, instagram: false, share: false });
    expect(storeStepsDone({ productCount: 0, items: undefined }).whatsapp).toBe(false);
  });

  it("counts a product as soon as there is one", () => {
    expect(storeStepsDone({ productCount: 1, items: [] }).product).toBe(true);
  });

  it("needs an enabled button with a value for WhatsApp and Instagram", () => {
    const done = storeStepsDone({ productCount: 0, items: [item("WhatsApp", "+97455500000"), item("Instagram", "@shop")] });
    expect(done.whatsapp).toBe(true);
    expect(done.instagram).toBe(true);
    const no = storeStepsDone({ productCount: 0, items: [item("WhatsApp", "+97455500000", false), item("Instagram", "   "), item("Email", "a@b.co")] });
    expect(no.whatsapp).toBe(false);
    expect(no.instagram).toBe(false);
  });

  it("counts Instagram posts on the card as the Instagram step", () => {
    expect(storeStepsDone({ productCount: 0, items: [], instagramPosts: 2 }).instagram).toBe(true);
    expect(storeStepsDone({ productCount: 0, items: [], instagramPosts: 0 }).instagram).toBe(false);
  });
});
