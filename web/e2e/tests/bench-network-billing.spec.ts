import { expect, test } from "@playwright/test";
import { signIn } from "../fixtures";
import { buyCard, registerTyped, skipWelcome, watchPage } from "../fixtures/bench";

test.describe("bench: network, referrals, settings, billing", () => {
  test("network hub, partnerships, discover, home suggestions, referrals, e-mail proof, invoices", async ({ page }) => {
    test.setTimeout(240_000);
    const problems = watchPage(page);
    const u = await registerTyped("company");
    await buyCard(u, { extras: ["products"] });
    await signIn(page, u);

    await page.goto("/app");
    await skipWelcome(page);
    await expect(page.getByRole("heading").first()).toBeVisible();

    for (const route of ["/app/ecosystem", "/app/partnerships", "/app/discover", "/app/network"]) {
      await page.goto(route);
      await expect(page.locator("main").getByRole("heading").first(), route).toBeVisible();
      await expect(page.getByText(/something went wrong|could not load/i), route).toHaveCount(0);
    }

    await page.goto("/app/referrals");
    await expect(page.getByRole("heading", { name: "Invite a friend, get a free month" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Copy" }).first()).toBeVisible();
    await expect(page.getByLabel(/link/i).first()).toHaveValue(/^http.*\S+/);

    await page.goto("/app/settings/sign-in");
    await expect(page.getByRole("heading", { name: /e-mail/i }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Send/ }).first()).toBeVisible();

    await page.goto("/app/billing");
    await expect(page.getByRole("heading", { name: "Invoices" })).toBeVisible();
    await expect(page.getByText("No invoices yet")).toHaveCount(0);
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
