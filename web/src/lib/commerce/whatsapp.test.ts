import { describe, expect, it } from "vitest";
import { orderLineText, whatsappLink } from "./whatsapp";

describe("whatsappLink", () => {
  it("adds the text to a wa.me link", () => {
    const url = whatsappLink("https://wa.me/97455501234", "Hello & welcome");
    expect(url).toBe("https://wa.me/97455501234?text=Hello+%26+welcome");
  });
  it("adds the text to an api.whatsapp.com link that already has a query", () => {
    expect(whatsappLink("https://api.whatsapp.com/send?phone=97455501234", "Hi")).toBe("https://api.whatsapp.com/send?phone=97455501234&text=Hi");
  });
  it("refuses other hosts, plain http and nothing", () => {
    expect(whatsappLink("https://example.com/x", "Hi")).toBeNull();
    expect(whatsappLink("http://wa.me/1", "Hi")).toBeNull();
    expect(whatsappLink(null, "Hi")).toBeNull();
    expect(whatsappLink("not a url", "Hi")).toBeNull();
  });
});

describe("orderLineText", () => {
  it("writes quantity, title, choices and the line price", () => {
    const money = (m: number) => `${m / 100}`;
    expect(orderLineText({ title: "Kunafa box", qty: 2, minor: 8500, options: { Size: "Large" } }, money)).toBe("2 x Kunafa box (Large) - 170");
    expect(orderLineText({ title: "Jar", qty: 1, minor: 4000 }, money)).toBe("1 x Jar - 40");
  });
});
