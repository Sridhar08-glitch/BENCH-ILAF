import { expect, test } from "@playwright/test";
import { WEB_URL, api, signIn } from "../fixtures";
import { buyCard, registerTyped, skipWelcome, watchPage } from "../fixtures/bench";
import { makePdf, shell } from "../fixtures/round3";

test.describe("bench round 3: shop", () => {
  test("products of every kind, automation panel, basket extras, downloads, membership", async ({ page, browser }) => {
    test.setTimeout(540_000);
    const problems = watchPage(page);
    const u = await registerTyped("home_business");
    const card = await buyCard(u, { extras: ["products"], whatsapp: "+97455512345" });
    await signIn(page, u);
    await page.goto("/app/products");
    await skipWelcome(page);
    const main = page.locator("main");
    page.on("response", async (r) => { if (/\/file$/.test(r.url())) console.log("UPLOAD", r.status(), (await r.text().catch(() => "")).slice(0, 300)); });

    async function addProduct(name: string, kind: string, price: string | null, extra?: () => Promise<void>) {
      await main.getByRole("button", { name: "Add a product" }).first().click();
      const nameBox = main.getByLabel(/^Name/).first();
      await expect(nameBox).toHaveValue("New product");
      await nameBox.fill(name);
      if (kind !== "physical") await main.getByLabel("What do you sell?").selectOption(kind);
      if (price !== null) await main.getByLabel(/^Price/).fill(price);
      if (extra) await extra();
      await expect(main.getByRole("button", { name: new RegExp(name) }).first()).toBeVisible();
    }

    await addProduct("Date cake", "physical", "45");
    await addProduct("Bread guide", "digital", "20", async () => {
      await main.locator("[data-file-field] input[type=file]").setInputFiles(makePdf("bread-guide.pdf"));
      await expect(main.locator("[data-file-name]")).toContainText("bread-guide.pdf");
    });
    await addProduct("Free recipes", "free_download", null, async () => {
      await main.locator("[data-file-field] input[type=file]").setInputFiles(makePdf("recipes.pdf"));
      await expect(main.locator("[data-file-name]")).toContainText("recipes.pdf");
    });
    await addProduct("Baker club", "membership", "30", async () => {
      await main.getByRole("button", { name: "30 days" }).click();
      await expect(main.getByRole("button", { name: "30 days" })).toHaveAttribute("aria-pressed", "true");
    });
    await page.screenshot({ path: "e2e/artifacts/r3-products-desktop.png", fullPage: true });
    // the edits are saved after a short pause: wait until the server has the last one
    await expect.poll(async () => {
      const { data } = await api<{ title: string; kind: string; duration_days: number | null }[]>("GET", `cards/${card.id}/products`, { token: u.access });
      return data.map((p) => `${p.title}:${p.kind}`).sort().join(",");
    }).toBe("Baker club:membership,Bread guide:digital,Date cake:physical,Free recipes:free_download");
    // kind badges in the rows
    await page.reload();
    for (const k of ["A digital file (paid)", "A free download", "A membership"]) await expect(main.getByText(k).first()).toBeVisible();

    // loyalty + shop automations
    const auto = main.locator("[data-shop-automation]");
    await expect(auto).toBeVisible();
    await auto.getByRole("checkbox", { name: "Give loyalty points for orders" }).check();
    await expect(auto.locator("[data-loyalty-preview]")).toBeVisible();
    await auto.getByRole("button", { name: "Save store settings" }).click();
    await expect(page.getByText("Settings saved.").first()).toBeVisible();
    await page.screenshot({ path: "e2e/artifacts/r3-products-panels.png", fullPage: true });

    // ---- public card: basket extras
    const buyer = await browser.newContext({ viewport: { width: 1280, height: 900 }, baseURL: WEB_URL });
    const shop = await buyer.newPage();
    const shopProblems = watchPage(shop, [/^400 .*\/orders$/, /^429 .*public\/orders/]);
    const phone = "+97455512345";
    async function order(product: string, email: string) {
      await shop.goto(`/c/${card.public_code}`);
      const tile = shop.locator("[data-product]").filter({ hasText: product }).first();
      await expect(tile).toBeVisible();
      await tile.getByRole("button", { name: "Buy", exact: true }).click();
      await shop.getByRole("button", { name: "Open your basket" }).click();
      await shop.getByLabel(/^Your name/).fill("Buyer Basma");
      await shop.getByLabel(/^Phone/).fill(phone);
      await shop.getByLabel(/^E-?mail/i).first().fill(email);
    }
    async function place() {
      await shop.getByRole("checkbox", { name: /I agree/ }).check();
      await expect(async () => {
        await shop.getByRole("button", { name: /^Place order/ }).click();
        await expect(shop.getByText("Order placed")).toBeVisible({ timeout: 3000 });
      }).toPass({ timeout: 30_000 });
      return (await shop.getByText(/Your order number is/).innerText()).match(/number is ([A-Z0-9-]+)\./)![1];
    }
    await order("Free recipes", "basma.free@example.com");
    await expect(shop.getByRole("button", { name: "Use my points" })).toBeVisible();
    await expect(shop.getByRole("checkbox", { name: /Send me offers/ })).toBeVisible();
    await expect(shop.getByRole("button", { name: "E-mail me my basket" })).toBeVisible();
    await shop.screenshot({ path: "e2e/artifacts/r3-checkout-free.png", fullPage: true });
    await place();
    await expect(shop.locator("[data-placed-free]")).toBeVisible();
    await shop.getByRole("link", { name: "Follow my order" }).click();
    await expect(shop.locator("[data-downloads]")).toBeVisible();
    const href = (await shop.locator("[data-downloads] a", { hasText: "Download" }).first().getAttribute("href"))!;
    const res = await shop.request.get(href);
    expect(res.status()).toBe(200);
    expect((await res.body()).subarray(0, 4).toString()).toBe("%PDF");
    await shop.screenshot({ path: "e2e/artifacts/r3-status-free.png", fullPage: true });

    await order("Bread guide", "basma.paid@example.com");
    const paidNo = await place();
    await shop.getByRole("link", { name: "Follow my order" }).click();
    await expect(shop.locator("[data-waiting-digital]")).toBeVisible();

    await order("Baker club", "basma.member@example.com");
    const memNo = await place();

    // ---- owner confirms
    await page.goto("/app/orders");
    for (const n of [paidNo, memNo]) {
      await page.getByLabel(`Status of order ${n}`).selectOption({ label: "Confirmed" });
      await expect(page.getByLabel(`Status of order ${n}`)).toHaveValue("confirmed");
    }
    await page.getByLabel(`Open order ${paidNo}`).click();
    await expect(page.locator("[data-order-downloads]")).toBeVisible();
    await expect(page.locator("[data-order-downloads]")).toContainText("bread-guide.pdf");
    await page.screenshot({ path: "e2e/artifacts/r3-order-dialog.png" });
    await page.keyboard.press("Escape");

    // the status look-up is rate limited per minute: retry after the pause the page asks for
    await expect(async () => {
      await shop.goto(`/order/${paidNo}?phone=${encodeURIComponent(phone)}`);
      await expect(shop.locator("[data-downloads] a", { hasText: "Download" }).first()).toBeVisible({ timeout: 8000 });
    }).toPass({ timeout: 90_000, intervals: [15_000] });

    // ---- members page
    await page.goto("/app/members");
    await expect(page.locator("[data-member]").first()).toBeVisible();
    await page.getByRole("button", { name: /Add a post|New post|Write a post/ }).first().click();
    await page.getByLabel(/^Title/).fill("Welcome, bakers");
    await page.getByLabel(/^(Post|Text|Message)/).first().fill("Secret starter recipe: flour and water.");
    await page.getByRole("button", { name: /^Publish/ }).click();
    await expect(page.getByText("Welcome, bakers").first()).toBeVisible();
    await page.screenshot({ path: "e2e/artifacts/r3-members-desktop.png", fullPage: true });

    // the member link: the real link only exists in the mail (console), so a known token is stored the way "resend" would
    const token = "round3member" + Date.now().toString(36) + "abcdefghij";
    shell(`from orders.models import Membership, hash_token\nm=Membership.objects.filter(card_id='${card.id}').first()\nm.token_hash=hash_token('${token}')\nm.save(update_fields=['token_hash'])\nprint('ok')`);
    await shop.goto(`/m/${card.public_code}?access=${token}`);
    await expect(shop.getByText("Welcome, bakers")).toBeVisible();
    await expect(shop.getByText("Secret starter recipe")).toBeVisible();
    await expect(shop).not.toHaveURL(/access=/);
    await shop.screenshot({ path: "e2e/artifacts/r3-member-view.png", fullPage: true });
    await buyer.close();
    expect(shopProblems, shopProblems.join(" | ")).toEqual([]);
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
