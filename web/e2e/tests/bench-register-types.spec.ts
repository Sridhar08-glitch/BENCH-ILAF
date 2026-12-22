import { expect, test } from "@playwright/test";
import { PASSWORD, remember, uniqueEmail } from "../fixtures";
import { skipWelcome, watchPage } from "../fixtures/bench";

const types = [
  { id: "individual", label: "Individual", panel: null as string | null },
  { id: "home_business", label: "Home business", panel: "home-store" },
  { id: "company", label: "Company", panel: "company-setup" },
  { id: "enterprise", label: "Enterprise", panel: "company-setup" },
];

test.describe("bench: register as each account type", () => {
  for (const t of types) {
    test(`${t.id} lands on the right Home`, async ({ page }) => {
      const problems = watchPage(page);
      const email = uniqueEmail(`type-${t.id}`);
      remember(email);
      await page.goto("/register");
      await page.getByRole("radio", { name: new RegExp(`^${t.label}`) }).check({ force: true });
      await page.getByLabel("Full name").fill("Bench Tester");
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
      await page.getByRole("button", { name: "Create account" }).click();
      await expect(page).toHaveURL(/\/app/);
      await skipWelcome(page);
      await expect(page.locator("main").first()).toBeVisible();
      if (t.panel) await expect(page.getByTestId(t.panel)).toBeVisible();
      else {
        await expect(page.getByTestId("home-store")).toHaveCount(0);
        await expect(page.getByTestId("company-setup")).toHaveCount(0);
      }
      if (t.id === "home_business") await expect(page.getByRole("heading", { name: "Your store" })).toBeVisible();
      if (t.id === "company" || t.id === "enterprise") await expect(page.getByRole("heading", { name: "Set up your company" })).toBeVisible();
      expect(problems, problems.join("\n")).toEqual([]);
    });
  }

  test("changing the type in Settings changes Home", async ({ page }) => {
    const email = uniqueEmail("type-switch");
    remember(email);
    await page.goto("/register");
    await page.getByLabel("Full name").fill("Bench Tester");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/app/);
    await skipWelcome(page);
    await expect(page.getByTestId("home-store")).toHaveCount(0);

    await page.goto("/app/settings");
    await skipWelcome(page);
    await page.getByRole("radio", { name: /^Home business/ }).click({ force: true });
    await expect(page.getByText("Profile saved").first()).toBeVisible();
    await page.goto("/app");
    await expect(page.getByTestId("home-store")).toBeVisible();

    await page.goto("/app/settings");
    await skipWelcome(page);
    await page.getByRole("radio", { name: /^Company/ }).click({ force: true });
    await expect(page.getByText("Profile saved").first()).toBeVisible();
    await page.goto("/app");
    await expect(page.getByTestId("company-setup")).toBeVisible();
    await expect(page.getByTestId("home-store")).toHaveCount(0);
  });
});
