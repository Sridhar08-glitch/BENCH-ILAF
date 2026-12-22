import { expect, test } from "@playwright/test";
import { companyFor, inviteMember, signIn } from "../fixtures";
import { skipWelcome, watchPage } from "../fixtures/bench";

test.describe("bench: company owner", () => {
  test("people extra access, contacts, brand center verified card", async ({ page }) => {
    test.setTimeout(240_000);
    const problems = watchPage(page);
    const { owner, ws } = await companyFor();
    await inviteMember(owner, ws, `e2e-member-${Date.now().toString(36)}@example.com`);
    await signIn(page, owner, ws);

    await page.goto("/app/people");
    await skipWelcome(page);
    await expect(page.getByRole("heading", { name: "People" }).first()).toBeVisible();
    await expect(page.getByText("Loading your team")).toHaveCount(0);
    await page.waitForTimeout(1500);
    const more = page.locator("summary[aria-label^='More actions for']").first();
    await expect(more).toBeVisible();
    await more.click();
    await page.getByRole("menuitem", { name: "Extra access" }).or(page.getByRole("button", { name: "Extra access" })).first().click();
    await expect(page.getByRole("dialog").getByRole("heading", { name: /^Extra access for/ })).toBeVisible();
    await page.keyboard.press("Escape");

    await page.goto("/app/contacts");
    await expect(page.getByRole("heading", { name: "Contacts" }).first()).toBeVisible();
    await page.goto("/app/brand");
    await expect(page.getByText("Get the Verified company badge")).toBeVisible();
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
