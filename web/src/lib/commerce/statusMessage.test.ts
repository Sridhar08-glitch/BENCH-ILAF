import { describe, expect, it } from "vitest";
import { orderPageLink, statusMessageKey, statusWhatsappLink } from "./statusMessage";

describe("order status WhatsApp message", () => {
  it("has a message for the four steps that matter and none for new", () => {
    expect(statusMessageKey("confirmed")).toBe("commerce.waMsgConfirmed");
    expect(statusMessageKey("ready")).toBe("commerce.waMsgReady");
    expect(statusMessageKey("delivered")).toBe("commerce.waMsgDelivered");
    expect(statusMessageKey("cancelled")).toBe("commerce.waMsgCancelled");
    expect(statusMessageKey("new")).toBeNull();
  });
  it("builds a wa.me link with the digits of the phone and the encoded text", () => {
    const link = statusWhatsappLink("+974 5555-1234", "Order B-7K3MQ2 is ready & waiting");
    expect(link).toBe("https://wa.me/97455551234?text=Order%20B-7K3MQ2%20is%20ready%20%26%20waiting");
  });
  it("links the buyer's status page with the phone, for the rating link of a delivered order", () => {
    expect(orderPageLink("https://cards.example/", "B-7K3MQ2", "+974 5555 1234")).toBe("https://cards.example/order/B-7K3MQ2?phone=%2B974%205555%201234");
  });
  it("keeps Arabic text and gives no link for a phone without digits", () => {
    expect(statusWhatsappLink("0555123456", "طلبك جاهز")).toBe(`https://wa.me/0555123456?text=${encodeURIComponent("طلبك جاهز")}`);
    expect(statusWhatsappLink("n/a", "x")).toBeNull();
  });
});
