import { expect, test } from "@playwright/test";
import { WEB_URL, signIn } from "../fixtures";
import { buyCard, registerTyped, skipWelcome, watchPage } from "../fixtures/bench";

test.describe("bench: home business store", () => {
  test("owner sets up the store", async ({ page }) => {
    test.setTimeout(180_000);
    const problems = watchPage(page);
    const u = await registerTyped("home_business");
    const card = await buyCard(u, { extras: ["products"], whatsapp: "+97455512345" });
    await signIn(page, u);
    await page.goto("/app/products");
    await skipWelcome(page);

    await page.getByRole("button", { name: "Add a product" }).click();
    const main = page.locator("main");
    await main.getByLabel(/^Name/).fill("Date cake");
    await main.getByLabel(/^Price/).fill("45");
    await main.getByLabel(/^In stock/).fill("8");
    await main.getByLabel(/^Category/).fill("Cakes");
    await main.getByLabel(/^Category/).blur();
    await expect(main.getByText(/8 in stock/).first()).toBeVisible();
    await expect(main.getByText("1 of 5 products")).toBeVisible();

    await main.getByLabel("Delivery fee (0 = free)").fill("10");
    await main.getByLabel("Minimum order (0 = none)").fill("20");
    await main.getByRole("button", { name: "Save store settings" }).click();
    await expect(page.getByText("Store settings saved").first()).toBeVisible();

    await main.getByLabel(/^Code/).fill("SAVE10");
    await main.getByLabel("Percent (1 to 90)").fill("10");
    await main.getByRole("button", { name: "Add code" }).click();
    await expect(main.getByText("SAVE10").first()).toBeVisible();

    // ---- a visitor in a fresh browser: basket, discount code, order on WhatsApp and cash on delivery
    const buyer = await page.context().browser()!.newContext({ viewport: { width: 1280, height: 900 }, baseURL: WEB_URL });
    const shop = await buyer.newPage();
    const shopProblems = watchPage(shop, [/^400 .*\/orders$/]);
    const placed: string[] = [];
    for (const way of ["wa", "cod"] as const) {
      await shop.goto(`/c/${card.public_code}`);
      await shop.getByRole("button", { name: "Buy", exact: true }).first().click();
      await shop.getByRole("button", { name: "Open your basket" }).click();
      await shop.getByLabel(/^Your name/).fill("Buyer Basma");
      await shop.getByLabel(/^Phone/).fill("+97455512345");
      await shop.getByLabel(/^Delivery address/).fill("West Bay, Doha");
      await shop.getByLabel(/^Discount code/).fill("SAVE10");
      await shop.getByRole("button", { name: "Apply", exact: true }).click();
      await expect(shop.getByText("Code SAVE10 applied.")).toBeVisible();
      await shop.getByRole("radio", { name: way === "wa" ? /Arrange on WhatsApp/ : /Cash on delivery/ }).check();
      await shop.getByRole("checkbox", { name: /I agree/ }).check();
      // the server refuses an order sent within its first seconds (anti-bot delay): retry until it is accepted
      await expect(async () => {
        await shop.getByRole("button", { name: /^Place order/ }).click();
        await expect(shop.getByText("Order placed")).toBeVisible({ timeout: 3000 });
      }).toPass({ timeout: 30_000 });
      const number = (await shop.getByText(/Your order number is/).innerText()).match(/number is ([A-Z0-9-]+)\./)![1];
      placed.push(number);
      if (way === "wa") {
        const href = await shop.getByRole("link", { name: "Send my order on WhatsApp" }).getAttribute("href");
        expect(href).toMatch(/^https:\/\/wa\.me\//);
        expect(decodeURIComponent(href!)).toContain(number);
      }
    }
    await shop.screenshot({ path: "e2e/artifacts/explore.png", fullPage: true });
    await buyer.close();
    expect(shopProblems, shopProblems.join(" | ")).toEqual([]);

    // ---- back in the owner's view
    await page.goto("/app/orders");
    for (const n of placed) await expect(page.getByText(n).first()).toBeVisible();
    await page.getByLabel(`Status of order ${placed[0]}`).selectOption({ label: "Confirmed" });
    await page.reload();
    await expect(page.getByLabel(`Status of order ${placed[0]}`)).toHaveValue("confirmed");

    await page.getByLabel(`Open order ${placed[0]}`).click();
    const receipt = page.getByRole("link", { name: "Receipt" }).or(page.getByRole("button", { name: "Receipt" })).first();
    await expect(receipt).toBeVisible();
    await receipt.click();
    await expect(page).toHaveURL(/\/receipt/);
    await expect(page.getByText("Thank you for your order.")).toBeVisible();
    await expect(page.getByText(placed[0]).first()).toBeVisible();
    await expect(page.getByText("QAR 50.50").first()).toBeVisible();

    await page.goto("/app/customers");
    await expect(page.getByText("Buyer Basma").first()).toBeVisible();
    await expect(page.getByText("+97455512345").first()).toBeVisible();
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
