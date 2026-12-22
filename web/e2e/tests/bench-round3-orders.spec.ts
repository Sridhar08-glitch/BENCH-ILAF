import { expect, test } from "@playwright/test";
import { WEB_URL, api, signIn } from "../fixtures";
import { buyCard, registerTyped, skipWelcome, watchPage } from "../fixtures/bench";
import { addProductsApi, placeOrderApi } from "../fixtures/round3";

test.describe("bench round 3: delivered order, review, customers", () => {
  test("rating form, reviews page, customers page, labels, message dialog, erase", async ({ page, browser }) => {
    test.setTimeout(420_000);
    // known: the open customer drawer asks once more for the customer while the erase is running (404 after the data is gone)
    const problems = watchPage(page, [/^404 .*\/customers\/\d+$/]);
    const u = await registerTyped("home_business");
    const card = await buyCard(u, { extras: ["products"], whatsapp: "+97455512345" });
    const ids = await addProductsApi(u, card.id, [{ title: "Date cake", price: "45" }, { title: "Cookie box", price: "30" }]);
    await api("PUT", `cards/${card.id}/shop-automation`, {
      token: u.access,
      body: { loyalty_enabled: true, points_per_unit: "1", reward_points: 50, reward_value: "10", basket_reminders_enabled: false, followup_enabled: false, followup_text: "", followup_discount_code: "" },
    });
    const phone = "+97455500111";
    const n1 = await placeOrderApi(card.public_code, ids["Date cake"], { name: "Rana Review", phone, email: "rana@example.com", marketing_ok: true });
    const n2 = await placeOrderApi(card.public_code, ids["Cookie box"], { name: "Omar Other", phone: "+97455500222", email: "omar@example.com", marketing_ok: true });

    await signIn(page, u);
    await page.goto("/app/orders");
    await skipWelcome(page);
    for (const n of [n1, n2]) {
      for (const [label, value] of [["Confirmed", "confirmed"], ["Ready", "ready"], ["Delivered", "delivered"]]) {
        await page.getByLabel(`Status of order ${n}`).selectOption({ label });
        await expect(page.getByLabel(`Status of order ${n}`)).toHaveValue(value);
      }
    }

    // ---- buyer: status page shows the rating form, 5 stars + text
    const buyer = await browser.newContext({ viewport: { width: 1280, height: 900 }, baseURL: WEB_URL });
    const shop = await buyer.newPage();
    const shopProblems = watchPage(shop, [/^429 /, /^400 .*\/review$/]);
    await expect(async () => {
      await shop.goto(`/order/${n1}?phone=${encodeURIComponent(phone)}`);
      await expect(shop.locator("[data-review-form]")).toBeVisible({ timeout: 10_000 });
    }).toPass({ timeout: 90_000, intervals: [15_000] });
    await expect(shop.locator("[data-points]")).toBeVisible();
    await shop.getByRole("radio", { name: "5 of 5 stars" }).first().click();
    await shop.getByLabel(/^Your words/).fill("Best date cake in Doha, still warm at delivery.");
    // the server refuses a form sent within its first seconds (anti-bot delay): retry until it is accepted
    await expect(async () => {
      await shop.getByRole("button", { name: /^(Send|Update) my review$/ }).click();
      await expect(shop.getByText("Thank you for your review!")).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 30_000 });
    await shop.screenshot({ path: "e2e/artifacts/r3-review-done.png", fullPage: true });

    // ---- owner reviews page
    await page.goto("/app/reviews");
    const rv = page.locator("[data-review]").first();
    await expect(rv).toContainText("Best date cake in Doha");
    await expect(page.locator("[data-review-summary]")).toBeVisible();
    await rv.getByRole("button", { name: "Reply", exact: true }).click();
    await rv.getByPlaceholder(/Say thank you/).fill("Thank you Rana!");
    await rv.getByRole("button", { name: "Save reply" }).click();
    await expect(rv).toContainText("Thank you Rana!");
    await page.screenshot({ path: "e2e/artifacts/r3-reviews-desktop.png", fullPage: true });

    // public card shows the stars and the reviews block
    const pub = await buyer.newPage();
    await expect(async () => {
      await pub.goto(`/c/${card.public_code}`);
      await expect(pub.getByText("What buyers say")).toBeVisible({ timeout: 5000 });
    }).toPass({ timeout: 90_000, intervals: [5_000] });
    await expect(pub.getByRole("img", { name: /Rated 5\.0 out of 5/ }).first()).toBeVisible();
    await expect(pub.getByText("Thank you Rana!")).toBeVisible();
    await pub.screenshot({ path: "e2e/artifacts/r3-public-reviews.png", fullPage: true });

    // hide: the public card loses the review
    await rv.getByRole("button", { name: "Hide", exact: true }).click();
    await expect(rv.locator("[data-hidden-badge]")).toBeVisible();
    await pub.reload();
    await expect(pub.getByText("Best date cake in Doha")).toHaveCount(0);
    await rv.getByRole("button", { name: "Show again" }).click();
    await expect(rv.locator("[data-hidden-badge]")).toHaveCount(0);

    // ---- customers
    await page.goto("/app/customers");
    await page.getByRole("button", { name: /Open Rana Review/ }).click();
    const dlg = page.getByRole("dialog");
    await expect(dlg.locator("[data-loyalty-balance]")).toContainText("45 points");
    await expect(dlg.locator("[data-customer-order]").first()).toBeVisible();
    await dlg.getByPlaceholder("New label, for example VIP").fill("VIP");
    await dlg.getByRole("button", { name: "Add", exact: true }).click();
    await expect(dlg.getByRole("button", { name: "Remove label VIP" })).toBeVisible();
    await page.screenshot({ path: "e2e/artifacts/r3-customer-drawer.png" });
    await dlg.getByRole("button", { name: "Close", exact: true }).last().click();
    await page.getByRole("combobox", { name: /^Label/ }).selectOption("VIP");
    await expect(page.getByText("Rana Review").first()).toBeVisible();
    await expect(page.getByText("Omar Other")).toHaveCount(0);
    await page.getByRole("combobox", { name: /^Label/ }).selectOption("");

    await page.locator("[data-message-customers]").click();
    const msg = page.getByRole("dialog");
    await expect(msg.locator("[data-msg-counts]")).toBeVisible();
    await expect(msg.getByText("WhatsApp list")).toBeVisible();
    await expect(msg.getByRole("button", { name: "Send e-mail" })).toBeVisible();
    await page.screenshot({ path: "e2e/artifacts/r3-message-dialog.png" });
    await msg.getByRole("button", { name: "Close", exact: true }).last().click();

    await page.getByRole("button", { name: /Open Omar Other/ }).click();
    const d2 = page.getByRole("dialog");
    await d2.getByRole("button", { name: "Erase this customer's data" }).click();
    await expect(d2.locator("[data-erase-confirm]")).toContainText("Erase everything you hold about");
    await d2.getByRole("button", { name: "Yes, erase it" }).click();
    await expect(page.getByText("This customer's data was erased.").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Open Omar Other/ })).toHaveCount(0);

    await buyer.close();
    expect(shopProblems, shopProblems.join(" | ")).toEqual([]);
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
